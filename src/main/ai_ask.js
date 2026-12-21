import aiProviders from '../shared/ai_providers.cjs';
import { liveWebContents } from './ai_agent_tools.js';

const DEFAULT_TIMEOUT_MS = 25000;
const DEFAULT_POLL_MS = 250;
const LOGIN_GATE_TIMEOUT_MS = 12000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function isLoginPath(url, provider) {
  if (!provider || !provider.loginPathPattern) return false;
  try {
    return new RegExp(provider.loginPathPattern).test(new URL(String(url || '')).pathname);
  } catch (_) {
    return false;
  }
}

async function dispatchCdpInput(pageManager, tabId, commands) {
  if (!pageManager || typeof pageManager.sendCdpInput !== 'function') return false;
  try {
    const result = await pageManager.sendCdpInput(tabId, commands);
    return !!(result && result.ok === true);
  } catch (_) {
    return false;
  }
}

async function pressEnter(pageManager, tabId, wc) {
  // 与项目里 ui.act press Enter 同口径：keyDown 必须带 text:'\\r' 才会产生 keypress 默认动作
  const base = { windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, code: 'Enter', key: 'Enter', text: '\r', modifiers: 0 };
  if (await dispatchCdpInput(pageManager, tabId, [
    { method: 'Input.dispatchKeyEvent', params: { ...base, type: 'keyDown' } },
    { method: 'Input.dispatchKeyEvent', params: { ...base, type: 'keyUp', text: '' } },
  ])) return true;
  try {
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
    wc.sendInputEvent({ type: 'char', keyCode: 'Enter' });
    wc.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
    return true;
  } catch (_) { return false; }
}

async function clickAt(pageManager, tabId, wc, x, y) {
  // 优先 CDP 可信鼠标事件：和页面真实点击同一条输入管线（含 pointer/mouse/click），
  // webContents.sendInputEvent 在部分站点上点不动 React 按钮。CDP 必须走
  // PageManager 的共享 owner，绝不在这里直接 attach（会把它锁在 debugger 外）。
  if (await dispatchCdpInput(pageManager, tabId, [
    { method: 'Input.dispatchMouseEvent', params: { type: 'mouseMoved', x, y } },
    { method: 'Input.dispatchMouseEvent', params: { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 } },
    { method: 'Input.dispatchMouseEvent', params: { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 } },
  ])) return true;
  try {
    wc.sendInputEvent({ type: 'mouseMove', x, y });
    wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
    wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
    return true;
  } catch (_) { return false; }
}

/**
 * 检查平台登录态 cookie：返回 'present' | 'missing' | 'unknown'（无法读取时不据此拦截）。
 */
async function authCookieState(wc, provider) {
  if (!provider || !Array.isArray(provider.authCookies) || !provider.authCookies.length) return 'unknown';
  try {
    const store = wc && wc.session && wc.session.cookies;
    if (!store || typeof store.get !== 'function') return 'unknown';
    const cookies = await store.get({ url: provider.chatUrl });
    if (!Array.isArray(cookies)) return 'unknown';
    const loggedIn = cookies.some((c) => c && c.value && provider.authCookies.includes(c.name));
    return loggedIn ? 'present' : 'missing';
  } catch (_) {
    return 'unknown';
  }
}

/**
 * 明确未登录时：等登录入口渲染出来并点开扫码登录弹窗，不打字、不点发送。
 */
async function waitForLoginEntry(options) {
  const { pageManager, provider, tabId, deadline, pollMs, wait, shouldContinue } = options;
  let sawProviderPage = false;
  let loginProbeUntil = 0;
  while (Date.now() < deadline) {
    if (typeof shouldContinue === 'function' && !shouldContinue()) return 'cancelled';
    const wc = liveWebContents(pageManager, tabId);
    if (!wc) return 'tab_closed';
    const url = wc.getURL ? wc.getURL() : '';
    const onProvider = aiProviders.isProviderChatUrl(url, provider);
    if (onProvider) {
      sawProviderPage = true;
      let status = '';
      try {
        status = await wc.executeJavaScript(aiProviders.buildAutoSendScript(
          provider.id, '', { loginOnly: true, loginProbeOnly: Date.now() < loginProbeUntil }
        ));
      } catch (_) { /* 页面还在加载，下一轮再试 */ }
      if (status === 'login_required') return 'login_required';
      if (status === 'login_clicked') loginProbeUntil = Date.now() + 1200;
    } else if (isLoginPath(url, provider)) {
      return 'login_required';
    } else if (sawProviderPage) {
      return 'navigated_away';
    }
    await wait(Math.min(pollMs, 150));
  }
  return 'timeout';
}

/**
 * 进入 AI 聊天页的登录门禁。登录是“打开聊天页”的前置条件，不是发送消息时
 * 附带的一次检查。cookie 明确缺失时只等登录入口并点开登录框，绝不输入内容。
 *
 * 这里只把 cookie 当作“肯定未登录”的快速信号；页面自己的登录入口/登录弹窗
 * 检查始终留在 buildAutoSendScript 里，所以 cookie 过期也不会漏。
 */
async function ensureChatLogin(options) {
  const { pageManager, provider, tabId, deadline, pollMs, wait, shouldContinue } = options;
  const wc = liveWebContents(pageManager, tabId);
  if (!wc) return { ok: false, error: 'tab_closed' };
  if (await authCookieState(wc, provider) !== 'missing') return { ok: true };
  const gateDeadline = Math.min(deadline, Date.now() + LOGIN_GATE_TIMEOUT_MS);
  const status = await waitForLoginEntry({
    pageManager,
    provider,
    tabId,
    deadline: gateDeadline,
    pollMs,
    wait,
    shouldContinue,
  });
  if (status === 'login_required') return { ok: false, error: 'login_required' };
  if (status === 'cancelled' || status === 'tab_closed') return { ok: false, error: status };
  return { ok: false, error: 'login_timeout' };
}

/**
 * 在已经打开的 AI 聊天页里填入并发送一条消息。
 * 进入页面先过统一登录门禁，再处理填写与发送；提示由调用方决定。
 */
export async function sendAiPrompt(options) {
  const {
    pageManager,
    provider,
    text,
    tabId,
    deadline = Date.now() + DEFAULT_TIMEOUT_MS,
    pollMs = DEFAULT_POLL_MS,
    wait = sleep,
    shouldContinue = () => true,
  } = options || {};
  if (!pageManager || !provider || !provider.chatUrl) return { ok: false, error: 'bad_args' };
  const prompt = String(text == null ? '' : text).trim();
  if (!prompt) return { ok: false, error: 'empty_prompt' };
  const gate = await ensureChatLogin({
    pageManager, provider, tabId, deadline, pollMs, wait, shouldContinue,
  });
  if (!gate.ok) return gate;
  let sawProviderPage = false;
  let focusEmulated = false;
  let typedAttempts = 0;
  while (Date.now() < deadline) {
    if (typeof shouldContinue === 'function' && !shouldContinue()) return { ok: false, error: 'cancelled' };
    const wc = liveWebContents(pageManager, tabId);
    if (!wc) return { ok: false, error: 'tab_closed' };
    const url = wc.getURL ? wc.getURL() : '';
    const onProvider = aiProviders.isProviderChatUrl(url, provider);
    if (onProvider) sawProviderPage = true;
    else if (isLoginPath(url, provider)) return { ok: false, error: 'login_required' };
    else if (sawProviderPage) return { ok: false, error: 'navigated_away' };
    if (!onProvider) {
      await wait(Math.min(pollMs, 100));
      continue;
    }
    if (!focusEmulated) {
      // 输入只需要页面“自认为有焦点”。复用 PageManager 的焦点策略（auto =
      // CDP focus emulation，never = 不做，always = 旧行为），绝不自己另造
      // 一套或直接调 wc.focus() —— 那会把窗口带到前台。只在确认已回到
      // provider 自己的聊天 path 后调用，不碰登录页/其它页面。
      try {
        if (typeof pageManager._emulatePageFocus === 'function') pageManager._emulatePageFocus(tabId);
      } catch (_) { /* 拿不到焦点仿真时仍继续尝试普通输入 */ }
      focusEmulated = true;
    }
    let status = '';
    try {
      status = await wc.executeJavaScript(aiProviders.buildAutoSendScript(provider.id, prompt));
    } catch (_) {
      await wait(pollMs);
      continue;
    }
    if (typeof status === 'string' && status.startsWith('click:')) {
      const pos = status.slice(6).split(',');
      const x = Number(pos[0]);
      const y = Number(pos[1]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return { ok: false, error: 'send_failed' };
      if (liveWebContents(pageManager, tabId) !== wc
        || !aiProviders.isProviderChatUrl(wc.getURL ? wc.getURL() : '', provider)) {
        return { ok: false, error: 'navigated_away' };
      }
      if (!(await clickAt(pageManager, tabId, wc, x, y))) {
        return { ok: false, error: 'send_failed' };
      }
      return { ok: true, sent: true, via: 'button' };
    }
    if (status === 'need_type') {
      // React 受控 textarea / ProseMirror 等不认 bulk insertText 或 JS 改 DOM。
      // 复用 PageManager 已验证的受信 CDP 输入链（type = 光标处逐字输入+失焦）。
      if (typedAttempts < 3 && typeof pageManager.executeAction === 'function') {
        typedAttempts++;
        try {
          await pageManager.executeAction('type', aiProviders.AUTO_INPUT_ID, { text: prompt }, tabId);
        } catch (_) { /* 下一轮再看页面状态 */ }
      }
      await wait(pollMs);
      continue;
    }
    if (status === 'press_enter') {
      if (liveWebContents(pageManager, tabId) !== wc
        || !aiProviders.isProviderChatUrl(wc.getURL ? wc.getURL() : '', provider)) {
        return { ok: false, error: 'navigated_away' };
      }
      if (!(await pressEnter(pageManager, tabId, wc))) return { ok: false, error: 'send_failed' };
      return { ok: true, sent: true, via: 'enter' };
    }
    if (status === 'login_required') {
      return { ok: false, error: 'login_required' };
    }
    await wait(pollMs);
  }
  return { ok: false, error: 'timeout' };
}

function notifyAiError(provider, error, notify) {
  if (error === 'login_required') {
    notify(provider.loginTip || (provider.name + ' 需要先登录，登录后再点一次 AI 按钮发送'));
  } else if (error === 'login_timeout') {
    notify(provider.name + ' 登录入口没有出现，请稍后重试');
  } else if (error === 'timeout') {
    notify(provider.name + ' 页面没有找到输入框，消息未发送');
  }
}

/**
 * 在当前标签页打开对应 AI 聊天页；有内容时自动填入并发送。
 * 页面需要登录或迟迟没有输入框时通过 notify 告知用户，不往别的页面乱填。
 */
export async function askAi(options) {
  const {
    pageManager,
    provider,
    text,
    tabId,
    notify = () => {},
    timeoutMs = DEFAULT_TIMEOUT_MS,
    pollMs = DEFAULT_POLL_MS,
    wait = sleep,
    shouldContinue = () => true,
  } = options || {};
  if (!pageManager || !provider || !provider.chatUrl) return { ok: false, error: 'bad_args' };
  const targetTab = tabId !== undefined && tabId !== null ? tabId : pageManager.activeTab;
  const prompt = String(text == null ? '' : text).trim();

  const currentWc = liveWebContents(pageManager, targetTab);
  const alreadyOnSignedOutChat = currentWc
    && aiProviders.isProviderChatUrl(currentWc.getURL ? currentWc.getURL() : '', provider)
    && await authCookieState(currentWc, provider) === 'missing';
  if (!alreadyOnSignedOutChat) {
    const nav = await pageManager.navigate(provider.chatUrl, targetTab);
    if (nav && nav.ok === false) {
      if (prompt) notify('打开 ' + provider.name + ' 失败：' + String(nav.error || '未知错误'));
      return nav;
    }
  }
  const deadline = Date.now() + Math.max(0, timeoutMs);
  if (!prompt) {
    // 空地址栏点 AI 图标同样是“打开 AI 聊天页”，同样必须先过登录门禁；以前这里
    // 在门禁之前直接 return，导致只打开豆包时永远不弹登录。
    const gate = await ensureChatLogin({
      pageManager,
      provider,
      tabId: targetTab,
      deadline,
      pollMs,
      wait,
      shouldContinue,
    });
    if (!gate.ok) notifyAiError(provider, gate.error, notify);
    return gate.ok ? { ok: true } : gate;
  }
  const result = await sendAiPrompt({
    pageManager,
    provider,
    tabId: targetTab,
    text: prompt,
    deadline,
    pollMs,
    wait,
    shouldContinue,
  });
  notifyAiError(provider, result.error, notify);
  return result;
}
