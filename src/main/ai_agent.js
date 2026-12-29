// main/ai_agent.js — persistent Web AI sessions (one state machine per chat tab).
import aiProviders from '../shared/ai_providers.cjs';
import sendPacingLib from '../shared/ai_pacing.cjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { sendAiPrompt } from './ai_ask.js';
import { createComputerUseSession } from './computer_use.js';
import { buildAgentPrompt, buildInvalidJsonRetryMessage, buildToolResultMessage, oneLine, parseListenableReply } from './ai_agent_protocol.js';
import { liveWebContents, readAgentReplies, readAgentMessageIds, readAgentUserTexts, executeAgentTool } from './ai_agent_tools.js';
import { createAgentShellPool } from './system_shell.js';

export * from './ai_agent_protocol.js';
export * from './ai_agent_tools.js';

const DEFAULT_POLL_MS = 300;
const DEFAULT_SEND_TIMEOUT_MS = 30000;
const DEFAULT_BASELINE_SETTLE_MS = 300;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function chatKeyOf(url, provider) {
  try {
    if (!aiProviders.isProviderChatUrl(url, provider)) return '';
    const path = new URL(String(url)).pathname;
    const rawBase = new URL(provider.chatUrl).pathname;
    const basePath = rawBase.endsWith('/') ? rawBase : rawBase + '/';
    const bareBase = basePath.length > 1 ? basePath.slice(0, -1) : basePath;
    if (path === basePath || path === bareBase) return '';
    let rest = path;
    if (path.startsWith(basePath)) rest = path.slice(basePath.length);
    return rest.replace(/^\/+|\/+$/g, '');
  } catch (_) { return ''; }
}

function sendFailureText(provider, error) {
  if (error === 'login_required') return provider.loginTip || (provider.name + ' 需要先登录，登录后再点一次 AI 按钮发送');
  if (error === 'login_timeout') return provider.name + ' 登录入口没有出现，请稍后重试';
  if (error === 'timeout') return provider.name + ' 页面没有找到输入框，消息未发送';
  if (error === 'tab_closed') return 'AI 对话页已关闭，已停止';
  if (error === 'navigated_away') return provider.name + ' 页面已被导航走，已停止';
  if (error === 'cancelled') return '';
  return '向 ' + provider.name + ' 发送失败：' + String(error || '未知错误');
}

/**
 * 按标签页持有常驻会话。
 *
 * 会话不是“一轮任务”：监听打开后只看该 tab 里新出现的助手消息；收到工具调用就
 * 执行并把结果回填，收到 final 只报告完成而不退出。没有总时长/步数上限，只有
 * 用户停止、标签页关闭或 runtime dispose 才结束。
 */
export function createAiAgentRuntime(options = {}) {
  const pageManager = options.pageManager;
  const getProviderForUrl = options.getProviderForUrl || aiProviders.getAgentProviderForUrl;
  const sendPrompt = options.sendPrompt || sendAiPrompt;
  const readReplies = options.readReplies || ((tabId, provider) => readAgentReplies(pageManager, tabId, provider));
  const readMessageIds = options.readMessageIds || ((tabId, provider) => readAgentMessageIds(pageManager, tabId, provider));
  const readUserTexts = options.readUserTexts || ((tabId, provider) => readAgentUserTexts(pageManager, tabId, provider));
  const runTool = options.runTool || ((targetTab, action, context) => executeAgentTool(pageManager, targetTab, action, context));
  const createComputer = options.createComputer || (() => createComputerUseSession());
  const wait = options.wait || sleep;
  const notify = typeof options.notify === 'function' ? options.notify : () => {};
  const onState = typeof options.onState === 'function' ? options.onState : null;
  const pollMs = Math.max(1, Number(options.pollMs) || DEFAULT_POLL_MS);
  const sendTimeoutMs = Math.max(1, Number(options.sendTimeoutMs) || DEFAULT_SEND_TIMEOUT_MS);
  const baselineSettleMs = options.baselineSettleMs === undefined
    ? DEFAULT_BASELINE_SETTLE_MS
    : Math.max(0, Number(options.baselineSettleMs) || 0);
  const recentActiveTabs = Array.isArray(options.recentActiveTabs) ? options.recentActiveTabs : [];
  const sessions = new Map();
  const settingsStore = options.agentSettings || null;
  let sendPacing = { min: 0, max: 0 };
  if (settingsStore && typeof settingsStore.getSendPacing === 'function') {
    try {
      const stored = sendPacingLib.normalizeSendPacing(settingsStore.getSendPacing());
      if (stored.ok) sendPacing = stored.value;
    } catch (_) { /* 坏设置按关闭处理 */ }
  }
  const random = typeof options.random === 'function' ? options.random : Math.random;

  function live(tabId) {
    return liveWebContents(pageManager, tabId);
  }

  function providerForTab(tabId) {
    const wc = live(tabId);
    if (!wc) return null;
    return getProviderForUrl(wc.getURL ? wc.getURL() : '');
  }

  function listTabsSafe() {
    try {
      return pageManager && typeof pageManager.listTabs === 'function' ? pageManager.listTabs() : [];
    } catch (_) { return []; }
  }

  function isEligibleTarget(tab) {
    if (!tab || !tab.url) return false;
    if (!/^https?:/i.test(tab.url) && tab.url !== 'about:blank') return false;
    // 同组的其它 AI 聊天页也必须是可操作目标：否则“DeepSeek 当架构师，
    // 让千问/豆包写代码、测试”的跨 AI 协作根本发现不了目标。防自环靠
    // targetCandidates 的 tab.id !== chatTabId 已足够，不能用地址类型一刀切。
    return true;
  }

  function targetCandidates(chatTabId) {
    let chatGroup;
    try {
      chatGroup = typeof pageManager.groupOfTab === 'function' ? pageManager.groupOfTab(chatTabId) : undefined;
    } catch (_) { chatGroup = undefined; }
    return listTabsSafe().filter((tab) => tab.id !== chatTabId
      && (chatGroup === undefined || tab.group === chatGroup)
      && isEligibleTarget(tab));
  }

  function listSessionTabs(s) {
    return targetCandidates(s.tabId).map((tab) => ({
      id: tab.id,
      title: String(tab.title || ''),
      url: String(tab.url || ''),
      current: tab.id === s.targetTab,
      active: tab.id === pageManager.activeTab,
    }));
  }

  function resolveTargetTab(chatTabId) {
    const candidates = targetCandidates(chatTabId);
    if (!candidates.length) return null;
    const ids = new Set(candidates.map((c) => c.id));
    for (const id of recentActiveTabs) if (ids.has(id)) return id;
    const order = listTabsSafe().map((t) => t.id);
    const at = order.indexOf(chatTabId);
    for (let i = at - 1; i >= 0; i--) if (ids.has(order[i])) return order[i];
    for (let i = at + 1; i < order.length; i++) if (ids.has(order[i])) return order[i];
    return candidates[0].id;
  }

  function targetInfo(tabId) {
    if (tabId === null || tabId === undefined) return null;
    const wc = live(tabId);
    if (!wc) return null;
    try {
      return { id: tabId, title: String(wc.getTitle ? wc.getTitle() : ''), url: String(wc.getURL ? wc.getURL() : '') };
    } catch (_) { return null; }
  }

  function ensureTarget(s) {
    let target = s.targetTab;
    if (target === null || target === undefined || !live(target)) {
      target = resolveTargetTab(s.tabId);
      s.targetTab = target;
    }
    return target;
  }

  function stateFor(tabId) {
    const provider = providerForTab(tabId);
    const s = sessions.get(tabId);
    const chosen = s ? s.targetTab : resolveTargetTab(tabId);
    const target = targetInfo(chosen);
    const count = targetCandidates(tabId).length;
    return {
      providerId: provider ? provider.id : '',
      listening: !!(s && s.listening),
      injected: !!(s && s.injected),
      busy: !!(s && s.busy),
      steps: s ? s.steps : 0,
      toolCalls: s ? s.toolCalls : 0,
      // Both capabilities start enabled for a chat tab: a blank page has no
      // session yet, so absence of a session must mean the default, not "off".
      systemEnabled: s ? !!s.systemEnabled : true,
      computerEnabled: s ? !!s.computerEnabled : true,
      status: s ? s.statusText : '未监听',
      target: target ? { id: target.id, title: target.title, url: target.url } : null,
      targetCount: count,
      error: s ? (s.lastError || '') : '',
      sendMin: sendPacing.min,
      sendMax: sendPacing.max,
      pacingError: s ? (s.pacingError || '') : '',
    };
  }

  function pushState(tabId) {
    const state = stateFor(tabId);
    if (onState) {
      try { onState(tabId, state); } catch (_) { /* 状态回调失败不影响会话 */ }
    }
    const wc = live(tabId);
    if (wc && typeof wc.send === 'function') {
      try { wc.send('ai:agent-ui-state', state); } catch (_) { /* 页面跳转时可能正在销毁 */ }
    }
    return state;
  }

  function ensureSession(tabId, provider) {
    let s = sessions.get(tabId);
    if (s) return s;
    const wc = live(tabId);
    s = {
      tabId,
      provider,
      targetTab: resolveTargetTab(tabId),
      listening: false,
      injected: false,
      pendingInject: false,
      pendingGoal: '',
      needsBaseline: true,
      seen: new Set(),
      // 已在流式收尾时被读作普通回复的「id → 当时文本」。DOM 短暂给出
      // 不完整文本且 streaming=false 时，不能把该 id 永久记入 seen；
      // 文本补齐成工具 JSON 后必须重新判定。
      chatAcks: new Map(),
      knownMessageIds: new Set(),
      replyBaselineHadMessages: false,
      expectReply: false,
      lastPromptText: '',
      conversationTag: randomUUID(),
      openedTabs: new Set(),
      steps: 0,
      toolCalls: 0,
      systemEnabled: true,
      computerEnabled: true,
      computer: null,
      shellAbort: null,
      shellPool: null,
      shellDir: null,
      pacingError: '',
      jsonRetryPending: false,
      busy: false,
      epoch: 0,
      loop: null,
      disposed: false,
      lastError: '',
      statusText: '未监听',
      lastChatKey: wc ? chatKeyOf(wc.getURL ? wc.getURL() : '', provider) : '',
    };
    sessions.set(tabId, s);
    return s;
  }

  function currentEpoch(s, epoch) {
    return !s.disposed && s.epoch === epoch;
  }

  function reportSendError(s, error, epoch) {
    if (!currentEpoch(s, epoch)) return;
    s.busy = false;
    s.lastError = error || 'send_failed';
    const text = sendFailureText(s.provider, error);
    s.statusText = error === 'login_required'
      ? '需要登录：扫码后点页面里的「注入提示词」重试'
      : (error === 'login_timeout' ? '登录入口未出现，可点「再次注入」重试' : (text || '发送已停止'));
    pushState(s.tabId);
    if (error === 'login_required') {
      notify(s.provider.loginTip || (s.provider.name + ' 需要先登录：登录后点页面里的 BFace 注入按钮'));
    } else if (text) {
      notify(text);
    }
  }

  async function captureBaseline(s, epoch) {
    const wc = live(s.tabId);
    if (!wc) return false;
    if (typeof wc.isLoading === 'function' && wc.isLoading()) return false;
    if (!getProviderForUrl(wc.getURL ? wc.getURL() : '')) return false;
    if (baselineSettleMs > 0) {
      await wait(baselineSettleMs);
      if (!currentEpoch(s, epoch)) return false;
    }
    const list = await readReplies(s.tabId, s.provider);
    if (!currentEpoch(s, epoch)) return false;
    if (!Array.isArray(list)) return false;
    for (const reply of list) if (reply && reply.id) { s.seen.add(reply.id); s.knownMessageIds.add(reply.id); }
    s.expectReply = false;
    s.chatAcks.clear();
    s.replyBaselineHadMessages = list.some((reply) => reply && reply.id);
    await rememberMessageIds(s, epoch);
    s.needsBaseline = false;
    return true;
  }

  async function rememberMessageIds(s, epoch) {
    let ids = null;
    try { ids = await readMessageIds(s.tabId, s.provider); } catch (_) { ids = null; }
    if (!currentEpoch(s, epoch)) return;
    if (Array.isArray(ids)) for (const id of ids) if (id) s.knownMessageIds.add(id);
  }

  // 最长等待可达 1 小时。切成小段等待，停止/重启监听时旧循环最多 250ms 就能退出，
  // 不会一直占着 s.loop，导致重新开始监听卡在旧计时器上。
  async function waitPacing(s, epoch, ms) {
    let remaining = ms;
    while (remaining > 0) {
      if (!currentEpoch(s, epoch)) return false;
      const step = Math.min(remaining, 250);
      await wait(step);
      remaining -= step;
    }
    return currentEpoch(s, epoch);
  }

  async function deliverPrompt(s, epoch, text, statusAfter) {
    const keyBefore = s.lastChatKey;
    s.busy = true;
    s.lastError = '';
    s.statusText = statusAfter || '正在发送…';
    pushState(s.tabId);
    if (sendPacing.max > 0) {
      const delayMs = sendPacingLib.sampleSendDelayMs(sendPacing, random);
      if (delayMs > 0) {
        s.statusText = '等待发送间隔 · ' + (delayMs / 1000).toFixed(2) + ' 秒后发送…';
        pushState(s.tabId);
        if (!await waitPacing(s, epoch, delayMs)) return { ok: false, error: 'cancelled' };
        s.statusText = statusAfter || '正在发送…';
        pushState(s.tabId);
      }
    }
    let result;
    try {
      result = await sendPrompt({
        pageManager,
        provider: s.provider,
        tabId: s.tabId,
        text,
        deadline: Date.now() + sendTimeoutMs,
        pollMs,
        wait,
        shouldContinue: () => currentEpoch(s, epoch),
      });
    } catch (e) {
      result = { ok: false, error: String((e && e.message) || e) };
    }
    if (!currentEpoch(s, epoch)) return { ok: false, error: 'cancelled' };
    s.busy = false;
    if (result && result.ok) {
      s.injected = true;
      s.expectReply = true;
      s.lastError = '';
      if (s.conversationTag && text.includes(s.conversationTag)) s.lastPromptText = text;
      // The user message (including a brand-new conversation's message id) is
      // our anchor when Doubao replaces a temporary "local_…" URL with its
      // permanent id. Wait briefly for the message list to catch up.
      await wait(Math.min(150, pollMs));
      if (!currentEpoch(s, epoch)) return { ok: false, error: 'cancelled' };
      const wcAfter = live(s.tabId);
      const keyAfter = wcAfter ? chatKeyOf(wcAfter.getURL ? wcAfter.getURL() : '', s.provider) : '';
      const temporaryPrefix = s.provider.agentReply && s.provider.agentReply.temporaryChatPrefix;
      const canonicalNewChat = !!temporaryPrefix && keyBefore === '' && keyAfter.startsWith(temporaryPrefix);
      if (keyAfter === keyBefore || canonicalNewChat) {
        await rememberMessageIds(s, epoch);
      }
      pushState(s.tabId);
      return { ok: true };
    }
    reportSendError(s, (result && result.error) || 'send_failed', epoch);
    return { ok: false, error: (result && result.error) || 'send_failed' };
  }

  function groupOfChat(tabId) {
    try { return typeof pageManager.groupOfTab === 'function' ? pageManager.groupOfTab(tabId) : undefined; }
    catch (_) { return undefined; }
  }

  async function openSessionTab(s, url, epoch) {
    const previousTarget = s.targetTab === undefined ? null : s.targetTab;
    const group = groupOfChat(s.tabId);
    let tabId = null;
    try {
      if (typeof pageManager.newTabInGroup === 'function') {
        // show:false is the whole point: a new working tab must never pull the
        // window/tab foreground away from what the user is doing.
        tabId = pageManager.newTabInGroup(group, null, { show: false });
      } else if (typeof pageManager.newTab === 'function') {
        tabId = pageManager.newTab(null, { group, show: false });
      }
    } catch (e) {
      return { ok: false, error: String((e && (e.code || e.message)) || e || 'new_tab_failed') };
    }
    if (tabId === null || tabId === undefined) return { ok: false, error: 'new_tab_failed' };
    s.openedTabs.add(tabId);
    let nav;
    try { nav = await pageManager.navigate(url, tabId); }
    catch (e) { nav = { ok: false, error: String((e && e.message) || e) }; }
    if (!currentEpoch(s, epoch)) {
      try {
        if (typeof pageManager.closeTab === 'function') pageManager.closeTab(tabId);
      } catch (_) { /* tab 可能已被关闭 */ }
      s.openedTabs.delete(tabId);
      return { ok: false, error: 'cancelled' };
    }
    if (!nav || nav.ok === false) {
      try {
        if (typeof pageManager.closeTab === 'function') pageManager.closeTab(tabId);
      } catch (_) { /* 关闭失败不影响返回真实错误 */ }
      s.openedTabs.delete(tabId);
      s.targetTab = previousTarget;
      pushState(s.tabId);
      return { ok: false, error: String((nav && (nav.error || nav.reason)) || 'navigation_failed') };
    }
    s.targetTab = tabId;
    const wc = live(tabId);
    let title = '';
    try { title = wc && wc.getTitle ? String(wc.getTitle()) : ''; } catch (_) { /* 标题只是提示 */ }
    pushState(s.tabId);
    return {
      ok: true,
      tab_id: tabId,
      title,
      url: (nav && nav.url) || url,
      previous_tab: previousTarget,
    };
  }

  function switchSessionTab(s, tabId) {
    if (tabId === null || tabId === undefined) return { ok: false, error: 'invalid_tab_id' };
    const found = targetCandidates(s.tabId).find((tab) => tab.id === tabId);
    if (!found) return { ok: false, error: 'tab_not_found' };
    s.targetTab = tabId;
    pushState(s.tabId);
    return { ok: true, tab_id: tabId, title: String(found.title || ''), url: String(found.url || '') };
  }

  function closeSessionTab(s, tabId) {
    const targetId = tabId === null || tabId === undefined ? s.targetTab : tabId;
    if (targetId === null || targetId === undefined) return { ok: false, error: 'invalid_tab_id' };
    if (!s.openedTabs.has(targetId)) return { ok: false, error: 'tab_not_opened_by_agent' };
    if (pageManager.activeTab === targetId) return { ok: false, error: 'tab_is_active' };
    let closed = false;
    try { closed = typeof pageManager.closeTab === 'function' ? !!pageManager.closeTab(targetId) : false; }
    catch (_) { closed = false; }
    if (!closed) return { ok: false, error: 'tab_not_found' };
    s.openedTabs.delete(targetId);
    if (s.targetTab === targetId) s.targetTab = resolveTargetTab(s.tabId);
    pushState(s.tabId);
    return { ok: true, closed_tab: targetId, current_tab_id: s.targetTab === undefined ? null : s.targetTab };
  }

  async function executeSessionTool(s, action, epoch) {
    if (action.name === 'batch') return executeSessionBatch(s, action, epoch);
    if (action.name === 'list_tabs') {
      return { ok: true, current_tab_id: s.targetTab === undefined ? null : s.targetTab, tabs: listSessionTabs(s) };
    }
    if (action.name === 'switch_tab') return switchSessionTab(s, action.args && action.args.tabId);
    if (action.name === 'open_url') return openSessionTab(s, action.args.url, epoch);
    if (action.name === 'close_tab') return closeSessionTab(s, action.args && action.args.tabId);
    if (action.name === 'shell') {
      // The chat model reads untrusted pages. This explicit per-session switch
      // is the trust boundary; there is no command-content heuristic to fool.
      if (!s.systemEnabled) return { ok: false, error: 'system_disabled' };
      const controller = new AbortController();
      s.shellAbort = controller;
      try {
        if (!s.shellDir) {
          try {
            s.shellDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bface-agent-shell-'));
          } catch (_) { s.shellDir = null; }
        }
        if (!s.shellPool) s.shellPool = createAgentShellPool();
        return await runTool(null, action, {
          signal: controller.signal,
          shellPool: s.shellPool,
          outputFile: s.shellDir ? path.join(s.shellDir, s.steps + '.out') : undefined,
        });
      } finally {
        if (s.shellAbort === controller) s.shellAbort = null;
      }
    }
    if (action.name === 'computer') {
      if (!s.computerEnabled) return { ok: false, error: 'computer_disabled' };
      try {
        if (!s.computer) s.computer = createComputer();
        return await s.computer.call(action.args);
      } catch (e) {
        return {
          ok: false,
          error: 'computer_use_unavailable',
          message: String((e && e.message) || e).slice(0, 500),
        };
      }
    }
    if (action.name === 'read_page' || action.name === 'navigate'
      || action.name === 'get_tree' || action.name === 'act'
      || action.name === 'fill' || action.name === 'evaluate') {
      const targetTab = ensureTarget(s);
      if (targetTab === null || targetTab === undefined) return { ok: false, error: 'no_target_tab' };
      return runTool(targetTab, action);
    }
    return { ok: false, error: 'unknown_tool' };
  }

  async function executeSessionBatch(s, action, epoch) {
    const calls = action.args.calls;
    const results = [];
    for (let i = 0; i < calls.length; i++) {
      if (!currentEpoch(s, epoch) || !s.listening) {
        return {
          ok: false, error: 'cancelled',
          completed_steps: results.length, total_steps: calls.length, results,
        };
      }

      const call = calls[i];
      s.toolCalls += 1;
      s.steps += 1;
      pushState(s.tabId);
      let result;
      try {
        result = await executeSessionTool(s, call, epoch);
      } catch (e) {
        result = {
          ok: false,
          error: 'tool_failed',
          message: String((e && e.message) || e).slice(0, 500),
        };
      }

      const ok = !!result && typeof result === 'object'
        && result.ok !== false && result.success !== false;
      results.push({ step: i + 1, tool: call.name, ok, result });

      if (!currentEpoch(s, epoch) || !s.listening) {
        return {
          ok: false, error: 'cancelled',
          completed_steps: results.length, total_steps: calls.length, results,
        };
      }
      if (!ok) {
        return {
          ok: false,
          error: 'batch_step_failed',
          completed_steps: results.length,
          total_steps: calls.length,
          stopped_at: i + 1,
          results,
        };
      }
      // A chat navigation or conversation switch during one operation must not
      // let the remaining preplanned side effects leak into the new session.
      if (i + 1 < calls.length && !(await confirmSessionChat(s, epoch))) {
        return {
          ok: false, error: 'session_changed',
          completed_steps: results.length, total_steps: calls.length, results,
        };
      }
      if (!currentEpoch(s, epoch) || !s.listening) {
        return {
          ok: false, error: 'cancelled',
          completed_steps: results.length, total_steps: calls.length, results,
        };
      }
    }
    return {
      ok: true,
      completed_steps: results.length,
      total_steps: calls.length,
      results,
    };
  }

  function closeSessionComputer(s) {
    const computer = s.computer;
    s.computer = null;
    if (!computer || typeof computer.close !== 'function') return;
    try { computer.close(); } catch (_) { /* 进程可能已经退出 */ }
  }

  function abortSessionShell(s) {
    const controller = s.shellAbort;
    s.shellAbort = null;
    if (!controller) return;
    try { controller.abort(); } catch (_) { /* 已经中止 */ }
  }

  function disposeSessionShellPool(s) {
    const pool = s.shellPool;
    s.shellPool = null;
    if (pool) {
      try { pool.dispose(); } catch (_) { /* 清理尽力而为 */ }
    }
  }

  // 对话切换 / 标签关闭 / 退出时，杀掉该会话的全部常驻命名 shell，并删掉落盘目录：
  // 旧 shell 里的 cwd/env/后台进程属于旧对话，留着只会让新对话踩进陌生状态。
  function cleanupSessionShell(s) {
    disposeSessionShellPool(s);
    const dir = s.shellDir;
    s.shellDir = null;
    if (!dir) return;
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* 临时目录，删除失败不影响会话 */ }
  }

  function cleanupToolFile(result) {
    if (!result || typeof result.file !== 'string' || !result.file) return '';
    const file = result.file;
    try { fs.rmSync(file, { force: true }); } catch (_) { /* 临时截图，失败不掩盖工具结果 */ }
    return file;
  }

  // 把页面里的某个元素临时挂上 BFace 的 data-ai-id，后续可信点击 / 上传动作
  // 就能把它当作普通 ref 使用。菜单项只在打开菜单后存在，且可能没有 id。
  async function tagAttachmentEntry(s, selector, text, id) {
    const wanted = String(text || '').replace(/\s+/g, ' ').trim();
    const js = `(function(){
      var nodes = document.querySelectorAll(${JSON.stringify(selector)});
      var wanted = ${JSON.stringify(wanted)};
      for (var i = 0; i < nodes.length; i++) {
        var el = nodes[i];
        var rect = el.getBoundingClientRect();
        if (!rect || rect.width <= 0 || rect.height <= 0) continue;
        if (wanted) {
          var got = String(el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim();
          if (got !== wanted) continue;
        }
        el.setAttribute('data-ai-id', ${JSON.stringify(id)});
        return { ok: true };
      }
      return { ok: false, count: nodes.length };
    })()`;
    const hit = await pageManager.evaluate(js, s.tabId);
    return !!(hit && hit.ok === true);
  }

  async function attachComputerScreenshot(s, file, epoch) {
    const attachment = s.provider && s.provider.agentReply && s.provider.agentReply.attachmentInput;
    if (!attachment) return { ok: false, error: 'attachment_unsupported' };
    try {
      let target = attachment;
      if (typeof attachment === 'object') {
        if (typeof attachment.open !== 'string' || !attachment.item
          || typeof attachment.item.selector !== 'string' || typeof attachment.item.text !== 'string') {
          return { ok: false, error: 'attachment_invalid_config' };
        }
        if (!(await tagAttachmentEntry(s, attachment.open, '', 'bface-attachment-open'))) {
          return { ok: false, error: 'attachment_open_missing' };
        }
        const opened = await pageManager.executeAction('click', 'bface-attachment-open', {}, s.tabId);
        if (!opened || opened.success !== true) {
          return {
            ok: false,
            error: 'attachment_open_failed: ' + String((opened && opened.error) || 'click_failed').slice(0, 160),
          };
        }
        let optionReady = false;
        for (let attempt = 0; attempt < 30; attempt++) {
          if (!currentEpoch(s, epoch)) return { ok: false, error: 'cancelled' };
          if (await tagAttachmentEntry(s, attachment.item.selector, attachment.item.text, 'bface-attachment-option')) {
            optionReady = true;
            break;
          }
          await wait(50);
        }
        if (!optionReady) return { ok: false, error: 'attachment_option_missing' };
        // 菜单项不是 file input，走的是 upload 的「点触发器捕获临时 input」
        // 分支；该分支按 CSS 选择器定位触发器，所以传刚打上的属性选择器。
        target = '[data-ai-id="bface-attachment-option"]';
      }
      const uploaded = await pageManager.executeAction('upload', target, { file }, s.tabId);
      if (!uploaded || uploaded.success !== true) {
        return { ok: false, error: String((uploaded && uploaded.error) || 'upload_failed').slice(0, 200) };
      }
      // Doubao uploads asynchronously after the input's change event; let the
      // preview settle before sendPrompt presses Enter.
      await wait(800);
      return currentEpoch(s, epoch) ? { ok: true } : { ok: false, error: 'cancelled' };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e).slice(0, 200) };
    }
  }

  function stillOnSessionChat(s) {
    const wc = live(s.tabId);
    if (!wc) return false;
    if (typeof wc.isLoading === 'function' && wc.isLoading()) return false;
    const url = wc.getURL ? wc.getURL() : '';
    if (!getProviderForUrl(url)) return false;
    return chatKeyOf(url, s.provider) === s.lastChatKey;
  }

  async function confirmSessionChat(s, epoch) {
    if (stillOnSessionChat(s)) return true;
    const wc = live(s.tabId);
    if (!wc) return false;
    if (typeof wc.isLoading === 'function' && wc.isLoading()) return false;
    if (await handleSpaConversationChange(s, epoch, wc) === false) return false;
    if (!currentEpoch(s, epoch) || s.needsBaseline) return false;
    return stillOnSessionChat(s);
  }

  async function handleReply(s, reply, epoch) {
    const parsed = parseListenableReply(reply.text);
    if (parsed.kind === 'none') return;

    if (parsed.kind === 'chat') {
      s.jsonRetryPending = false;
      s.statusText = '收到回复 · 监听中';
      if (s.listening) s.statusText = '监听中 · 等待你的下一条消息';
      pushState(s.tabId);
      return 'chat';
    }

    // Batch steps are counted one by one as they actually execute.
    if (!(parsed.kind === 'tool' && parsed.action.name === 'batch')) s.steps += 1;
    s.busy = true;
    if (parsed.kind === 'invalid') {
      s.lastError = parsed.error || 'invalid_reply';
      if (parsed.error === 'invalid_json' && !s.jsonRetryPending) {
        s.jsonRetryPending = true;
        s.statusText = '回复不是合法 JSON，正在请模型重新输出…';
        pushState(s.tabId);
        const sent = await deliverPrompt(
          s, epoch, buildInvalidJsonRetryMessage(parsed.detail),
          '正在请模型重新输出合法 JSON…'
        );
        if (!currentEpoch(s, epoch)) return;
        if (sent.ok) {
          s.statusText = '已请模型重新输出合法 JSON · 等待回复';
          pushState(s.tabId);
        } else {
          s.jsonRetryPending = false;
        }
        return;
      }
      s.jsonRetryPending = false;
      s.busy = false;
      // One retry per invalid JSON reply. If the model is still invalid, stop
      // and let the user re-inject; never loop indefinitely.
      s.statusText = '回复不符合工具协议，本次未执行；可再次注入提示词';
      pushState(s.tabId);
      return;
    }

    s.jsonRetryPending = false;
    if (parsed.kind === 'final') {
      s.busy = false;
      s.lastError = '';
      s.lastAnswer = parsed.action.text;
      s.statusText = '收到 final · 监听继续，等待你的下一条消息';
      pushState(s.tabId);
      return;
    }

    s.lastError = '';
    if (parsed.action.name !== 'batch') s.toolCalls += 1;
    s.statusText = parsed.action.name === 'batch'
      ? '正在顺序执行 batch（' + parsed.action.args.calls.length + ' 步）…'
      : '正在执行 ' + parsed.action.name + '…';
    pushState(s.tabId);
    let result;
    try {
      result = await executeSessionTool(s, parsed.action, epoch);
    } catch (e) {
      result = {
        ok: false,
        error: 'tool_failed',
        message: String((e && e.message) || e).slice(0, 500),
      };
    }
    const screenshotFile = result && typeof result.file === 'string' ? result.file : '';
    if (!currentEpoch(s, epoch)) {
      if (screenshotFile) cleanupToolFile(result);
      return;
    }
    if (!(await confirmSessionChat(s, epoch))) {
      if (screenshotFile) cleanupToolFile(result);
      if (currentEpoch(s, epoch)) s.busy = false;
      return;
    }
    s.lastResult = result;
    s.lastTool = parsed.action.name;
    let messageResult = result;
    let sent;
    try {
      if (parsed.action.name === 'computer' && screenshotFile) {
        messageResult = { ...result };
        delete messageResult.file;
        s.statusText = '正在附上电脑截图…';
        pushState(s.tabId);
        const attached = await attachComputerScreenshot(s, screenshotFile, epoch);
        if (!currentEpoch(s, epoch)) return;
        if (!(await confirmSessionChat(s, epoch))) {
          s.busy = false;
          return;
        }
        messageResult.screenshot_attached = attached.ok;
        if (!attached.ok) messageResult.screenshot_error = attached.error;
      }
      if (!(await confirmSessionChat(s, epoch))) {
        s.busy = false;
        return;
      }
      const text = buildToolResultMessage(s.steps, parsed.action.name, messageResult);
      sent = await deliverPrompt(s, epoch, text, '正在回填 ' + parsed.action.name + ' 结果…');
    } finally {
      if (screenshotFile) cleanupToolFile(result);
    }
    if (sent.ok) {
      s.statusText = s.listening ? '已回填 ' + parsed.action.name + ' · 等待回复' : '已发送工具结果';
      pushState(s.tabId);
    }
  }

  function resetConversationState(s, keepPending) {
    s.needsBaseline = true;
    s.injected = false;
    if (!keepPending) {
      s.pendingInject = false;
      s.pendingGoal = '';
    }
    s.jsonRetryPending = false;
    s.busy = false;
    s.lastError = '';
    // Permission is a tab-level switch owned by the user. Switching chats
    // only tears down in-flight grants' side effects; it must never flip a
    // switch the user chose. (Reopening a helper is gated by the saved flag.)
    closeSessionComputer(s);
    abortSessionShell(s);
    cleanupSessionShell(s);
    s.knownMessageIds = new Set();
    s.seen = new Set();
    s.chatAcks = new Map();
    s.replyBaselineHadMessages = false;
    s.expectReply = false;
    s.lastPromptText = '';
    s.conversationTag = randomUUID();
    s.statusText = s.pendingInject
      ? '已切换对话 · 正在准备注入提示词…'
      : '已切换对话 · 请再次注入提示词';
  }

  function recentUserTextMatchesLastSent(s, rows) {
    const sent = oneLine(s.lastPromptText);
    if (!sent || !s.conversationTag || !Array.isArray(rows)) return false;
    const head = sent.slice(0, Math.min(160, sent.length));
    const tail = sent.slice(-Math.min(120, sent.length));
    return rows.some((row) => {
      const text = oneLine(row);
      if (!text) return false;
      if (!text.includes(s.conversationTag)) return false;
      if (text === sent) return true;
      return text.includes(head) && text.includes(tail);
    });
  }

  /**
   * Returns false when a URL transition could not be classified yet (the DOM
   * read failed). The caller must not consume replies from the previous,
   * already-discarded document in that case.
   */
  async function handleSpaConversationChange(s, epoch, wc) {
    const key = chatKeyOf(wc.getURL ? wc.getURL() : '', s.provider);
    const previous = s.lastChatKey;
    if (previous === key) return true;
    if (!key) {
      const url = wc.getURL ? wc.getURL() : '';
      const stillOnChat = aiProviders.isProviderChatUrl(url, s.provider);
      // A provider-internal detour (sign-in / risk wall / settings) is not a
      // new conversation. The chat URL returns to the same key afterwards;
      // resetting here would clear the known-id anchor and swallow the reply.
      let sameProviderOrigin = false;
      try { sameProviderOrigin = new URL(url).origin === new URL(s.provider.chatUrl).origin; } catch (_) {}
      if (!stillOnChat && sameProviderOrigin) return true;
      s.lastChatKey = '';
      // /chat/ is a brand-new blank conversation, still inside the provider.
      // Preserve a just-queued inject there; clear it only when actually leaving
      // the chat surface for another site.
      resetConversationState(s, stillOnChat);
      pushState(s.tabId);
      return true;
    }
    const temporaryPrefix = s.provider.agentReply && s.provider.agentReply.temporaryChatPrefix;
    if (!previous && temporaryPrefix && key.startsWith(temporaryPrefix)) {
      // First send from /chat creates a temporary conversation id. This is the
      // same just-created chat (an existing saved conversation is never
      // addressed by the provider's temporary prefix). Other URL changes still
      // require a visible known message anchor.
      s.lastChatKey = key;
      await rememberMessageIds(s, epoch);
      return true;
    }
    // Doubao swaps /chat or local_… to the permanent conversation id after the
    // first message. Treat every non-empty URL change the same way: it is the
    // same conversation only while a previously captured message id is still
    // in the DOM. Historical tool JSON must never be replayed after a switch.
    await wait(Math.min(150, pollMs));
    if (!currentEpoch(s, epoch)) return true;
    let ids = null;
    try { ids = await readMessageIds(s.tabId, s.provider); } catch (_) { ids = null; }
    if (!currentEpoch(s, epoch)) return true;
    if (!Array.isArray(ids)) return false;
    if (ids.some((id) => s.knownMessageIds.has(id))) {
      for (const id of ids) if (id) s.knownMessageIds.add(id);
      s.lastChatKey = key;
      return true;
    }
    // Doubao may only assign data-message-id at the same instant it replaces
    // local_… with the permanent id. In that case the id anchor cannot exist
    // before the transition. For a just-created blank/local conversation, the
    // message we ourselves just sent is the stable anchor: accept the switch
    // only when the newest user message still contains that exact text.
    // Some providers keep a blank conversation under a path and only append
    // its id after the first send (Yuanbao: /chat/<agent> → /chat/<agent>/<id>),
    // so the blank key is a strict prefix of the real one. Only accept that
    // extension when no message had been captured yet and the newest user
    // message is still the prompt we just sent — otherwise this could hide a
    // real switch to a historical conversation.
    // 元宝发送前是 /chat/<agentId>（单段），发出后追加 /<conversationId>。
    // 新会话锚点可能在 URL 变化前就先被记住（刚刚发出的用户消息），所以不能
    // 要求 knownMessageIds 为空；这里只认往当前单段对话路径下追加子路径。
    const extendedBlankChat = !!previous && !previous.includes('/') && key.startsWith(previous + '/');
    const earlierIsTemporary = previous === '' || extendedBlankChat
      || (temporaryPrefix && previous.startsWith(temporaryPrefix));
    if (earlierIsTemporary && s.lastPromptText) {
      let userTexts = null;
      try { userTexts = await readUserTexts(s.tabId, s.provider); } catch (_) { userTexts = null; }
      if (!currentEpoch(s, epoch)) return true;
      if (recentUserTextMatchesLastSent(s, userTexts)) {
        for (const id of ids) if (id) s.knownMessageIds.add(id);
        s.lastChatKey = key;
        return true;
      }
    }
    s.lastChatKey = key;
    resetConversationState(s, true);
    pushState(s.tabId);
    return true;
  }

  async function syncIdleSessionConversation(s) {
    if (s.disposed || s.loop || s.listening || s.pendingInject) return;
    const wc = live(s.tabId);
    if (!wc) return;
    if (typeof wc.isLoading === 'function' && wc.isLoading()) return;
    const epoch = s.epoch;
    await handleSpaConversationChange(s, epoch, wc);
    if (!currentEpoch(s, epoch)) return;
    pushState(s.tabId);
  }

  function ensureLoop(s) {
    if (s.loop || s.disposed) return;
    const epoch = s.epoch;
    s.loop = (async () => {
      while (currentEpoch(s, epoch) && (s.listening || s.pendingInject)) {
        const wc = live(s.tabId);
        if (!wc) {
          s.disposed = true;
          s.listening = false;
          abortSessionShell(s);
          closeSessionComputer(s);
          cleanupSessionShell(s);
          sessions.delete(s.tabId);
          return;
        }
        // Never classify a URL change from the old document while a navigation
        // is still in progress: after a full switch to an old conversation the
        // old DOM can still be readable for a moment, its message ids would
        // overlap, and that conversation's historical tool calls would be
        // mistaken for fresh ones. Wait for the new document to finish.
        if (typeof wc.isLoading === 'function' && wc.isLoading()) {
          await wait(pollMs);
          continue;
        }
        if (await handleSpaConversationChange(s, epoch, wc) === false) {
          await wait(pollMs);
          continue;
        }
        if (!currentEpoch(s, epoch)) break;

        let progressed = false;
        if (s.needsBaseline) {
          if (await captureBaseline(s, epoch)) {
            progressed = true;
            if (s.listening && s.statusText === '正在准备监听…') {
              s.statusText = '监听中 · 等你发消息';
              pushState(s.tabId);
            }
          } else {
            await wait(pollMs);
            continue;
          }
        }
        if (!currentEpoch(s, epoch)) break;

        if (!s.listening) continue;
        if (!getProviderForUrl(wc.getURL ? wc.getURL() : '')) {
          await wait(pollMs);
          continue;
        }
        let replies;
        try { replies = await readReplies(s.tabId, s.provider); } catch (_) { replies = null; }
        if (!currentEpoch(s, epoch)) break;
        // A navigation can start while readReplies is in flight. Never consume
        // the old document's result after that happened (same race as the
        // loading guard at the top of the loop).
        if (typeof wc.isLoading === 'function' && wc.isLoading()) {
          await wait(pollMs);
          continue;
        }
        if (await handleSpaConversationChange(s, epoch, wc) === false) {
          await wait(pollMs);
          continue;
        }
        if (!currentEpoch(s, epoch)) break;
        if (s.needsBaseline) {
          // The URL change was detected after this reply list was read from the
          // old document. Discard it and rebuild the baseline for the new chat.
          await wait(0);
          continue;
        }
        if (!Array.isArray(replies)) {
          await wait(pollMs);
          continue;
        }
        for (const r of replies) if (r && r.id) s.knownMessageIds.add(r.id);
        let anchor = -1;
        for (let i = 0; i < replies.length; i++) {
          const id = replies[i] && replies[i].id;
          if (id && (s.seen.has(id) || s.chatAcks.has(id))) anchor = i;
        }
        let candidates;
        if (anchor >= 0) {
          candidates = replies.slice(anchor);
        } else if (s.replyBaselineHadMessages) {
          // 虚拟滚动移除旧回复时，只有刚发完提示词（expectReply）才允许
          // 无锚点消费新回复；旧历史已在 captureBaseline 记入 seen，是否
          // 已处理看 seen/chatAcks。不能用 knownBefore 排除：deliverPrompt
          // 发送后的 rememberMessageIds 可能把刚出现的回复记为 URL 锚点。
          if (!s.expectReply) {
            await wait(pollMs);
            continue;
          }
          candidates = replies.filter((r) => r && r.id);
        } else {
          candidates = replies;
        }
        const next = candidates
          .find((r) => {
            if (!r || !r.id || s.seen.has(r.id) || r.streaming || !String(r.text || '').trim()) return false;
            // 已确认过文本的普通回复不重复消费；同一 id 的文本变了（例如
            // 流式末尾才出现 JSON 代码块）就再判一次。
            return s.chatAcks.get(r.id) !== r.text;
          });
        if (next) {
          s.expectReply = false;
          try {
            const outcome = await handleReply(s, next, epoch);
            if (outcome === 'chat') s.chatAcks.set(next.id, next.text);
            else {
              s.chatAcks.delete(next.id);
              s.seen.add(next.id);
            }
          } catch (e) {
            if (currentEpoch(s, epoch)) {
              s.chatAcks.delete(next.id);
              s.seen.add(next.id);
              s.busy = false;
              s.lastError = String((e && e.message) || e).slice(0, 200);
              s.statusText = '监听出错：' + s.lastError.slice(0, 80);
              pushState(s.tabId);
            }
          }
          if (!currentEpoch(s, epoch)) break;
          continue;
        }
        if (replies.some((r) => r && r.streaming)) {
          await wait(pollMs);
          continue;
        }
        if (s.pendingInject) {
          const goal = s.pendingGoal;
          s.pendingGoal = '';
          s.pendingInject = false;
          const text = buildAgentPrompt(s.provider, goal, s.conversationTag);
          const sent = await deliverPrompt(s, epoch, text, goal ? '正在注入提示词和目标…' : '正在注入提示词…');
          if (sent.ok) {
            s.statusText = s.listening ? '监听中 · 等你发消息' : '提示词已注入';
            pushState(s.tabId);
          }
          continue;
        }
        if (!progressed) await wait(pollMs);
        else await wait(0);
      }
    })().catch((e) => {
      if (!s.disposed) {
        s.busy = false;
        s.lastError = String((e && e.message) || e);
        s.statusText = '监听出错：' + s.lastError.slice(0, 80);
        pushState(s.tabId);
      }
    }).finally(() => {
      s.loop = null;
      if (!s.disposed && (s.listening || s.pendingInject)) ensureLoop(s);
    });
  }

  function startListening(tabId) {
    const provider = providerForTab(tabId);
    if (!provider) return { ok: false, error: 'not_agent_chat' };
    const s = ensureSession(tabId, provider);
    if (!s.listening) {
      s.listening = true;
      s.needsBaseline = true;
      s.lastError = '';
      s.busy = false;
      s.jsonRetryPending = false;
      s.epoch += 1;
      s.statusText = s.injected ? '正在准备监听…' : '监听中 · 请手动注入提示词';
      pushState(tabId);
      ensureLoop(s);
    }
    return { ok: true };
  }

  function stopListening(tabId) {
    const s = sessions.get(tabId);
    if (!s) { pushState(tabId); return { ok: true }; }
    s.listening = false;
    s.pendingInject = false;
    s.pendingGoal = '';
    s.expectReply = false;
    s.needsBaseline = true;
    s.epoch += 1;
    s.busy = false;
    s.lastError = '';
    s.jsonRetryPending = false;
    abortSessionShell(s);
    closeSessionComputer(s);
    s.statusText = '已停止监听';
    pushState(tabId);
    return { ok: true };
  }

  function injectPrompt(tabId, goal) {
    const provider = providerForTab(tabId);
    if (!provider) return { ok: false, error: 'not_agent_chat' };
    const s = ensureSession(tabId, provider);
    if (!s.listening) {
      s.statusText = '先点「开始监听」，再注入提示词';
      pushState(tabId);
      return { ok: false, error: 'not_listening' };
    }
    s.pendingInject = true;
    if (goal !== undefined) s.pendingGoal = oneLine(goal);
    s.lastError = '';
    s.jsonRetryPending = false;
    s.statusText = '已排队 · 将注入提示词';
    pushState(tabId);
    ensureLoop(s);
    return { ok: true };
  }

  function setSystemEnabled(tabId, enabled) {
    const provider = providerForTab(tabId);
    if (!provider) return { ok: false, error: 'not_agent_chat' };
    const s = ensureSession(tabId, provider);
    s.systemEnabled = enabled === true;
    if (!s.systemEnabled) {
      abortSessionShell(s);
      disposeSessionShellPool(s);
    }
    pushState(tabId);
    return { ok: true };
  }

  function setComputerEnabled(tabId, enabled) {
    const provider = providerForTab(tabId);
    if (!provider) return { ok: false, error: 'not_agent_chat' };
    const s = ensureSession(tabId, provider);
    s.computerEnabled = enabled === true;
    if (!s.computerEnabled) closeSessionComputer(s);
    pushState(tabId);
    return { ok: true };
  }

  function updateSendPacing(tabId, payload) {
    const provider = providerForTab(tabId);
    if (!provider) return { ok: false, error: 'not_agent_chat' };
    const s = ensureSession(tabId, provider);
    const normalized = sendPacingLib.normalizeSendPacing(payload);
    if (!normalized.ok) {
      s.pacingError = {
        invalid_min: '最小间隔需为 0–3600 秒，最多两位小数',
        invalid_max: '最大间隔需为 0–3600 秒，最多两位小数',
        min_exceeds_max: '最小间隔不能大于最大间隔',
      }[normalized.error] || '发送间隔无效';
      pushState(tabId);
      return { ok: false, error: normalized.error };
    }
    sendPacing = normalized.value;
    if (settingsStore && typeof settingsStore.setSendPacing === 'function') {
      try { settingsStore.setSendPacing(sendPacing); } catch (_) { /* 写盘失败保留内存态 */ }
    }
    for (const session of sessions.values()) {
      session.pacingError = '';
      pushState(session.tabId);
    }
    return { ok: true };
  }

  function handleUi(tabId, payload) {
    const action = payload && typeof payload === 'object' ? String(payload.action || '') : String(payload || '');
    if (tabId === null || tabId === undefined) return { ok: false, error: 'not_a_tab' };
    if (!providerForTab(tabId)) return { ok: false, error: 'not_agent_chat' };
    if (action === 'hello') {
      const existing = sessions.get(tabId);
      if (existing) {
        syncIdleSessionConversation(existing).catch(() => {
          /* 状态同步失败不阻塞 hello；下一轮或下一次操作会重试 */
        });
      }
      pushState(tabId);
      return { ok: true };
    }
    if (action === 'inject') return injectPrompt(tabId);
    if (action === 'listen_on' || (action === 'toggle' && payload && payload.desired === true)) return startListening(tabId);
    if (action === 'listen_off' || (action === 'toggle' && payload && payload.desired === false)) return stopListening(tabId);
    if (action === 'system_on') return setSystemEnabled(tabId, true);
    if (action === 'system_off') return setSystemEnabled(tabId, false);
    if (action === 'computer_on') return setComputerEnabled(tabId, true);
    if (action === 'computer_off') return setComputerEnabled(tabId, false);
    if (action === 'set_pacing') return updateSendPacing(tabId, payload);
    return { ok: false, error: 'unknown_action' };
  }

  function dispose() {
    for (const s of sessions.values()) {
      s.disposed = true;
      s.listening = false;
      s.pendingInject = false;
      s.epoch += 1;
      abortSessionShell(s);
      closeSessionComputer(s);
      cleanupSessionShell(s);
    }
    sessions.clear();
  }

  function closeTabSession(tabId) {
    const s = sessions.get(tabId);
    if (!s) return;
    s.disposed = true;
    s.listening = false;
    s.pendingInject = false;
    s.busy = false;
    s.epoch += 1;
    abortSessionShell(s);
    closeSessionComputer(s);
    cleanupSessionShell(s);
    sessions.delete(tabId);
  }

  return {
    handleUi,
    startListening,
    stopListening,
    injectPrompt,
    getState: stateFor,
    pushState,
    closeTabSession,
    dispose,
    // 单测可观测性：不用于业务逻辑。
    _sessions: sessions,
  };
}
