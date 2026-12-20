import aiProviders from '../shared/ai_providers.cjs';

const DEFAULT_TIMEOUT_MS = 25000;
const DEFAULT_POLL_MS = 250;
const LOGIN_GATE_TIMEOUT_MS = 12000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function hostOf(url) {
  try { return new URL(String(url || '')).hostname.toLowerCase(); } catch (_) { return ''; }
}

function liveWebContents(pageManager, tabId) {
  try {
    const view = pageManager && pageManager.tabs && pageManager.tabs.get(tabId);
    const wc = view && view.webContents;
    if (!wc) return null;
    if (typeof wc.isDestroyed === 'function' && wc.isDestroyed()) return null;
    return wc;
  } catch (_) { return null; }
}

function ensureDebugger(wc) {
  try {
    const dbg = wc && wc.debugger;
    if (!dbg || typeof dbg.sendCommand !== 'function') return null;
    if (typeof dbg.isAttached !== 'function' || !dbg.isAttached()) {
      try { dbg.attach('1.3'); } catch (_) { /* 可能已被网络监控等占用，复用同一会话 */ }
    }
    if (typeof dbg.isAttached === 'function' && !dbg.isAttached()) return null;
    return dbg;
  } catch (_) { return null; }
}

/**
 * 只让页面“自认为有焦点”，不调用 webContents.focus()/window.focus()。
 * 后者会把整扇窗口带到前台；AI 回复的自动回填在后台也必须能用。默认 auto
 * 与 page_manager 的焦点策略同一口径，never 时连页面焦点模拟也关掉。
 */
async function preparePageInput(wc) {
  const policy = String(process.env.AI_BROWSER_FOCUS || 'auto').toLowerCase();
  if (!wc || policy === 'never') return false;
  if (policy === 'always') {
    try { if (typeof wc.focus === 'function') wc.focus(); return true; }
    catch (_) { return false; }
  }
  const dbg = ensureDebugger(wc);
  if (!dbg) return false;
  try {
    await dbg.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
    return true;
  } catch (_) {
    return false;
  }
}

async function pressEnter(wc) {
  await preparePageInput(wc);
  // 与项目里 ui.act press Enter 同口径：keyDown 必须带 text:'\\r' 才会产生 keypress 默认动作
  const dbg = ensureDebugger(wc);
  if (dbg) {
    try {
      const base = { windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, code: 'Enter', key: 'Enter', text: '\r', modifiers: 0 };
      await dbg.sendCommand('Input.dispatchKeyEvent', { ...base, type: 'keyDown' });
      await dbg.sendCommand('Input.dispatchKeyEvent', { ...base, type: 'keyUp', text: '' });
      return true;
    } catch (_) { /* 退回 Electron 输入事件 */ }
  }
  try {
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
    wc.sendInputEvent({ type: 'char', keyCode: 'Enter' });
    wc.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
    return true;
  } catch (_) { return false; }
}

async function clickAt(wc, x, y) {
  await preparePageInput(wc);
  // 优先 CDP 可信鼠标事件：和页面真实点击同一条输入管线（含 pointer/mouse/click），
  // webContents.sendInputEvent 在部分站点上点不动 React 按钮。
  const dbg = ensureDebugger(wc);
  if (dbg) {
    try {
      await dbg.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      await dbg.sendCommand('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
      await dbg.sendCommand('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
      return true;
    } catch (_) { /* 退回 Electron 输入事件 */ }
  }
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
  const wantHost = hostOf(provider.chatUrl);
  while (Date.now() < deadline) {
    if (typeof shouldContinue === 'function' && !shouldContinue()) return 'cancelled';
    const wc = liveWebContents(pageManager, tabId);
    if (!wc) return 'tab_closed';
    const host = hostOf(wc.getURL ? wc.getURL() : '');
    if (host === wantHost) {
      let status = '';
      try {
        status = await wc.executeJavaScript(aiProviders.buildAutoSendScript(provider.id, '', { loginOnly: true }));
      } catch (_) { /* 页面还在加载，下一轮再试 */ }
      if (status === 'login_required') {
        return 'login_required';
      }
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
  const gateWc = liveWebContents(pageManager, tabId);
  if (gateWc) await preparePageInput(gateWc);
  const wantHost = hostOf(provider.chatUrl);
  let sawProviderPage = false;
  let typedAttempts = 0;
  while (Date.now() < deadline) {
    if (typeof shouldContinue === 'function' && !shouldContinue()) return { ok: false, error: 'cancelled' };
    const wc = liveWebContents(pageManager, tabId);
    if (!wc) return { ok: false, error: 'tab_closed' };
    const host = hostOf(wc.getURL ? wc.getURL() : '');
    if (host && host === wantHost) sawProviderPage = true;
    else if (sawProviderPage && host && host !== wantHost) return { ok: false, error: 'navigated_away' };
    if (host !== wantHost) {
      await wait(Math.min(pollMs, 100));
      continue;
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
      if (Number.isFinite(x) && Number.isFinite(y)) await clickAt(wc, x, y);
      return { ok: true, sent: true, via: 'button' };
    }
    if (status === 'need_type') {
      // 富文本编辑器（ProseMirror 等）对 JS 改 DOM 不认：用 Electron 的可信文本输入送入
      if (typedAttempts < 3 && typeof wc.insertText === 'function') {
        typedAttempts++;
        await preparePageInput(wc);
        try { wc.insertText(prompt); } catch (_) { /* 下一轮再看页面状态 */ }
      }
      await wait(pollMs);
      continue;
    }
    if (status === 'press_enter') {
      await pressEnter(wc);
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
