// tests/test_ai_agent.js — 豆包页内常驻会话：协议解析和按 tab 的监听状态机。
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { createRequire } from 'node:module';
import {
  buildAgentPrompt,
  buildInvalidJsonRetryMessage,
  buildToolResultMessage,
  compactTreeNodes,
  createAiAgentRuntime,
  executeAgentTool,
  extractJsonObject,
  normalizeAgentUrl,
  parseAgentAction,
  parseListenableReply,
  readAgentTree,
  readAgentReplies,
  readAgentMessageIds,
  readAgentRawReply,
  chatGptConversationIdFromUrl,
  chatGptRawMessageText,
  readAgentUserTexts,
  runAgentAct,
  runAgentEvaluate,
  runAgentFill,
} from '../src/main/ai_agent.js';

const nodeRequire = createRequire(import.meta.url);
const ai = nodeRequire('../src/shared/ai_providers.cjs');
const INDEX_SOURCE = fs.readFileSync(new URL('../src/main/index.js', import.meta.url), 'utf8');
const AGENT_SOURCE = fs.readFileSync(new URL('../src/main/ai_agent.js', import.meta.url), 'utf8');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(check, label = 'condition', timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) return;
    await wait(2);
  }
  throw new Error('timeout waiting for ' + label);
}

function toolResultFromMessage(message) {
  const m = String(message || '').match(/^\[\d+\] [a-z_]+ · (\{.*\})(?:\n|$)/);
  return m ? extractJsonObject(m[1]) : null;
}

function makeHarness() {
  const tabs = new Map();
  const repliesByTab = new Map();
  const autoByTab = new Map();
  const messageIdsByTab = new Map();
  const userTextsByTab = new Map();
  const groupByTab = new Map();
  const sent = [];
  const toolCalls = [];
  const computerCalls = [];
  const shellSignals = [];
  const uploads = [];
  const rawByReplyId = new Map();
  const waitCalls = [];
  const notes = [];
  let nextTabId = 0;
  let nextReplyId = 0;
  let failNext = 0;
  let failure = 'login_required';
  let toolHook = null;
  let sendHook = null;
  let randomValue = 0.5;

  function makeWc() {
    let url = '';
    let loading = false;
    const sentToPage = [];
    return {
      getURL: () => url,
      getTitle: () => '测试页',
      isDestroyed: () => false,
      isLoading: () => loading,
      send: (channel, payload) => sentToPage.push({ channel, payload }),
      _setURL: (next) => { url = next; },
      _setLoading: (next) => { loading = !!next; },
      _sent: sentToPage,
    };
  }

  function addTab(url, title = '测试页', group = 'human') {
    const id = ++nextTabId;
    const wc = makeWc();
    wc._setURL(url);
    wc.getTitle = () => title;
    tabs.set(id, { webContents: wc });
    repliesByTab.set(id, []);
    autoByTab.set(id, []);
    messageIdsByTab.set(id, new Set());
    userTextsByTab.set(id, []);
    groupByTab.set(id, group);
    return id;
  }

  const target = addTab('https://target.test/', '目标页');
  const chat = addTab('https://www.doubao.com/chat/conv-a', '豆包');

  const pageManager = {
    tabs,
    activeTab: chat,
    listTabs: () => [...tabs].map(([id, view]) => ({
      id,
      title: view.webContents.getTitle(),
      url: view.webContents.getURL(),
      active: pageManager.activeTab === id,
      group: groupByTab.get(id) || 'human',
    })),
    groupOfTab: (id) => groupByTab.get(id) || 'human',
    setActive: (id) => { pageManager.activeTab = id; return true; },
    newTabInGroup: (group, url, opts = {}) => {
      const id = addTab(url || 'about:blank', '新标签页', group || 'human');
      if (opts.show !== false) pageManager.activeTab = id;
      return id;
    },
    navigate: async (url, id) => {
      const wc = tabs.get(id) && tabs.get(id).webContents;
      if (wc) wc._setURL(url);
      return { ok: true, url };
    },
    closeTab: (id) => {
      if (!tabs.has(id)) return false;
      tabs.delete(id);
      repliesByTab.delete(id);
      autoByTab.delete(id);
      messageIdsByTab.delete(id);
      userTextsByTab.delete(id);
      groupByTab.delete(id);
      return true;
    },
    executeAction: async (action, target, params) => {
      if (action !== 'upload') return { success: false, error: 'unsupported_action' };
      const file = params && params.file;
      let bytes = 0;
      try { bytes = fs.statSync(file).size; } catch (_) { bytes = 0; }
      uploads.push({ target, file, bytes });
      return { success: true, uploaded: file };
    },
  };

  function reply(tabId, text, options = {}) {
    const id = options.id || ('r' + (++nextReplyId));
    repliesByTab.get(tabId).push({ id, text, streaming: !!options.streaming });
    messageIdsByTab.get(tabId).add(id);
    if (options.rawText !== undefined) rawByReplyId.set(id, options.rawText);
    return id;
  }

  function prependReply(tabId, text, options = {}) {
    const id = options.id || ('r' + (++nextReplyId));
    repliesByTab.get(tabId).unshift({ id, text, streaming: !!options.streaming });
    messageIdsByTab.get(tabId).add(id);
    return id;
  }

  function autoReply(tabId, text, options = {}) {
    autoByTab.get(tabId).push({ text, options });
  }

  async function sendPrompt({ text, tabId, shouldContinue }) {
    if (typeof shouldContinue === 'function' && !shouldContinue()) return { ok: false, error: 'cancelled' };
    sent.push({ text, tabId });
    if (typeof sendHook === 'function') {
      const overridden = await sendHook({ text, tabId });
      if (overridden !== undefined) return overridden;
    }
    if (failNext > 0) {
      failNext--;
      return { ok: false, error: failure };
    }
    // A real sent user message appears in the message list (and becomes an
    // anchor when the site rewrites its temporary local_… URL to the final id).
    messageIdsByTab.get(tabId).add('u-' + tabId + '-' + sent.length);
    const queue = autoByTab.get(tabId);
    if (queue && queue.length) {
      const next = queue.shift();
      reply(tabId, next.text, next.options);
    }
    return { ok: true, sent: true, via: 'enter' };
  }

  async function runTool(targetTab, action, context) {
    toolCalls.push({ targetTab, action });
    if (typeof toolHook === 'function') {
      const overridden = await toolHook(action, targetTab, context);
      if (overridden !== undefined) return overridden;
    }
    if (action.name === 'read_page') {
      return { ok: true, title: '目标页', url: 'https://target.test/', text: '目标页正文' };
    }
    if (action.name === 'open_url' || action.name === 'navigate') {
      await pageManager.navigate(action.args.url, targetTab);
      return { ok: true, url: action.args.url };
    }
    if (action.name === 'get_tree') return { ok: true, title: '目标页', url: 'https://target.test/', nodes: [], total: 0 };
    if (action.name === 'act') return { success: true, clicked_via: 'cdp-click' };
    if (action.name === 'fill') return { success: true, matched: true };
    if (action.name === 'evaluate') return { ok: true, value: '目标页标题' };
    if (action.name === 'shell') {
      shellSignals.push(context && context.signal);
      if (action.args.command === 'WAIT_FOR_ABORT') {
        const signal = context && context.signal;
        if (!signal) return { ok: false, error: 'missing_signal' };
        if (signal.aborted) {
          return { ok: true, exit_code: null, stdout: '', stderr: '', aborted: true };
        }
        return await new Promise((resolve) => {
          signal.addEventListener('abort', () => resolve({
            ok: true, exit_code: null, stdout: '', stderr: '', aborted: true,
          }), { once: true });
        });
      }
      return { ok: true, exit_code: 0, stdout: 'SHELL_OK', stderr: '', timed_out: false, truncated: false };
    }
    return { ok: false, error: 'unknown_tool' };
  }

  let computerResult = { ok: true, text: 'COMPUTER_OK' };
  const computer = {
    async call(args) {
      computerCalls.push(args);
      return typeof computerResult === 'function' ? computerResult(args) : computerResult;
    },
    close() { computerCalls.push({ __close: true }); },
  };

  const runtime = createAiAgentRuntime({
    pageManager,
    recentActiveTabs: [chat, target],
    readReplies: async (tabId) => (repliesByTab.get(tabId) || []).map((r) => ({ ...r })),
    readMessageIds: async (tabId) => Array.from(messageIdsByTab.get(tabId) || []),
    readUserTexts: async (tabId) => {
      const texts = userTextsByTab.get(tabId);
      return Array.isArray(texts) ? texts.slice() : null;
    },
    readRawReply: async (tabId, provider, reply) => rawByReplyId.get(reply && reply.id) ?? null,
    sendPrompt,
    runTool,
    createComputer: () => computer,
    wait: async (ms) => {
      waitCalls.push(ms);
      await wait(Math.min(Number(ms) || 0, 2));
    },
    random: () => randomValue,
    pollMs: 1,
    baselineSettleMs: 0,
    sendTimeoutMs: 1000,
    notify: (msg) => notes.push(msg),
  });

  return {
    runtime,
    pageManager,
    target,
    chat,
    sent,
    toolCalls,
    computerCalls,
    shellSignals,
    uploads,
    waitCalls,
    setRandom: (value) => { randomValue = value; },
    setComputerResult: (result) => { computerResult = result; },
    setToolHook: (fn) => { toolHook = fn; },
    setSendHook: (fn) => { sendHook = fn; },
    notes,
    addTab,
    groupOf: (tabId) => groupByTab.get(tabId) || 'human',
    setGroup: (tabId, group) => groupByTab.set(tabId, group),
    reply,
    prependReply,
    autoReply,
    setMessageIds: (tabId, ids) => { messageIdsByTab.set(tabId, new Set(ids)); },
    setUserTexts: (tabId, texts) => { userTextsByTab.set(tabId, texts.slice()); },
    dropReply: (tabId, id) => {
      const list = repliesByTab.get(tabId) || [];
      const index = list.findIndex((r) => r.id === id);
      if (index >= 0) list.splice(index, 1);
      messageIdsByTab.get(tabId)?.delete(id);
    },
    setReply: (tabId, id, patch) => {
      const target = (repliesByTab.get(tabId) || []).find((r) => r.id === id);
      if (!target) throw new Error('missing reply ' + id);
      Object.assign(target, patch);
    },
    beginListening: (tabId = chat) => {
      runtime.startListening(tabId);
      runtime.injectPrompt(tabId);
    },
    state: (tabId = chat) => runtime.getState(tabId),
    failNextSends: (count, error = 'login_required') => { failNext = count; failure = error; },
    wc: (tabId) => tabs.get(tabId).webContents,
  };
}

describe('Web AI agent 文本协议', () => {
  it('A-1 提示词给出持续会话、收敛工具集、单一 JSON 协议和完成即止', () => {
    const prompt = buildAgentPrompt(ai.getAiProvider('doubao'), '  读一下\n这个页面  ');
    expect(prompt).toContain('持续会话');
    expect(prompt).toContain('read_page()');
    expect(prompt).toContain('open_url(url)');
    expect(prompt).toContain('list_tabs()');
    expect(prompt).toContain('navigate(url)');
    expect(prompt).toContain('switch_tab(tab_id)');
    expect(prompt).toContain('其它 AI 聊天页');
    expect(prompt).toContain('close_tab(tab_id)');
    expect(prompt).toContain('get_tree(query?)');
    expect(prompt).toContain('act');
    expect(prompt).toContain('fill');
    expect(prompt).toContain('js');
    expect(prompt).toContain('shell');
    expect(prompt).toContain('system_disabled');
    expect(prompt).toContain('computer 操作本机图形界面');
    expect(prompt).toContain('操作电脑');
    expect(prompt).toContain('computer_disabled');
    // 2026-12-20：用户要本机 shell 时，豆包自带了云沙箱 shell，首版提示还说
    // “只有操作浏览器才输出 JSON”，结果真实会话 steps=0，它没调用 BFace。
    // shell 是 BFace 工具，不是“非浏览器任务”；操作双面开关名与面板一致。
    expect(prompt).toContain('需要调用 BFace 工具');
    expect(prompt).toContain('操作双面');
    expect(prompt).toContain('不要改用其他执行环境或云端沙箱');
    expect(prompt).not.toContain('只有需要操作浏览器时才输出 JSON');
    // 真实第 4 次回复把 shell 的 \( 原样写进了 JSON 字符串；明确合法转义示例。
    expect(prompt).toContain('JSON 字符串里的反斜杠必须转义');
    expect(prompt).toContain('shell 里的 \\( 在 JSON 里要写成 \\\\(，反斜杠本身写成 \\\\');
    expect(prompt).toContain('type(text，最多2000字)');
    expect(prompt).toContain('app_not_frontmost');
    expect(buildAgentPrompt(ai.getAiProvider('doubao'), '', 'tag_abc')).toContain('本机会话标记：tag_abc');
    expect(prompt).not.toContain('本机会话标记');
    expect(prompt).toContain('原页面保留');
    expect(prompt).toContain('final(text)');
    expect(prompt).toContain('batch');
    expect(prompt).toContain('只接受 2-5 个步骤');
    expect(prompt).toContain('常驻 main shell');
    expect(prompt).toContain('args.shell:"dev"');
    expect(prompt).toContain('后台日志重定向到文件');
    expect(prompt).toContain('连续逻辑优先用一段 js 一次完成');
    expect(prompt).toContain('一条回复只发一个');
    expect(prompt).toContain('不要编造工具结果，等 BFace 回填后再继续');
    expect(prompt).toContain('batch 只能放浏览器操作工具');
    expect(prompt).toContain('不能放 js/shell/computer，也不能嵌套');
    expect(prompt).not.toContain('只有 get_tree/act/fill 做不到时才用');
    expect(prompt).not.toContain('每次只调用一个工具');
    expect(prompt).toContain('用 Markdown 的 json 代码块只输出一个标准工具调用');
    expect(prompt).toContain('{"tool":"工具名","args":{...}}');
    expect(prompt).toContain('不要输出 DSML/XML 标签或平台自带的 tool_calls');
    expect(prompt).not.toContain('OpenAI 通用形状');
    expect(prompt).toContain('任务完成后直接正常回答或调用 final(text)，不必再输出 JSON');
    expect(prompt.length).toBeLessThan(2500);
    const retry = buildInvalidJsonRetryMessage('bad json');
    expect(retry).toContain('用 {"tool":"名称","args":{...}} 的 JSON 代码块');
    expect(retry).not.toContain('OpenAI tool_calls/function_call');
    expect(prompt).toContain('本次用户目标：读一下 这个页面');
    expect(prompt).not.toContain('\n');
  });

  it('A-2 JSON 解析、URL 归一化和常驻模式的工具判定', () => {
    expect(parseAgentAction('{"tool":"read_page","args":{}}')).toEqual({
      ok: true, action: { type: 'tool', name: 'read_page', args: {} },
    });
    expect(parseAgentAction('{"tool":"final","arguments":{"text":"标题是 {A}"}}')).toEqual({
      ok: true, action: { type: 'final', text: '标题是 {A}' },
    });
    expect(parseAgentAction('{"tool":"open_url","args":{"url":"file:///etc/passwd"}}'))
      .toMatchObject({ ok: false, error: 'invalid_url' });
    expect(parseAgentAction('{"tool":"navigate","args":{"url":"https://example.com/a"}}')).toEqual({
      ok: true, action: { type: 'tool', name: 'navigate', args: { url: 'https://example.com/a' } },
    });
    expect(parseAgentAction('{"tool":"list_tabs","args":{}}')).toEqual({
      ok: true, action: { type: 'tool', name: 'list_tabs', args: {} },
    });
    expect(parseAgentAction('{"tool":"switch_tab","args":{"tab_id":"7"}}')).toEqual({
      ok: true, action: { type: 'tool', name: 'switch_tab', args: { tabId: 7 } },
    });
    expect(parseAgentAction('{"tool":"close_tab","args":{}}')).toEqual({
      ok: true, action: { type: 'tool', name: 'close_tab', args: { tabId: null } },
    });
    expect(parseAgentAction('{"tool":"switch_tab","args":{"tab_id":"x"}}'))
      .toMatchObject({ ok: false, error: 'invalid_tab_id' });
    expect(parseAgentAction('{"tool":"get_tree","args":{"query":"搜索"}}')).toEqual({
      ok: true, action: { type: 'tool', name: 'get_tree', args: { query: '搜索' } },
    });
    expect(parseAgentAction('{"tool":"act","args":{"action":"click","target":"e:button-2"}}')).toEqual({
      ok: true,
      action: { type: 'tool', name: 'act', args: { action: 'click', target: 'e:button-2' } },
    });
    expect(parseAgentAction('{"tool":"act","args":{"action":"set_content","target":"e:text-1","text":"hi"}}'))
      .toMatchObject({ ok: true, action: { name: 'act', args: { action: 'setContent', text: 'hi' } } });
    expect(parseAgentAction('{"tool":"act","args":{"action":"rm -rf","target":"e:button-2"}}'))
      .toMatchObject({ ok: false, error: 'invalid_action' });
    expect(parseAgentAction('{"tool":"fill","args":{"field":"邮箱","value":"a@example.com"}}')).toEqual({
      ok: true, action: { type: 'tool', name: 'fill', args: { field: '邮箱', value: 'a@example.com' } },
    });
    expect(parseAgentAction('{"tool":"js","args":{"js":"document.title"}}')).toEqual({
      ok: true, action: { type: 'tool', name: 'evaluate', args: { js: 'document.title' } },
    });
    expect(parseAgentAction('{"tool":"js","args":{"js":""}}')).toMatchObject({ ok: false, error: 'empty_js' });
    expect(parseAgentAction('{"tool":"shell","args":{"command":"echo hi","cwd":"~/tmp","timeout_ms":5000}}'))
      .toEqual({
        ok: true,
        action: { type: 'tool', name: 'shell', args: { command: 'echo hi', cwd: '~/tmp', timeout_ms: 5000 } },
      });
    expect(parseAgentAction('{"tool":"shell","args":{"command":"   "}}'))
      .toMatchObject({ ok: false, error: 'invalid_command' });
    expect(parseAgentAction('{"tool":"shell","args":{"command":"echo","timeout_ms":"5"}}'))
      .toMatchObject({ ok: false, error: 'invalid_timeout' });
    expect(parseAgentAction('{"tool":"shell","args":{"command":"echo hi","shell":" dev "}}'))
      .toEqual({
        ok: true,
        action: { type: 'tool', name: 'shell', args: { command: 'echo hi', shell: 'dev' } },
      });
    expect(parseAgentAction('{"tool":"shell","args":{"command":"echo hi","shell":"bad name"}}'))
      .toMatchObject({ ok: false, error: 'invalid_shell' });
    expect(parseAgentAction('{"tool":"shell","args":{"command":"echo hi","shell":1}}'))
      .toMatchObject({ ok: false, error: 'invalid_shell' });
    expect(parseAgentAction('{"tool":"computer","args":{"action":"list"}}')).toEqual({
      ok: true, action: { type: 'tool', name: 'computer', args: { action: 'list' } },
    });
    expect(parseAgentAction('{"tool":"computer","args":{"action":"TREE","query":"保存"}}')).toEqual({
      ok: true, action: { type: 'tool', name: 'computer', args: { action: 'tree', query: '保存' } },
    });
    expect(parseAgentAction('{"tool":"computer","args":{"action":"click","target":"e3"}}')).toEqual({
      ok: true, action: { type: 'tool', name: 'computer', args: { action: 'click', target: 'e3' } },
    });
    expect(parseAgentAction('{"tool":"computer","args":{}}'))
      .toMatchObject({ ok: false, error: 'invalid_computer_action' });
    expect(parseAgentAction('不是 JSON')).toMatchObject({ ok: false, error: 'invalid_json' });
    expect(extractJsonObject('{"x":"a } b","y":1}')).toEqual({ x: 'a } b', y: 1 });
    expect(normalizeAgentUrl('https://example.com/x')).toBe('https://example.com/x');
    expect(normalizeAgentUrl('javascript:alert(1)')).toBe('');

    expect(parseListenableReply('```json\n{"tool":"read_page","args":{}}\n```').kind).toBe('tool');
    // 说明文字或代码围栏里的工具调用也要执行：常驻会话不能因为多一句解释就停住。
    expect(parseListenableReply('我先帮你开第一个站点。\n{"tool":"open_url","args":{"url":"https://absurd.website/"}}').kind)
      .toBe('tool');
    expect(parseListenableReply('我先说明一下。\n```json\n{"tool":"read_page","args":{}}\n```').kind).toBe('tool');
    expect(parseListenableReply('{"tool":"final","args":{"text":"好"}}').kind).toBe('final');
    expect(parseListenableReply('示例：{"tool":"open_url","args":{"url":"https://example.com"}} 仅供理解').kind).toBe('tool');
    expect(parseListenableReply('{"tool":"nope","args":{}}')).toMatchObject({ kind: 'invalid', error: 'unknown_tool' });
    expect(parseListenableReply('今天顺便聊点别的').kind).toBe('chat');
    // 说明文字里的坏 JSON：少一个右括号 / 字符串里反斜杠没转义，不能静默当聊天。
    const missingBrace = 'site/ 确实在远端 origin/main，先确认 docs。\njson\n'
      + '{"tool":"shell","args":{"command":"ls docs/index.html"}';
    expect(parseListenableReply(missingBrace)).toMatchObject({
      kind: 'invalid', error: 'invalid_json',
    });
    const badEscape = String.raw`我先查一下。
json
{"tool":"shell","args":{"command":"find . \( -name x \)"}}`;
    expect(parseListenableReply(badEscape)).toMatchObject({
      kind: 'invalid', error: 'invalid_json',
    });
    expect(parseListenableReply('集合用 { 和 } 表示。').kind).toBe('chat');
  });

  it('A-2g OpenAI / Anthropic 标准工具调用和 DSML 都归一为内部 action', () => {
    expect(parseAgentAction(JSON.stringify({
      tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'read_page', arguments: '{}' } }],
    }))).toEqual({ ok: true, action: { type: 'tool', name: 'read_page', args: {} } });
    expect(parseListenableReply('先看一眼。\n{"type":"function_call","name":"list_tabs","arguments":"{}"}'))
      .toMatchObject({ kind: 'tool', action: { type: 'tool', name: 'list_tabs', args: {} } });
    expect(parseListenableReply('{"type":"tool_use","id":"toolu_1","name":"read_page","input":{}}'))
      .toMatchObject({ kind: 'tool', action: { type: 'tool', name: 'read_page', args: {} } });
    expect(parseListenableReply('说明文字 {"tool":"get_tree","arguments":"{\\"query\\":\\"搜索\\"}"}'))
      .toMatchObject({ kind: 'tool', action: { name: 'get_tree', args: { query: '搜索' } } });
    expect(parseListenableReply(JSON.stringify({
      tool_calls: [{ type: 'function', function: { name: 'read_page', arguments: '{oops' } }],
    }))).toMatchObject({ kind: 'invalid', error: 'invalid_json' });

    const dsml = '<｜tool▁calls▁begin｜>\n<｜tool▁call▁begin｜>function<｜tool▁sep｜>'
      + '{"name":"read_page","arguments":"{}"}<｜tool▁call▁end｜>\n<｜tool▁calls▁end｜>';
    expect(parseListenableReply('我先看一下页面。\n' + dsml))
      .toMatchObject({ kind: 'tool', action: { type: 'tool', name: 'read_page', args: {} } });
    expect(parseListenableReply('{"tool":"read_page","args":{}} 然后 {"tool":"final","args":{"text":"完成"}}'))
      .toEqual({ kind: 'final', action: { type: 'final', text: '完成' } });
    expect(parseListenableReply('{"tool":"read_page","args":{}} 备用说明 {"tool":"nope","args":{}}').kind)
      .toBe('tool');
  });

  it('A-2h DeepSeek V4 DSML 的 canonical / mangled 形式可解析为工具调用', () => {
    const command = "cd /tmp && cat > a.txt <<'EOF'\nhello\nEOF\necho ok";
    const m = '｜｜DSML｜｜';
    const mangled = '我先看一下。\n<' + m + ' calls>\n<' + m + ' invoke name="shell">\n'
      + '<' + m + ' parameter name="command" string="true">' + command + '</' + m + ' parameter>\n'
      + '<' + m + ' parameter name="timeout_ms" string="false">5000</' + m + ' parameter>\n'
      + '</' + m + ' invoke>\n</' + m + ' calls>';
    expect(parseListenableReply(mangled)).toEqual({
      kind: 'tool',
      action: { type: 'tool', name: 'shell', args: { command, timeout_ms: 5000 } },
    });
    const c = '｜DSML｜';
    const canonical = '说明\n<' + c + ' tool_calls>\n<' + c + ' invoke name="get_tree">\n'
      + '<' + c + ' parameter name="query" string="true">搜索</' + c + ' parameter>\n'
      + '</' + c + ' invoke>\n</' + c + ' tool_calls>';
    expect(parseListenableReply(canonical)).toEqual({
      kind: 'tool',
      action: { type: 'tool', name: 'get_tree', args: { query: '搜索' } },
    });
    const argsWrapper = '说明\n<' + m + ' calls>\n<' + m + ' invoke name="js">\n'
      + '<' + m + ' parameter name="args" string="true">'
      + JSON.stringify({ js: 'document.title' }) + '</' + m + ' parameter>\n'
      + '</' + m + ' invoke>\n</' + m + ' calls>';
    expect(parseListenableReply(argsWrapper)).toEqual({
      kind: 'tool',
      action: { type: 'tool', name: 'evaluate', args: { js: 'document.title' } },
    });
    const argsObject = '说明\n<' + m + ' calls>\n<' + m + ' invoke name="act">\n'
      + '<' + m + ' parameter name="args" string="true">'
      + JSON.stringify({ action: 'click', target: 'e:button-236' }) + '</' + m + ' parameter>\n'
      + '</' + m + ' invoke>\n</' + m + ' calls>';
    expect(parseListenableReply(argsObject)).toEqual({
      kind: 'tool',
      action: { type: 'tool', name: 'act', args: { action: 'click', target: 'e:button-236' } },
    });
  });


  it('A-2i batch 只接受 2-5 个已校验的浏览器工具调用', () => {
    const parsed = parseAgentAction(JSON.stringify({
      tool: 'batch',
      args: {
        calls: [
          { tool: 'read_page', args: {} },
          { tool: 'get_tree', args: { query: '搜索' } },
          { tool: 'act', args: { action: 'click', target: 'e:button-2' } },
        ],
      },
    }));
    expect(parsed).toEqual({
      ok: true,
      action: {
        type: 'tool',
        name: 'batch',
        args: {
          calls: [
            { type: 'tool', name: 'read_page', args: {} },
            { type: 'tool', name: 'get_tree', args: { query: '搜索' } },
            { type: 'tool', name: 'act', args: { action: 'click', target: 'e:button-2' } },
          ],
        },
      },
    });
    expect(parseAgentAction(JSON.stringify({
      tool: 'batch', args: { calls: [{ tool: 'read_page', args: {} }] },
    }))).toMatchObject({ ok: false, error: 'invalid_batch_size' });
    expect(parseAgentAction(JSON.stringify({
      tool: 'batch',
      args: { calls: Array.from({ length: 6 }, () => ({ tool: 'read_page', args: {} })) },
    }))).toMatchObject({ ok: false, error: 'invalid_batch_size' });
    expect(parseAgentAction(JSON.stringify({
      tool: 'batch',
      args: {
        calls: [
          { tool: 'read_page', args: {} },
          { tool: 'shell', args: { command: 'echo unsafe' } },
        ],
      },
    }))).toMatchObject({ ok: false, error: 'invalid_batch_tool' });
    expect(parseAgentAction(JSON.stringify({
      tool: 'batch',
      args: {
        calls: [
          { tool: 'read_page', args: {} },
          { tool: 'batch', args: { calls: [
            { tool: 'read_page', args: {} }, { tool: 'get_tree', args: {} },
          ] } },
        ],
      },
    }))).toMatchObject({ ok: false, error: 'invalid_batch_tool' });
    expect(parseAgentAction(JSON.stringify({
      tool: 'batch',
      args: { calls: [{ tool: 'read_page', args: {} }, { tool: 'act', args: { action: 'not-real' } }] },
    }))).toMatchObject({ ok: false, error: 'invalid_action' });
    expect(parseAgentAction(JSON.stringify({
      tool: 'batch',
      args: { calls: [{ tool: 'read_page', args: {} }, { tool: 'evaluate', args: { js: 'document.title' } }] },
    }))).toMatchObject({ ok: false, error: 'invalid_batch_tool' });
  });

  it('A-2b 从真实豆包 DOM 形状读取全部助手消息（ID 在 message_content 上）', async () => {
    const dom = new JSDOM(
      '<div data-testid="receive_message" data-message-role="assistant">' +
        '<div data-testid="message_content" data-message-id="m1">' +
          '<div data-testid="message_text_content">{"tool":"read_page","args":{}}</div>' +
        '</div>' +
      '</div>' +
      '<div data-testid="receive_message" data-message-role="assistant">' +
        '<div data-testid="message_content" data-message-id="m2">' +
          '<div data-testid="message_text_content">正在想…</div>' +
          '<div data-streaming="true"></div>' +
        '</div>' +
      '</div>',
      { url: 'https://www.doubao.com/chat/conv-a', runScripts: 'dangerously' }
    );
    const wc = {
      getURL: () => dom.window.location.href,
      isDestroyed: () => false,
      executeJavaScript: (js) => dom.window.eval(js),
    };
    const pageManager = { tabs: new Map([[2, { webContents: wc }]]) };
    const list = await readAgentReplies(pageManager, 2, ai.getAiProvider('doubao'));
    expect(list).toEqual([
      { id: 'm1', text: '{"tool":"read_page","args":{}}', streaming: false },
      { id: 'm2', text: '正在想…', streaming: true },
    ]);
  });

  it('A-2c DeepSeek 消息无原生 id：按 DOM 节点稳定打标，生成中标记 streaming，只读助手正文', async () => {
    const dom = new JSDOM(
      '<div class="ds-message">用户问题</div>' +
      '<div class="ds-message"><div class="ds-markdown ds-assistant-message-main-content">{"tool":"read_page","args":{}}</div></div>' +
      '<div class="ds-message"><div class="ds-markdown ds-assistant-message-main-content">正在回答</div></div>' +
      '<div class="ds-button ds-button--primary"><svg><path d="M2 4.88C2 3 3 2 4 2H12"></path></svg></div>',
      { url: 'https://chat.deepseek.com/a/chat/s/abc', runScripts: 'dangerously' }
    );
    const wc = {
      getURL: () => dom.window.location.href,
      isDestroyed: () => false,
      executeJavaScript: (js) => dom.window.eval(js),
    };
    const pageManager = { tabs: new Map([[2, { webContents: wc }]]) };
    const provider = ai.getAiProvider('deepseek');

    const ids = await readAgentMessageIds(pageManager, 2, provider);
    expect(ids).toEqual([
      'bface-ds:/a/chat/s/abc:1',
      'bface-ds:/a/chat/s/abc:2',
      'bface-ds:/a/chat/s/abc:3',
    ]);
    const list = await readAgentReplies(pageManager, 2, provider);
    expect(list.map((x) => [x.id, x.text, x.streaming])).toEqual([
      ['bface-ds:/a/chat/s/abc:2', '{"tool":"read_page","args":{}}', true],
      ['bface-ds:/a/chat/s/abc:3', '正在回答', true],
    ]);
    expect(await readAgentUserTexts(pageManager, 2, provider)).toEqual(['用户问题']);

    dom.window.document.querySelector('.ds-button--primary').remove();
    const finished = await readAgentReplies(pageManager, 2, provider);
    expect(finished.map((x) => [x.id, x.streaming])).toEqual([
      ['bface-ds:/a/chat/s/abc:2', false],
      ['bface-ds:/a/chat/s/abc:3', false],
    ]);
    expect(await readAgentMessageIds(pageManager, 2, provider)).toEqual(ids);

    // Even if the SPA reuses the same DOM nodes, a conversation path change
    // must not reuse the old ids (that would make a switch look like the same
    // conversation).
    dom.window.history.pushState({}, '', '/a/chat/s/def');
    expect(await readAgentMessageIds(pageManager, 2, provider)).toEqual([
      'bface-ds:/a/chat/s/def:1',
      'bface-ds:/a/chat/s/def:2',
      'bface-ds:/a/chat/s/def:3',
    ]);
    const listAfterSwitch = await readAgentReplies(pageManager, 2, provider);
    expect(listAfterSwitch.map((x) => x.id)).toEqual([
      'bface-ds:/a/chat/s/def:2',
      'bface-ds:/a/chat/s/def:3',
    ]);
  });

  it('A-2d 千问：稳定打标、只读块级正文并剔除行号/推荐按钮，完整标记才结束流式', async () => {
    const dom = new JSDOM(
      '<div class="chat-round" data-chat="c1">' +
        '<div class="chat-question-wrap"><div class="question-text-card">你好</div></div>' +
        '<div class="chat-answers-card-wrap" data-chat-answers-wrap="c1">' +
          '<div class="qk-markdown qk-markdown-complete"><div class="qk-md-paragraph">' +
            '<span class="qk-md-text complete">你好，</span>' +
            '<strong class="qk-md-strong"><span class="qk-md-text complete">我是千问。</span></strong>' +
            '<br><button class="suggestion">好的，帮我改写</button>' +
          '</div></div>' +
        '</div>' +
      '</div>' +
      '<div class="chat-round" data-chat="c2">' +
        '<div class="chat-question-wrap"><div class="question-text-card">调用工具</div></div>' +
        '<div class="chat-answers-card-wrap" data-chat-answers-wrap="c2">' +
          '<div class="qk-markdown"><pre><code>' +
            '<span class="linenumber">1</span>{\n' +
            '<span class="linenumber">2</span>  "tool": "read_page",\n' +
            '<span class="linenumber">3</span>  "args": {}\n' +
            '<span class="linenumber">4</span>}' +
          '</code></pre></div>' +
        '</div>' +
      '</div>',
      { url: 'https://www.qianwen.com/chat/a92e39d0', runScripts: 'dangerously' }
    );
    const wc = {
      getURL: () => dom.window.location.href,
      isDestroyed: () => false,
      executeJavaScript: (js) => dom.window.eval(js),
    };
    const pageManager = { tabs: new Map([[2, { webContents: wc }]]) };
    const provider = ai.getAiProvider('qwen');

    const ids = await readAgentMessageIds(pageManager, 2, provider);
    expect(ids).toEqual([
      'bface-ds:/chat/a92e39d0:1',
      'bface-ds:/chat/a92e39d0:2',
    ]);
    const list = await readAgentReplies(pageManager, 2, provider);
    expect(list).toEqual([
      {
        id: 'bface-ds:/chat/a92e39d0:1',
        text: '你好，我是千问。',
        streaming: true,
      },
      {
        id: 'bface-ds:/chat/a92e39d0:2',
        text: '{\n  "tool": "read_page",\n  "args": {}\n}',
        streaming: true,
      },
    ]);
    expect(await readAgentUserTexts(pageManager, 2, provider)).toEqual(['你好', '调用工具']);

    dom.window.document.querySelectorAll('.qk-markdown')
      .forEach((node) => node.classList.add('qk-markdown-complete'));
    const finished = await readAgentReplies(pageManager, 2, provider);
    expect(finished.map((x) => [x.id, x.streaming])).toEqual([
      ['bface-ds:/chat/a92e39d0:1', false],
      ['bface-ds:/chat/a92e39d0:2', false],
    ]);
    expect(await readAgentMessageIds(pageManager, 2, provider)).toEqual(ids);

    dom.window.history.pushState({}, '', '/chat/def');
    expect(await readAgentMessageIds(pageManager, 2, provider)).toEqual([
      'bface-ds:/chat/def:1',
      'bface-ds:/chat/def:2',
    ]);
    expect((await readAgentReplies(pageManager, 2, provider)).map((x) => x.id)).toEqual([
      'bface-ds:/chat/def:1',
      'bface-ds:/chat/def:2',
    ]);
  });

  it('A-2e ChatGPT：读取顶层 li 的 id（pending→uuid），由 data-message-streaming 判定流式', async () => {
    const dom = new JSDOM(
      '<ol aria-label="对话" data-conversation-transcript>' +
        '<li data-message-role="user" id="u1"><div>第一问</div></li>' +
        '<li data-message-role="assistant" id="a1" data-message-complete data-assistant-content-started>' +
          '<div data-assistant-markdown><p><span>第一答</span></p></div>' +
        '</li>' +
        '<li data-message-role="user" id="u2"><div>第二问</div></li>' +
        '<li data-message-role="assistant" id="pending-uuid" data-message-streaming>' +
          '<div data-assistant-markdown></div>' +
        '</li>' +
      '</ol>',
      { url: 'https://chatgpt.com/uc/6b29456b-7b88-83ea-8fd0-4537ecf559da', runScripts: 'dangerously' }
    );
    const doc = dom.window.document;
    const wc = {
      getURL: () => dom.window.location.href,
      isDestroyed: () => false,
      executeJavaScript: (js) => dom.window.eval(js),
    };
    const pageManager = { tabs: new Map([[2, { webContents: wc }]]) };
    const provider = ai.getAiProvider('chatgpt');

    expect(await readAgentMessageIds(pageManager, 2, provider)).toEqual(['u1', 'a1', 'u2', 'pending-uuid']);
    expect(await readAgentReplies(pageManager, 2, provider)).toEqual([
      { id: 'a1', text: '第一答', streaming: true },
      { id: 'pending-uuid', text: '', streaming: true },
    ]);
    expect(await readAgentUserTexts(pageManager, 2, provider)).toEqual(['第一问', '第二问']);

    const last = doc.querySelectorAll('[data-message-role="assistant"]')[1];
    last.id = 'a2';
    last.removeAttribute('data-message-streaming');
    last.querySelector('[data-assistant-markdown]').innerHTML = '<p><span>第二答</span></p>';
    expect(await readAgentReplies(pageManager, 2, provider)).toEqual([
      { id: 'a1', text: '第一答', streaming: false },
      { id: 'a2', text: '第二答', streaming: false },
    ]);
    expect(await readAgentMessageIds(pageManager, 2, provider)).toEqual(['u1', 'a1', 'u2', 'a2']);
  });

  it('A-2f ChatGPT 登录态：data-turn-response / data-dil-response / data-dil-message-id 读取回复与用户文本', async () => {
    const dom = new JSDOM(
      '<main>' +
        '<div data-accepted-prompt-id="u1">第一问</div>' +
        '<div data-turn-response="answer"><div data-dil-response>第一答</div><div data-dil-message-id="m1"></div></div>' +
        '<div data-accepted-prompt-id="u2">第二问</div>' +
        '<div data-turn-response="answer"><div data-dil-response></div><div data-dil-message-id="m2"></div></div>' +
        '<button aria-label="停止">停止</button>' +
      '</main>',
      { url: 'https://chatgpt.com/c/6b29c1f0-801c-83ea-8560-6ea4a091e28b', runScripts: 'dangerously' }
    );
    const doc = dom.window.document;
    const wc = {
      getURL: () => dom.window.location.href,
      isDestroyed: () => false,
      executeJavaScript: (js) => dom.window.eval(js),
    };
    const pageManager = { tabs: new Map([[2, { webContents: wc }]]) };
    const provider = ai.getAiProvider('chatgpt');
    expect(await readAgentMessageIds(pageManager, 2, provider)).toEqual(['m1', 'm2']);
    expect(await readAgentReplies(pageManager, 2, provider)).toEqual([
      { id: 'm1', text: '第一答', streaming: true },
      { id: 'm2', text: '', streaming: true },
    ]);
    expect(await readAgentUserTexts(pageManager, 2, provider)).toEqual(['第一问', '第二问']);

    doc.querySelector('button[aria-label="停止"]').remove();
    doc.querySelectorAll('[data-dil-response]')[1].textContent = '第二答';
    expect(await readAgentReplies(pageManager, 2, provider)).toEqual([
      { id: 'm1', text: '第一答', streaming: false },
      { id: 'm2', text: '第二答', streaming: false },
    ]);
  });

  it('A-2j 元宝：data-conv-id 作为消息 id，.hyc-content-md 为 AI 正文，data-conv-outputting 判定流式', async () => {
    const dom = new JSDOM(
      '<div class="agent-chat__list">' +
        '<div class="agent-chat__list__item agent-chat__list__item--human" data-conv-id="0TDrBD9SXD6_1" data-conv-status="running" data-conv-outputting="true">' +
          '<div class="hyc-content-text"><p>第一问</p></div>' +
        '</div>' +
        '<div class="agent-chat__list__item agent-chat__list__item--ai" data-conv-id="0TDrBD9SXD6_2" data-conv-status="running" data-conv-outputting="true">' +
          '<div class="hyc-content-md"><p>第一答</p></div>' +
        '</div>' +
        '<div class="agent-chat__list__item agent-chat__list__item--human" data-conv-id="0TDrBD9SXD6_3" data-conv-status="finished" data-conv-outputting="false">' +
          '<div class="hyc-content-text"><p>第二问</p></div>' +
        '</div>' +
        '<div class="agent-chat__list__item agent-chat__list__item--ai" data-conv-id="0TDrBD9SXD6_4" data-conv-status="running" data-conv-outputting="true">' +
          '<div class="hyc-content-md"><p>第二答</p></div>' +
        '</div>' +
      '</div>',
      { url: 'https://yuanbao.tencent.com/chat/naQivTmsDa/0TDrBD9SXD6', runScripts: 'dangerously' }
    );
    const doc = dom.window.document;
    const wc = {
      getURL: () => dom.window.location.href,
      isDestroyed: () => false,
      executeJavaScript: (js) => dom.window.eval(js),
    };
    const pageManager = { tabs: new Map([[2, { webContents: wc }]]) };
    const provider = ai.getAiProvider('yuanbao');

    expect(await readAgentMessageIds(pageManager, 2, provider))
      .toEqual(['0TDrBD9SXD6_1', '0TDrBD9SXD6_2', '0TDrBD9SXD6_3', '0TDrBD9SXD6_4']);
    expect(await readAgentReplies(pageManager, 2, provider)).toEqual([
      { id: '0TDrBD9SXD6_2', text: '第一答', streaming: true },
      { id: '0TDrBD9SXD6_4', text: '第二答', streaming: true },
    ]);
    expect(await readAgentUserTexts(pageManager, 2, provider)).toEqual(['第一问', '第二问']);

    for (const row of doc.querySelectorAll('.agent-chat__list__item--ai')) {
      row.setAttribute('data-conv-status', 'finished');
      row.setAttribute('data-conv-outputting', 'false');
      row.querySelector('.hyc-content-md').classList.add('hyc-content-md-done');
    }
    expect(await readAgentReplies(pageManager, 2, provider)).toEqual([
      { id: '0TDrBD9SXD6_2', text: '第一答', streaming: false },
      { id: '0TDrBD9SXD6_4', text: '第二答', streaming: false },
    ]);
  });
});

describe('网页操作工具（复用 PageManager）', () => {
  const fixtureTree = {
    id: 'root', role: 'generic', label: '', states: ['visible'], actions: [],
    children: [
      {
        id: 'e:text-1', role: 'textbox', label: '', states: ['visible'],
        actions: ['type', 'setContent'], attributes: {},
        children: [{
          id: 'e:p-1', role: 'generic', label: '', states: ['visible'], actions: [],
          attributes: { 'data-placeholder': '搜索内容' }, children: [],
        }],
      },
      {
        id: 'e:button-2', role: 'button', label: '搜索',
        states: ['visible', 'disabled'], actions: ['click', 'focus', 'click'], children: [],
      },
      { id: 'e:hidden-3', role: 'button', label: '隐藏', states: ['invisible'], actions: ['click'], children: [] },
      { id: 'e:sr-4', role: 'button', label: '读屏', states: ['visible', 'screen_reader_only'], actions: ['click'], children: [] },
      {
        id: 'e:link-5', role: 'link', label: '下一\n页', states: ['visible'],
        actions: ['click'], value: 'https://next.example/', children: [],
      },
    ],
  };

  it('A-20 compactTreeNodes 只留可见可操作节点，压缩字段、支持 query/limit', () => {
    const all = compactTreeNodes(fixtureTree);
    expect(all.total).toBe(3);
    expect(all.truncated).toBe(false);
    expect(all.nodes).toEqual([
      { id: 'e:text-1', role: 'textbox', label: '搜索内容', actions: ['type', 'setContent'] },
      { id: 'e:button-2', role: 'button', label: '搜索', actions: ['click', 'focus'], states: ['disabled'] },
      { id: 'e:link-5', role: 'link', label: '下一 页', actions: ['click'], value: 'https://next.example/' },
    ]);
    expect(compactTreeNodes(fixtureTree, { query: '搜索' }).nodes.map((n) => n.id))
      .toEqual(['e:text-1', 'e:button-2']);
    expect(compactTreeNodes(fixtureTree, { limit: 1 })).toMatchObject({
      total: 3, truncated: true, nodes: [{ id: 'e:text-1' }],
    });
  });

  it('A-21 网页工具直接调用既有 PageManager 能力：getTree/executeAction/fill/evaluate', async () => {
    const calls = { getTree: [], executeAction: [], fill: [], evaluate: [] };
    const pageManager = {
      getTree: async (...args) => {
        calls.getTree.push(args);
        return { tree: fixtureTree, context: { title: '测试页', url: 'https://example.com/' } };
      },
      executeAction: async (...args) => {
        calls.executeAction.push(args);
        return { success: true, clicked_via: 'cdp-click' };
      },
      fill: async (...args) => { calls.fill.push(args); return { success: true, matched: true }; },
      evaluate: async (...args) => { calls.evaluate.push(args); return 'Example'; },
    };

    const tree = await executeAgentTool(pageManager, 7, { name: 'get_tree', args: { query: '搜索' } });
    expect(tree).toMatchObject({ ok: true, title: '测试页', url: 'https://example.com/', total: 2 });
    expect(calls.getTree).toEqual([[false, 7, { subset: 'interactive' }]]);

    await executeAgentTool(pageManager, 7, {
      name: 'act', args: { action: 'click', target: 'e:button-2', keep_tab: true },
    });
    expect(calls.executeAction).toEqual([['click', 'e:button-2', { keep_tab: true }, 7]]);
    expect((await runAgentAct(pageManager, 7, { action: 'rm -rf', target: 'x' })).error).toBe('invalid_action');
    expect(calls.executeAction).toHaveLength(1);

    await executeAgentTool(pageManager, 7, { name: 'fill', args: { field: '邮箱', value: 'a@example.com' } });
    expect(calls.fill).toEqual([['邮箱', 'a@example.com', 7]]);

    const ev = await executeAgentTool(pageManager, 7, { name: 'evaluate', args: { js: 'document.title' } });
    expect(ev).toEqual({ ok: true, value: 'Example' });
    expect(calls.evaluate).toEqual([['document.title', 7, {}]]);
    expect((await runAgentEvaluate(pageManager, 7, { js: 'x'.repeat(5001) })).error).toBe('js_too_long');
    expect((await runAgentFill(pageManager, 7, { field: '' })).error).toBe('missing_field');
  });

});

describe('常驻会话状态机', () => {
  it('A-2c ChatGPT 原文读取辅助：解析 c/uc 会话 URL，并从 conversation mapping 取回助手原文', () => {
    expect(chatGptConversationIdFromUrl('https://chatgpt.com/c/abc-123')).toBe('abc-123');
    expect(chatGptConversationIdFromUrl('https://chatgpt.com/uc/abc-123')).toBe('abc-123');
    expect(chatGptConversationIdFromUrl('https://chatgpt.com/')).toBe('');
    const data = {
      mapping: {
        m1: { message: { content: { parts: ['第一段', { text: '第二段' }, ''] } } },
        m2: { message: { content: { text: 'fallback' } } },
      },
    };
    expect(chatGptRawMessageText(data, 'm1')).toBe('第一段\n第二段');
    expect(chatGptRawMessageText(data, 'm2')).toBe('fallback');
    expect(chatGptRawMessageText(data, 'missing')).toBe('');
    return readAgentRawReply({}, 1, { id: 'doubao' }, 'm1').then((v) => expect(v).toBeNull());
  });

  it('A-3 注入后跨 final 继续；旧消息不执行；后续工具调用仍由同一监听处理', async () => {
    const h = makeHarness();
    h.reply(h.chat, '{"tool":"open_url","args":{"url":"https://old.test/"}}', { id: 'old' });
    h.autoReply(h.chat, '{"tool":"read_page","args":{}}');
    h.autoReply(h.chat, '{"tool":"final","args":{"text":"本轮完成"}}');

    h.beginListening(h.chat);
    await until(() => h.toolCalls.length === 1, 'first tool');
    await until(() => h.state().status.includes('final'), 'final status');

    expect(h.toolCalls.map((x) => x.action.name)).toEqual(['read_page']);
    expect(h.toolCalls[0].targetTab).toBe(h.target);
    expect(h.sent[0].text).toContain('持续会话');
    expect(h.sent[1].text).toContain('[1] read_page · 目标页 · https://target.test/');
    expect(h.state().listening).toBe(true);

    h.reply(h.chat, '{"tool":"read_page","args":{}}', { id: 'after-final' });
    await until(() => h.toolCalls.length === 2, 'post-final tool');
    expect(h.sent).toHaveLength(3);
    expect(h.sent[2].text).toContain('[3] read_page · 目标页 · https://target.test/');
    expect(h.state().listening).toBe(true);
    h.runtime.dispose();
  });

  it('A-4 没有 8 步/总时长上限；10 次工具调用后仍能继续，最后 final 也不停', async () => {
    const h = makeHarness();
    for (let i = 0; i < 10; i++) h.autoReply(h.chat, '{"tool":"read_page","args":{}}');
    h.autoReply(h.chat, '{"tool":"final","args":{"text":"done"}}');

    h.beginListening(h.chat);
    await until(() => h.toolCalls.length === 10, 'ten tool calls');
    await until(() => h.state().status.includes('final'), 'post-ten final');

    expect(h.toolCalls).toHaveLength(10);
    expect(h.sent).toHaveLength(11);
    expect(h.state().listening).toBe(true);
    h.runtime.dispose();
  });

  it('A-5 发完提示词后没有回复也不超时退出；稍后到达的新回复仍处理', async () => {
    const h = makeHarness();
    h.beginListening(h.chat);
    await until(() => h.sent.length === 1, 'injection sent');
    await wait(25);
    expect(h.state().listening).toBe(true);
    expect(h.state().busy).toBe(false);

    h.reply(h.chat, '{"tool":"read_page","args":{}}', { id: 'late' });
    await until(() => h.toolCalls.length === 1, 'late tool');
    expect(h.state().listening).toBe(true);
    h.runtime.dispose();
  });

  it('A-6 普通聊天不触发工具也不发纠错；只有新工具调用才被消费一次', async () => {
    const h = makeHarness();
    h.autoReply(h.chat, '你好，我已经在听。');
    h.beginListening(h.chat);
    await until(() => h.sent.length === 1, 'injection sent');
    h.reply(h.chat, '你好，我已经在听。', { id: 'chat-1' });
    h.reply(h.chat, '今天聊点别的也行。', { id: 'chat-2' });
    await wait(20);
    expect(h.toolCalls).toHaveLength(0);
    expect(h.sent).toHaveLength(1);
    expect(h.state().listening).toBe(true);

    h.reply(h.chat, '{"tool":"read_page","args":{}}', { id: 'tool-1' });
    h.reply(h.chat, '{"tool":"read_page","args":{}}', { id: 'tool-1' });
    await until(() => h.toolCalls.length === 1, 'one tool');
    await wait(15);
    expect(h.toolCalls).toHaveLength(1);
    h.runtime.dispose();
  });

  it('A-7 停止监听后注入会要求先开始监听；再次开始并注入相同提示词会重新发送', async () => {
    const h = makeHarness();
    h.autoReply(h.chat, '{"tool":"final","args":{"text":"第一轮"}}');
    h.beginListening(h.chat);
    await until(() => h.state().status.includes('final'), 'first final');
    expect(h.sent).toHaveLength(1);

    h.runtime.stopListening(h.chat);
    expect(h.state().listening).toBe(false);
    h.reply(h.chat, '{"tool":"read_page","args":{}}', { id: 'while-off' });
    await wait(20);
    expect(h.toolCalls).toHaveLength(0);
    const before = h.sent.length;

    h.autoReply(h.chat, '{"tool":"read_page","args":{}}');
    const injectRes = h.runtime.injectPrompt(h.chat);
    expect(injectRes).toEqual({ ok: false, error: 'not_listening' });
    await wait(10);
    expect(h.state().listening).toBe(false);
    expect(h.state().status).toContain('开始监听');
    expect(h.sent.length).toBe(before);
    h.beginListening(h.chat);
    await until(() => h.toolCalls.length === 1, 'tool after re-inject');
    expect(h.state().listening).toBe(true);
    expect(h.sent.length).toBe(before + 2);
    expect(h.sent[before].text).toBe(h.sent[0].text);
    h.runtime.dispose();
  });

  it('A-8 一次登录/发送失败只记错误、不丢会话；登录后再次注入可继续', async () => {
    const h = makeHarness();
    h.failNextSends(1, 'login_required');
    h.beginListening(h.chat);
    await until(() => h.state().error === 'login_required', 'login error');
    expect(h.state().listening).toBe(true);
    expect(h.notes.join(' ')).toContain('需要先登录');

    h.autoReply(h.chat, '{"tool":"read_page","args":{}}');
    h.runtime.injectPrompt(h.chat);
    await until(() => h.toolCalls.length === 1, 'recovered tool');
    expect(h.state().listening).toBe(true);
    h.runtime.dispose();
  });

  it('A-8b ChatGPT 页面可进入监听；登录失败提示使用当前平台而不是写死豆包', async () => {
    const h = makeHarness();
    const gpt = h.addTab('https://chatgpt.com/uc/6b29456b-7b88-83ea-8fd0-4537ecf559da', 'ChatGPT');
    h.failNextSends(1, 'login_required');
    h.beginListening(gpt);
    await until(() => h.state(gpt).error === 'login_required', 'chatgpt login error');
    expect(h.state(gpt).listening).toBe(true);
    expect(h.notes.join(' ')).toContain('ChatGPT');
    expect(h.notes.join(' ')).not.toContain('豆包');
    h.runtime.dispose();
  });

  it('A-9 每个 tab 的监听独立；停掉一个不会取消另一个', async () => {
    const h = makeHarness();
    const otherChat = h.addTab('https://www.doubao.com/chat/conv-b', '豆包 B');
    h.autoReply(h.chat, '{"tool":"read_page","args":{}}');
    h.autoReply(otherChat, '{"tool":"read_page","args":{}}');

    h.beginListening(h.chat);
    h.beginListening(otherChat);
    await until(() => h.toolCalls.length === 2, 'both tabs picked up');
    h.runtime.stopListening(h.chat);
    h.reply(h.chat, '{"tool":"read_page","args":{}}', { id: 'stopped-tab' });
    h.reply(otherChat, '{"tool":"read_page","args":{}}', { id: 'live-tab' });
    await until(() => h.toolCalls.length === 3, 'other tab still live');
    await wait(20);
    expect(h.toolCalls).toHaveLength(3);
    expect(h.state().listening).toBe(false);
    expect(h.state(otherChat).listening).toBe(true);
    h.runtime.dispose();
  });

  it('A-12 /chat（无尾斜杠）可开始监听，local_… 规范化不算切换；旧消息锚点消失才重置', async () => {
    const h = makeHarness();
    h.wc(h.chat)._setURL('https://www.doubao.com/chat');
    h.beginListening(h.chat);
    await until(() => h.sent.length === 1, 'prompt sent');

    h.wc(h.chat)._setURL('https://www.doubao.com/chat/local_temp_1');
    await wait(30);
    h.wc(h.chat)._setURL('https://www.doubao.com/chat/38461237409690114');
    await wait(30);
    expect(h.state().injected).toBe(true);
    expect(h.state().listening).toBe(true);
    expect(h.state().status).not.toContain('切换');

    // 另一个对话里没有任何已知消息 id：这才是真正的切换。监听不丢，
    // 但旧对话的提示词上下文不能冒充新对话，要求再次注入。
    h.setMessageIds(h.chat, ['other-conversation-message']);
    h.wc(h.chat)._setURL('https://www.doubao.com/chat/another-conversation');
    await until(() => h.state().status.includes('切换'), 'real conversation switch');
    expect(h.state().injected).toBe(false);
    expect(h.state().listening).toBe(true);
    h.runtime.dispose();
  });

  it('A-13 导航加载期间不拿旧 DOM 判切换；切到旧记录后旧工具调用只入基线，不执行', async () => {
    const h = makeHarness();
    h.beginListening(h.chat);
    await until(() => h.sent.length === 1, 'prompt sent');

    // A full navigation to an old record whose last message was an unanswered
    // open_url. While Chrome is loading, old DOM ids still exist.
    const wc = h.wc(h.chat);
    wc._setLoading(true);
    wc._setURL('https://www.doubao.com/chat/38461267546740482');
    h.setMessageIds(h.chat, ['record-user-message']);
    h.reply(h.chat, '{"tool":"open_url","args":{"url":"https://www.eastmoney.com/"}}', { id: 'record-old-open-url' });
    await wait(20);
    expect(h.toolCalls).toHaveLength(0);

    wc._setLoading(false);
    await until(() => h.state().status.includes('切换'), 'switch after load');
    await wait(20);
    expect(h.state().injected).toBe(false);
    expect(h.state().listening).toBe(true);
    expect(h.toolCalls).toHaveLength(0); // historical open_url was baselined, not run

    h.reply(h.chat, '{"tool":"read_page","args":{}}', { id: 'new-after-switch' });
    await until(() => h.toolCalls.length === 1, 'new post-switch reply');
    expect(h.toolCalls[0].action.name).toBe('read_page');
    h.runtime.dispose();
  });

  it('A-14 只选聊天 tab 同组的目标页；普通组不碰无痕组，同组没有目标也不回退', async () => {
    const h = makeHarness();
    const privateTarget = h.addTab('https://private.test/', '私密页', 'private:1');
    const privateChat = h.addTab('https://www.doubao.com/chat/private-a', '豆包私密', 'private:1');

    h.beginListening(h.chat);
    await until(() => h.sent.length === 1, 'normal prompt');
    expect(h.state().target.id).toBe(h.target);
    h.runtime.stopListening(h.chat);

    h.beginListening(privateChat);
    await until(() => h.sent.some((x) => x.tabId === privateChat), 'private prompt');
    expect(h.state(privateChat).target.id).toBe(privateTarget);
    expect(h.state(privateChat).targetCount).toBe(1);

    const h2 = makeHarness();
    h2.setGroup(h2.target, 'private:1'); // 只有别的组有可操作页
    h2.beginListening(h2.chat);
    await until(() => h2.sent.length === 1, 'human prompt');
    expect(h2.state().target).toBeNull();
    expect(h2.state().targetCount).toBe(0);
    h.runtime.dispose();
    h2.runtime.dispose();
  });

  it('A-15 open_url 只在同组后台开新标签并设当前工作页；原页/activeTab 不变，可切换回来', async () => {
    const h = makeHarness();
    h.autoReply(h.chat, '{"tool":"open_url","args":{"url":"https://search.test/"}}');
    h.beginListening(h.chat);
    await until(() => h.state().target && h.state().target.id !== h.target, 'new current tab');
    const opened = h.state().target.id;
    expect(h.groupOf(opened)).toBe('human');
    expect(h.pageManager.activeTab).toBe(h.chat); // 没把人眼前的页切走
    expect(h.wc(h.target).getURL()).toBe('https://target.test/'); // 原页没被覆盖
    expect(h.state().targetCount).toBe(2);
    expect(h.sent[1].text).toContain('[1] open_url ·');
    const openedResult = toolResultFromMessage(h.sent[1].text);
    expect(openedResult).toMatchObject({
      ok: true, tab_id: opened, previous_tab: h.target, url: 'https://search.test/',
    });

    h.reply(h.chat, '{"tool":"read_page","args":{}}', { id: 'read-opened' });
    await until(() => h.toolCalls.length === 1, 'read opened tab');
    expect(h.toolCalls[0].targetTab).toBe(opened);

    h.reply(h.chat, JSON.stringify({ tool: 'switch_tab', args: { tab_id: h.target } }), { id: 'switch-back' });
    await until(() => h.state().target.id === h.target, 'switch back');
    expect(h.pageManager.activeTab).toBe(h.chat);
    h.runtime.dispose();
  });

  it('A-16 list_tabs 列出同组普通页与其他 AI 聊天页并标 current；自己的聊天页和跨组不出现，坏 id 明确报错', async () => {
    const h = makeHarness();
    const other = h.addTab('https://other.test/', '另一页');
    h.addTab('https://private.test/', '别的组', 'private:1');
    const gpt = h.addTab('https://chatgpt.com/uc/6b29456b-7b88-83ea-8fd0-4537ecf559da', 'ChatGPT');
    h.beginListening(h.chat);
    await until(() => h.sent.length === 1, 'prompt sent');

    h.reply(h.chat, '{"tool":"list_tabs","args":{}}', { id: 'list-1' });
    await until(() => h.sent.length === 2, 'list result');
    const listed = toolResultFromMessage(h.sent[1].text);
    expect(listed.ok).toBe(true);
    expect(listed.current_tab_id).toBe(h.target);
    expect(listed.tabs.map((t) => t.id)).toEqual([h.target, other, gpt]);
    expect(listed.tabs.find((t) => t.id === h.target).current).toBe(true);
    expect(listed.tabs.find((t) => t.id === other).current).toBe(false);
    expect(listed.tabs.map((t) => t.id)).not.toContain(h.chat);

    // 同一组的另一个 AI 聊天页选中后，才是真正的跨 AI 协作。
    h.reply(h.chat, JSON.stringify({ tool: 'switch_tab', args: { tab_id: gpt } }), { id: 'switch-gpt' });
    await until(() => h.sent.length === 3, 'switch other AI chat result');
    expect(toolResultFromMessage(h.sent[2].text)).toMatchObject({ ok: true, tab_id: gpt });
    expect(h.state().target.id).toBe(gpt);

    h.reply(h.chat, '{"tool":"switch_tab","args":{"tab_id":99999}}', { id: 'bad-switch' });
    await until(() => h.sent.length === 4, 'bad switch result');
    expect(toolResultFromMessage(h.sent[3].text)).toMatchObject({ ok: false, error: 'tab_not_found' });
    expect(h.state().target.id).toBe(gpt);
    h.runtime.dispose();
  });

  it('A-17 close_tab 只关本会话 open_url 开的页；非 agent 页和用户眼前页都拒绝', async () => {
    const h = makeHarness();
    h.beginListening(h.chat);
    await until(() => h.sent.length === 1, 'prompt sent');

    h.reply(h.chat, JSON.stringify({ tool: 'close_tab', args: { tab_id: h.target } }), { id: 'close-user' });
    await until(() => h.sent.length === 2, 'refuse user tab');
    expect(toolResultFromMessage(h.sent[1].text)).toMatchObject({ ok: false, error: 'tab_not_opened_by_agent' });
    expect(h.pageManager.tabs.has(h.target)).toBe(true);

    h.reply(h.chat, '{"tool":"open_url","args":{"url":"https://temp.test/"}}', { id: 'open-temp' });
    await until(() => h.state().target.id !== h.target, 'temp open');
    const temp = h.state().target.id;
    h.pageManager.activeTab = temp; // 用户自己点开了这个新标签：不许由 agent 关掉
    h.reply(h.chat, JSON.stringify({ tool: 'close_tab', args: { tab_id: temp } }), { id: 'close-visible' });
    await until(() => h.sent.length === 4, 'refuse visible tab');
    expect(toolResultFromMessage(h.sent[3].text)).toMatchObject({ ok: false, error: 'tab_is_active' });
    expect(h.pageManager.tabs.has(temp)).toBe(true);

    h.pageManager.activeTab = h.chat;
    h.reply(h.chat, JSON.stringify({ tool: 'close_tab', args: { tab_id: temp } }), { id: 'close-temp' });
    await until(() => !h.pageManager.tabs.has(temp), 'temp closed');
    expect(h.state().target.id).toBe(h.target);
    h.runtime.dispose();
  });

  it('A-18 说明+JSON 也能提取并执行工具调用，不会当作普通回复停住', async () => {
    const h = makeHarness();
    h.autoReply(h.chat, '我先帮你开第一个脑洞向的站点。\n{"tool":"open_url","args":{"url":"https://absurd.website/"}}');
    h.beginListening(h.chat);
    await until(() => h.state().target && h.state().target.url === 'https://absurd.website/', 'mixed-text open_url dispatched');
    expect(h.state().target.id).not.toBe(h.target);
    expect(h.sent.length).toBeGreaterThan(1);
    h.runtime.dispose();
  });

  it('A-19 无痕组没有可选目标页时，open_url 仍能在本组新开目标页', async () => {
    const h = makeHarness();
    h.setGroup(h.chat, 'private:1');
    h.setGroup(h.target, 'human'); // 同组里没有可操作页
    h.autoReply(h.chat, '{"tool":"open_url","args":{"url":"https://absurd.website/"}}');
    h.beginListening(h.chat);
    expect(h.state().target).toBeNull();
    await until(() => h.state().target && h.state().target.url === 'https://absurd.website/', 'private new tab');
    expect(h.state().target.id).not.toBe(h.target);
    expect(h.groupOf(h.state().target.id)).toBe('private:1');
    expect(h.pageManager.activeTab).toBe(h.chat); // 不抢当前可见标签
    h.runtime.dispose();
  });

  it('A-22 get_tree/act/fill/js 都路由到当前工作页，并把结果回填给同一监听器', async () => {
    const h = makeHarness();
    h.autoReply(h.chat, '{"tool":"get_tree","args":{"query":"搜索"}}');
    h.autoReply(h.chat, '{"tool":"act","args":{"action":"click","target":"e:button-2"}}');
    h.autoReply(h.chat, '{"tool":"fill","args":{"field":"邮箱","value":"a@example.com"}}');
    h.autoReply(h.chat, '{"tool":"js","args":{"js":"document.title"}}');
    h.autoReply(h.chat, '{"tool":"final","args":{"text":"网页操作完成"}}');
    h.beginListening(h.chat);
    await until(() => h.toolCalls.length === 4, 'all page tools dispatched');
    await until(() => h.state().status.includes('final'), 'final after page tools');
    expect(h.toolCalls.map((x) => x.action.name)).toEqual(['get_tree', 'act', 'fill', 'evaluate']);
    expect(h.toolCalls.every((x) => x.targetTab === h.target)).toBe(true);
    expect(h.toolCalls[0].action.args).toEqual({ query: '搜索' });
    expect(h.toolCalls[1].action.args).toMatchObject({ action: 'click', target: 'e:button-2' });
    expect(h.toolCalls[2].action.args).toEqual({ field: '邮箱', value: 'a@example.com' });
    expect(h.toolCalls[3].action.args).toEqual({ js: 'document.title' });
    expect(h.sent.length).toBe(5); // 注入 + 4 次工具结果回填
    h.runtime.dispose();
  });


  it('A-22b batch 按顺序执行多个原生浏览器工具，并只回填一次结果', async () => {
    const h = makeHarness();
    h.autoReply(h.chat, JSON.stringify({
      tool: 'batch',
      args: {
        calls: [
          { tool: 'read_page', args: {} },
          { tool: 'get_tree', args: { query: '搜索' } },
          { tool: 'act', args: { action: 'click', target: 'e:button-2' } },
        ],
      },
    }));
    h.autoReply(h.chat, '{"tool":"final","args":{"text":"批量操作完成"}}');
    h.beginListening(h.chat);
    await until(() => h.toolCalls.length === 3, 'all batch calls executed');
    await until(() => h.state().status.includes('final'), 'final after batch result');
    expect(h.toolCalls.map((x) => x.action.name)).toEqual(['read_page', 'get_tree', 'act']);
    expect(h.state().toolCalls).toBe(3);
    expect(h.state().steps).toBe(4); // 三个 batch 步骤 + 后续 final 回复
    expect(h.sent).toHaveLength(2); // 初始提示词 + 一次聚合结果回填
    const batchText = h.sent[1].text;
    expect(batchText).toContain('[3] batch · 3/3 步完成');
    expect(batchText).toContain('[3.1] read_page · 目标页 · https://target.test/');
    expect(batchText).toContain('[3.2] get_tree · 目标页 · https://target.test/ · 0 节点');
    expect(batchText).toContain('[3.3] act · {"success":true,"clicked_via":"cdp-click"}');
    expect(batchText).not.toContain('```json');
    h.runtime.dispose();
  });

  it('A-22c batch 遇到失败立即停止，并回传已完成步骤', async () => {
    const h = makeHarness();
    h.setToolHook(async (action) => {
      if (action.name === 'get_tree') return { ok: false, error: 'mock_tree_failure' };
      return undefined;
    });
    h.autoReply(h.chat, JSON.stringify({
      tool: 'batch',
      args: {
        calls: [
          { tool: 'read_page', args: {} },
          { tool: 'get_tree', args: {} },
          { tool: 'act', args: { action: 'click', target: 'e:button-2' } },
        ],
      },
    }));
    h.beginListening(h.chat);
    await until(() => h.sent.length === 2, 'failed batch result sent');
    expect(h.toolCalls.map((x) => x.action.name)).toEqual(['read_page', 'get_tree']);
    expect(h.state().toolCalls).toBe(2);
    expect(h.state().steps).toBe(2); // 只统计真正执行过的步骤，未执行的 act 不计
    expect(h.sent[1].text).toContain('[2] batch · 2/3 步完成 · 第 2 步失败：batch_step_failed');
    expect(h.sent[1].text).toContain('[2.1] read_page · 目标页 · https://target.test/');
    expect(h.sent[1].text).toContain('[2.2] get_tree 失败：mock_tree_failure');
    h.runtime.dispose();
  });

  it('A-22d 停止监听会中断 batch，不执行后续步骤', async () => {
    const h = makeHarness();
    let release;
    h.setToolHook(async (action) => {
      if (action.name === 'read_page') {
        await new Promise((resolve) => { release = resolve; });
      }
      return undefined;
    });
    h.autoReply(h.chat, JSON.stringify({
      tool: 'batch',
      args: {
        calls: [
          { tool: 'read_page', args: {} },
          { tool: 'act', args: { action: 'click', target: 'e:button-2' } },
        ],
      },
    }));
    h.beginListening(h.chat);
    await until(() => h.toolCalls.length === 1 && typeof release === 'function', 'first batch step started');
    h.runtime.stopListening(h.chat);
    release();
    await wait(30);
    expect(h.toolCalls.map((x) => x.action.name)).toEqual(['read_page']);
    expect(h.sent).toHaveLength(1); // 已停止会话，不再回填或继续操作
    expect(h.state().steps).toBe(1);
    h.runtime.dispose();
  });

  it('A-22e 大批结果不会把后续步骤挤出 batch 聚合消息', async () => {
    const h = makeHarness();
    h.setToolHook(async (action) => {
      if (action.name === 'read_page') return { ok: true, text: '目标页正文'.repeat(1500) };
      return undefined;
    });
    h.autoReply(h.chat, JSON.stringify({
      tool: 'batch',
      args: {
        calls: [
          { tool: 'read_page', args: {} },
          { tool: 'read_page', args: {} },
          { tool: 'read_page', args: {} },
          { tool: 'read_page', args: {} },
          { tool: 'get_tree', args: {} },
        ],
      },
    }));
    h.beginListening(h.chat);
    await until(() => h.sent.length === 2, 'large batch result sent');
    const batchText = h.sent[1].text;
    expect(batchText).toContain('[5] batch · 5/5 步完成');
    for (let i = 1; i <= 5; i += 1) expect(batchText).toContain('[5.' + i + '] ');
    expect(batchText).toContain('本步只显示前 ');
    expect(batchText).toContain('[5.5] get_tree · 目标页 · https://target.test/ · 0 节点');
    expect(batchText.length).toBeLessThan(6500);
    expect(h.state().steps).toBe(5);
    h.runtime.dispose();
  });

  it('A-23 shell 默认允许；显式关闭后拒绝，重新开启后可执行', async () => {
    const h = makeHarness();
    expect(h.state().systemEnabled).toBe(true);
    h.autoReply(h.chat, '{"tool":"shell","args":{"command":"echo hi"}}');
    h.beginListening(h.chat);
    await until(() => h.sent.some((x) => x.text.includes('SHELL_OK')), 'default-enabled shell result sent back');
    expect(h.toolCalls).toHaveLength(1);
    expect(h.toolCalls[0].action.name).toBe('shell');
    expect(h.toolCalls[0].targetTab).toBeNull(); // host, not a page

    h.runtime.handleUi(h.chat, { action: 'system_off' });
    expect(h.state().systemEnabled).toBe(false);
    h.reply(h.chat, '{"tool":"shell","args":{"command":"echo again"}}');
    await until(() => h.sent.some((x) => x.text.includes('system_disabled')), 'disabled shell result');
    await wait(20);
    expect(h.toolCalls).toHaveLength(1);

    expect(h.runtime.handleUi(h.chat, { action: 'system_on' })).toEqual({ ok: true });
    expect(h.state().systemEnabled).toBe(true);
    h.reply(h.chat, '{"tool":"shell","args":{"command":"echo third"}}');
    await until(() => h.toolCalls.length === 2, 're-enabled shell dispatched');
    await until(() => h.sent.filter((x) => x.text.includes('SHELL_OK')).length === 2, 're-enabled shell result sent back');
    h.runtime.dispose();
  });

  it('A-24 invalid_json 自动让模型重试一次；修正后的工具调用照常执行', async () => {
    const h = makeHarness();
    h.runtime.handleUi(h.chat, { action: 'system_on' });
    const badJson = String.raw`{"tool":"shell","args":{"command":"find . \( -name x \)"}}`;
    const parsed = parseAgentAction(badJson);
    expect(parsed).toMatchObject({ ok: false, error: 'invalid_json' });
    expect(parsed.detail).toBeTruthy();

    h.autoReply(h.chat, badJson);
    h.autoReply(h.chat, '{"tool":"shell","args":{"command":"echo hi"}}');
    h.beginListening(h.chat);
    await until(() => h.toolCalls.length === 1, 'corrected shell dispatched');

    expect(h.sent).toHaveLength(3); // 注入 + 一次修正请求 + 工具结果回填
    expect(h.sent[1].text).toContain('上一条不是合法 JSON');
    expect(h.sent[1].text).toContain(parsed.detail);
    expect(h.sent[1].text).toContain(String.raw`shell 的 \( 要写成 \\(`);
    expect(h.toolCalls[0].action.name).toBe('shell');
    expect(h.state().steps).toBe(2);
    expect(h.state().toolCalls).toBe(1);
    expect(h.state().error).toBe('');
    h.runtime.dispose();
  });

  it('A-24b 说明文字里的截断工具 JSON 也触发一次纠正，不再被静默当成聊天', async () => {
    const h = makeHarness();
    h.runtime.handleUi(h.chat, { action: 'system_on' });
    expect(parseListenableReply(
      '我先确认 docs。\njson\n{"tool":"shell","args":{"command":"ls docs/index.html"}'
    )).toMatchObject({ kind: 'invalid', error: 'invalid_json' });
    h.autoReply(h.chat,
      '我先确认 docs。\njson\n{"tool":"shell","args":{"command":"ls docs/index.html"}');
    h.autoReply(h.chat, '{"tool":"shell","args":{"command":"echo hi"}}');
    h.beginListening(h.chat);
    await until(() => h.toolCalls.length === 1, 'corrected shell dispatched after prose JSON');
    expect(h.sent).toHaveLength(3);
    expect(h.sent[1].text).toContain('上一条不是合法 JSON');
    expect(h.toolCalls[0].action.name).toBe('shell');
    expect(h.state().error).toBe('');
    h.runtime.dispose();
  });

  it('A-24c ChatGPT DOM 转义损坏时优先回源原文，直接执行工具，不再重发纠错请求', async () => {
    const h = makeHarness();
    const gpt = h.addTab('https://chatgpt.com/c/conv-1', 'ChatGPT');
    const domText = '我确认一下。```json\n{"tool":"shell","args":{"command":"echo "hi""}}\n```';
    expect(parseListenableReply(domText)).toMatchObject({ kind: 'invalid', error: 'invalid_json' });
    const rawText = '我确认一下。\n```json\n{"tool":"shell","args":{"command":"echo hi"}}\n```';
    h.autoReply(gpt, domText, { rawText });
    h.beginListening(gpt);
    await until(() => h.toolCalls.length === 1, 'raw-recovered shell dispatched');
    expect(h.sent).toHaveLength(2); // 注入 + 工具结果；没有纠错请求
    expect(h.sent[1].text).toContain('SHELL_OK');
    expect(h.state(gpt).error).toBe('');
    expect(h.state(gpt).steps).toBe(1);
    h.runtime.dispose();
  });

  it('A-24d ChatGPT 原文仍不合法或取不到时，退回原有一次重试', async () => {
    const h = makeHarness();
    const gpt = h.addTab('https://chatgpt.com/c/conv-2', 'ChatGPT');
    const domText = '我确认一下。```json\n{"tool":"shell","args":{"command":"echo "hi""}}\n```';
    const rawBad = '我确认一下。\n```json\n{"tool":"shell","args":{"command":"echo "bad""}}\n```';
    h.autoReply(gpt, domText, { rawText: rawBad });
    h.autoReply(gpt, '{"tool":"shell","args":{"command":"echo hi"}}');
    h.beginListening(gpt);
    await until(() => h.toolCalls.length === 1, 'retry path after raw failure');
    expect(h.sent).toHaveLength(3); // 注入 + 纠错请求 + 工具结果
    expect(h.sent[1].text).toContain('上一条不是合法 JSON');
    expect(h.state(gpt).error).toBe('');
    h.runtime.dispose();
  });

  it('A-24e ChatGPT 上下文满自动新聊天后续接：不重置授权，新对话回复照常执行', async () => {
    const h = makeHarness();
    const gpt = h.addTab('https://chatgpt.com/c/old-conv', 'ChatGPT');
    h.runtime.handleUi(gpt, { action: 'system_on' });
    h.runtime.handleUi(gpt, { action: 'computer_on' });
    let firstSend = true;
    h.setSendHook(({ tabId }) => {
      if (tabId !== gpt || !firstSend) return undefined;
      firstSend = false;
      return { ok: true, sent: true, via: 'button', newChat: true };
    });
    h.beginListening(gpt);
    await until(() => h.sent.length === 1, 'inject sent');
    const session = h.runtime._sessions.get(gpt);
    await until(() => session.chatContinuationPending === true, 'continuation pending');
    // ChatGPT 新聊天过渡：先回根路径，再落到 /c/<new>，整个过程都是同一条任务。
    h.wc(gpt)._setURL('https://chatgpt.com/');
    await until(() => session.lastChatKey === '' && session.chatContinuationPending === true, 'root transition kept pending');
    h.wc(gpt)._setURL('https://chatgpt.com/c/new-conv');
    h.reply(gpt, '{"tool":"read_page","args":{}}', { id: 'new-chat-reply' });
    await until(() => h.toolCalls.length === 1, 'new chat reply dispatched');
    await until(() => session.chatContinuationPending === false && session.lastChatKey === 'c/new-conv', 'new chat adopted');
    expect(h.state(gpt).systemEnabled).toBe(true);
    expect(h.state(gpt).computerEnabled).toBe(true);
    expect(h.state(gpt).status).not.toContain('切换');
    h.runtime.dispose();
  });

  it('A-25 invalid_json 重试后仍不合法就停，不无限自动纠正', async () => {
    const h = makeHarness();
    const badJson = String.raw`{"tool":"shell","args":{"command":"find . \( -name x \)"}}`;
    h.autoReply(h.chat, badJson);
    h.autoReply(h.chat, badJson);
    h.beginListening(h.chat);
    await until(() => h.state().steps === 2 && h.state().error === 'invalid_json', 'second invalid handled');
    await wait(30);
    expect(h.sent).toHaveLength(2); // 只注入 + 一次修正请求；第二次不合法不再发
    expect(h.state().toolCalls).toBe(0);
    expect(h.state().error).toBe('invalid_json');
    h.runtime.dispose();
  });

  it('A-26 合法 JSON 但语义错误（unknown_tool）不触发自动纠正', async () => {
    const h = makeHarness();
    h.autoReply(h.chat, '{"tool":"does_not_exist","args":{}}');
    h.beginListening(h.chat);
    await until(() => h.state().error === 'unknown_tool', 'semantic invalid handled');
    await wait(30);
    expect(h.sent).toHaveLength(1);
    expect(h.state().toolCalls).toBe(0);
    h.runtime.dispose();
  });

  it('A-27 computer 默认允许；显式关闭后返回 computer_disabled，且不启动新电脑助手进程', async () => {
    const h = makeHarness();
    expect(h.state().computerEnabled).toBe(true);
    h.autoReply(h.chat, '{"tool":"computer","args":{"action":"list"}}');
    h.beginListening(h.chat);
    await until(() => h.computerCalls.filter((x) => !x.__close).length === 1, 'default-enabled computer');
    expect(h.state().computerEnabled).toBe(true);

    h.runtime.handleUi(h.chat, { action: 'computer_off' });
    expect(h.state().computerEnabled).toBe(false);
    const afterClose = h.computerCalls.length;
    h.reply(h.chat, '{"tool":"computer","args":{"action":"list"}}');
    await until(() => h.sent.some((x) => x.text.includes('computer_disabled')), 'disabled computer');
    expect(h.computerCalls).toHaveLength(afterClose);
    h.runtime.dispose();
  });

  it('A-28 computer_on 后 computer 调用直达同一会话；关闭开关会 close', async () => {
    const h = makeHarness();
    h.runtime.handleUi(h.chat, { action: 'computer_on' });
    expect(h.state().computerEnabled).toBe(true);
    h.autoReply(h.chat, '{"tool":"computer","args":{"action":"list"}}');
    h.autoReply(h.chat, '{"tool":"computer","args":{"action":"tree","pid":123,"query":"保存"}}');
    h.autoReply(h.chat, '{"tool":"computer","args":{"action":"click","target":"e1"}}');
    h.autoReply(h.chat, '{"tool":"final","args":{"text":"done"}}');
    h.beginListening(h.chat);
    await until(() => h.computerCalls.filter((x) => !x.__close).length === 3, 'three computer calls');
    await until(() => h.state().status.includes('final'), 'final after computer');
    expect(h.computerCalls.filter((x) => !x.__close)).toEqual([
      { action: 'list' },
      { action: 'tree', pid: 123, query: '保存' },
      { action: 'click', target: 'e1' },
    ]);
    expect(h.state().toolCalls).toBe(3);

    h.runtime.handleUi(h.chat, { action: 'computer_off' });
    expect(h.state().computerEnabled).toBe(false);
    expect(h.computerCalls.some((x) => x.__close)).toBe(true);
    h.runtime.dispose();
  });

  it('A-29 computer 截图先上传成聊天附件，路径不泄露到文本，临时文件随后删除', async () => {
    const h = makeHarness();
    h.runtime.handleUi(h.chat, { action: 'computer_on' });
    const file = path.join(os.tmpdir(), 'bface-computer-test-' + process.pid + '.png');
    fs.writeFileSync(file, Buffer.from([137, 80, 78, 71]));
    h.setComputerResult({ ok: true, file, width: 1280, height: 720, scale: 1 });
    h.autoReply(h.chat, '{"tool":"computer","args":{"action":"screenshot"}}');
    h.beginListening(h.chat);
    await until(() => h.uploads.length === 1, 'screenshot upload');
    await until(() => h.state().status.includes('等待回复'), 'screenshot result sent');
    expect(h.uploads[0].target).toContain('upload-file-input');
    expect(h.uploads[0].bytes).toBe(4);
    expect(h.sent.at(-1).text).toContain('"screenshot_attached":true');
    expect(h.sent.at(-1).text).not.toContain(file);
    await until(() => !fs.existsSync(file), 'temp screenshot cleaned');
    expect(h.state().toolCalls).toBe(1);
    h.runtime.dispose();
  });

  it('A-29b 千问截图：先打开添加附件菜单，再上传「上传图片」菜单项触发的文件输入', async () => {
    const h = makeHarness();
    const qchat = h.addTab('https://www.qianwen.com/chat/qwen-a', '千问');
    const clicks = [];
    const evals = [];
    let menuOpen = false;
    const upload = h.pageManager.executeAction;
    h.pageManager.executeAction = async (action, target, params, tabId) => {
      if (action === 'click' && target === 'bface-attachment-open') {
        clicks.push({ action, target, tabId });
        menuOpen = true;
        return { success: true, clicked_via: 'cdp-click' };
      }
      return upload(action, target, params, tabId);
    };
    h.pageManager.evaluate = async (js, tabId) => {
      evals.push({ js, tabId });
      if (js.includes('添加附件')) return { ok: true };
      if (menuOpen && js.includes('上传图片')) return { ok: true };
      return { ok: false };
    };
    h.runtime.handleUi(qchat, { action: 'computer_on' });
    const file = path.join(os.tmpdir(), 'bface-computer-qwen-test-' + process.pid + '.png');
    fs.writeFileSync(file, Buffer.from([137, 80, 78, 71]));
    h.setComputerResult({ ok: true, file, width: 1280, height: 720, scale: 1 });
    h.autoReply(qchat, '{"tool":"computer","args":{"action":"screenshot"}}');
    h.beginListening(qchat);
    await until(() => h.uploads.length === 1, 'qwen screenshot upload');
    await until(() => h.state(qchat).status.includes('等待回复'), 'qwen screenshot result sent');
    expect(clicks).toEqual([{ action: 'click', target: 'bface-attachment-open', tabId: qchat }]);
    expect(evals.every((e) => e.tabId === qchat)).toBe(true);
    expect(evals.some((e) => e.js.includes('添加附件') && !e.js.includes('上传图片'))).toBe(true);
    expect(evals.some((e) => e.js.includes('上传图片'))).toBe(true);
    expect(h.uploads[0].target).toBe('[data-ai-id="bface-attachment-option"]');
    expect(h.uploads[0].bytes).toBe(4);
    expect(h.sent.at(-1).text).toContain('"screenshot_attached":true');
    expect(h.sent.at(-1).text).not.toContain(file);
    await until(() => !fs.existsSync(file), 'qwen temp screenshot cleaned');
    h.runtime.dispose();
  });

  it('A-30 混合文字里的工具调用也会执行；回填是纯文本紧凑格式，不再有 JSON 代码块', () => {
    expect(parseAgentAction('说明 {"tool":"read_page","args":{}}'))
      .toMatchObject({ ok: false, error: 'invalid_json' });
    expect(parseListenableReply('{坏} {"tool":"read_page","args":{}}'))
      .toMatchObject({ kind: 'tool', action: { type: 'tool', name: 'read_page', args: {} } });

    const shown = buildToolResultMessage(1, 'read_page', { ok: true, value: 1 });
    expect(shown).toBe('[1] read_page\n（无可见文本）');
    const generic = buildToolResultMessage(2, 'act', { success: true, clicked_via: 'cdp-click' });
    expect(generic).toBe('[2] act · {"success":true,"clicked_via":"cdp-click"}');
    expect(generic).not.toContain('```json');
  });

  it('A-31 从 /chat 或 local_… 切到旧会话时，历史工具调用只入基线，不执行', async () => {
    for (const start of [
      'https://www.doubao.com/chat',
      'https://www.doubao.com/chat/local_temp_history',
    ]) {
      const h = makeHarness();
      h.wc(h.chat)._setURL(start);
      h.beginListening(h.chat);
      await until(() => h.sent.length === 1, 'prompt sent before switch');

      h.setMessageIds(h.chat, ['old-history']);
      h.reply(h.chat, '{"tool":"read_page","args":{}}', { id: 'old-history' });
      h.wc(h.chat)._setURL('https://www.doubao.com/chat/conv-old');
      await until(() => h.state().status.includes('切换'), 'history conversation detected');
      await wait(20);
      expect(h.toolCalls).toHaveLength(0);
      expect(h.state().injected).toBe(false);
      h.runtime.dispose();
    }
  });

  it('A-32 对话刚切换时用户点下的 inject 不被吞，基线后仍会往新对话注入', async () => {
    const h = makeHarness();
    h.beginListening(h.chat);
    await until(() => h.sent.length === 1, 'initial prompt sent');
    h.runtime.stopListening(h.chat);
    const before = h.sent.length;
    h.setMessageIds(h.chat, ['b-old']);
    h.reply(h.chat, '上一段对话的普通回答', { id: 'b-old' });
    h.wc(h.chat)._setURL('https://www.doubao.com/chat/conv-b');
    h.beginListening(h.chat);
    await until(() => h.sent.length > before, 'queued prompt delivered in new chat');
    await wait(20);
    expect(h.sent.at(-1).text).toContain('持续会话');
    expect(h.state().injected).toBe(true);
    expect(h.state().listening).toBe(true);
    expect(h.toolCalls).toHaveLength(0);
    h.runtime.dispose();
  });

  it('A-33 切到另一个对话保留用户授权，只关闭 helper 和清空基线', async () => {
    const h = makeHarness();
    h.beginListening(h.chat);
    await until(() => h.sent.length === 1, 'initial prompt sent');
    h.runtime.handleUi(h.chat, { action: 'system_on' });
    h.runtime.handleUi(h.chat, { action: 'computer_on' });
    h.reply(h.chat, '{"tool":"computer","args":{"action":"list"}}', { id: 'use-computer' });
    await until(() => h.computerCalls.filter((x) => !x.__close).length === 1, 'computer started');
    await until(() => h.sent.some((x) => x.text.includes('"text":"COMPUTER_OK"')), 'computer result sent');

    h.setMessageIds(h.chat, ['other-history']);
    h.reply(h.chat, '旧对话回答', { id: 'other-history' });
    h.wc(h.chat)._setURL('https://www.doubao.com/chat/conv-other');
    await until(() => h.state().status.includes('切换'), 'other conversation detected');
    expect(h.state().systemEnabled).toBe(true);
    expect(h.state().computerEnabled).toBe(true);
    expect(h.computerCalls.some((x) => x.__close)).toBe(true);
    h.runtime.dispose();
  });

  it('A-34 关闭本机命令、停监听或关 tab 会中止正在等待的 shell', async () => {
    const off = makeHarness();
    off.runtime.handleUi(off.chat, { action: 'system_on' });
    off.beginListening(off.chat);
    await until(() => off.sent.length === 1, 'system prompt');
    off.reply(off.chat, '{"tool":"shell","args":{"command":"WAIT_FOR_ABORT"}}');
    await until(() => off.shellSignals.length === 1, 'shell started');
    off.runtime.handleUi(off.chat, { action: 'system_off' });
    expect(off.shellSignals[0].aborted).toBe(true);
    await until(() => off.sent.at(-1).text.includes('[1] shell · 已中止'), 'abort result delivered');

    const stopped = makeHarness();
    stopped.runtime.handleUi(stopped.chat, { action: 'system_on' });
    stopped.beginListening(stopped.chat);
    await until(() => stopped.sent.length === 1, 'stop prompt');
    stopped.reply(stopped.chat, '{"tool":"shell","args":{"command":"WAIT_FOR_ABORT"}}');
    await until(() => stopped.shellSignals.length === 1, 'stopped shell started');
    const sentBeforeStop = stopped.sent.length;
    stopped.runtime.stopListening(stopped.chat);
    expect(stopped.shellSignals[0].aborted).toBe(true);
    await wait(30);
    expect(stopped.sent).toHaveLength(sentBeforeStop);
    expect(stopped.state().busy).toBe(false);

    const closed = makeHarness();
    closed.runtime.handleUi(closed.chat, { action: 'system_on' });
    closed.beginListening(closed.chat);
    await until(() => closed.sent.length === 1, 'close prompt');
    closed.reply(closed.chat, '{"tool":"shell","args":{"command":"WAIT_FOR_ABORT"}}');
    await until(() => closed.shellSignals.length === 1, 'closed shell started');
    closed.runtime.closeTabSession(closed.chat);
    expect(closed.shellSignals[0].aborted).toBe(true);
    expect(closed.runtime._sessions.has(closed.chat)).toBe(false);
  });

  it('A-38 shell 会话持有同一个命名 shell 池、每步落盘文件不同，切换对话后池被销毁且落盘目录删除', async () => {
    const h = makeHarness();
    h.runtime.handleUi(h.chat, { action: 'system_on' });
    h.beginListening(h.chat);
    await until(() => h.sent.length === 1, 'prompt sent');
    const seen = [];
    h.setToolHook((action, targetTab, context) => {
      if (action.name !== 'shell') return undefined;
      seen.push({ pool: context && context.shellPool, file: context && context.outputFile });
      return {
        ok: true,
        exit_code: 0,
        cwd: '/tmp/project-a',
        shell: seen.length === 1 ? 'main' : 'dev',
        stdout: seen.length === 1 ? 'A\n' : 'B\n',
        stderr: '',
        timed_out: false,
        aborted: false,
        truncated: false,
      };
    });
    h.reply(h.chat, '{"tool":"shell","args":{"command":"cd /tmp/project-a && pwd"}}', { id: 'sh-1' });
    await until(() => h.sent.some((x) => x.text.startsWith('[1] shell · exit=0 · cwd=/tmp/project-a')), 'first shell result delivered');
    expect(seen).toHaveLength(1);
    expect(seen[0].pool && typeof seen[0].pool.run === 'function').toBe(true);
    expect(typeof seen[0].file).toBe('string');
    expect(fs.existsSync(path.dirname(seen[0].file))).toBe(true);
    const toolMsg = h.sent.find((x) => x.text.startsWith('[1] shell')).text;
    expect(toolMsg).toContain('cwd=/tmp/project-a\nA');
    expect(toolMsg).not.toContain('"stdout"');

    h.reply(h.chat, '{"tool":"shell","args":{"command":"pwd","shell":"dev"}}', { id: 'sh-2' });
    await until(() => seen.length === 2, 'second shell call');
    expect(seen[1].pool).toBe(seen[0].pool);
    expect(seen[1].file).not.toBe(seen[0].file);
    expect(h.toolCalls[1].action.args).toEqual({ command: 'pwd', shell: 'dev' });
    await until(() => h.sent.some((x) => x.text.startsWith('[2] shell[dev] · exit=0 · cwd=/tmp/project-a')), 'second shell result delivered');

    // 对话被切走：池引用清空、旧池被销毁、旧落盘目录删除
    const shellDir = path.dirname(seen[0].file);
    const poolRef = seen[0].pool;
    h.setMessageIds(h.chat, ['other-history']);
    h.reply(h.chat, '旧对话回答', { id: 'other-history' });
    h.wc(h.chat)._setURL('https://www.doubao.com/chat/conv-other');
    await until(() => h.state().status.includes('切换'), 'other conversation detected');
    const session = h.runtime._sessions.get(h.chat);
    expect(session.shellPool).toBeNull();
    expect(fs.existsSync(shellDir)).toBe(false);
    const late = await poolRef.run({ command: 'echo late' });
    expect(late).toMatchObject({ ok: false, error: 'shell_pool_disposed' });
    h.runtime.dispose();
  });

  it('A-35 虚拟滚动把旧回复插到已见锚点之前时，不把它当新工具调用', async () => {
    const h = makeHarness();
    h.reply(h.chat, '对话基线里的旧回答', { id: 'baseline-a' });
    h.beginListening(h.chat);
    await until(() => h.sent.length === 1, 'prompt after baseline');

    // Simulate an older, virtualized reply surfacing above the baseline anchor.
    h.prependReply(h.chat, '{"tool":"read_page","args":{}}', { id: 'older-unseen' });
    await wait(30);
    expect(h.toolCalls).toHaveLength(0);

    // A genuinely new reply appends after the visible anchor and is consumed.
    h.reply(h.chat, '{"tool":"read_page","args":{}}', { id: 'new-after-anchor' });
    await until(() => h.toolCalls.length === 1, 'new reply after anchor');
    expect(h.toolCalls[0].action.name).toBe('read_page');
    h.runtime.dispose();
  });

  it('A-36 local_… 变永久 id 时即使消息 id 全新，仍用刚发送的用户原文认作同一对话', async () => {
    const h = makeHarness();
    h.wc(h.chat)._setURL('https://www.doubao.com/chat/local_temp_final');
    h.beginListening(h.chat);
    await until(() => h.sent.length === 1, 'prompt sent in local conversation');
    h.runtime.handleUi(h.chat, { action: 'computer_on' });
    const prompt = h.sent[0].text;
    h.setMessageIds(h.chat, ['new-id-only-seen-after-final']);
    h.setUserTexts(h.chat, [prompt]);
    h.wc(h.chat)._setURL('https://www.doubao.com/chat/38461321020279810');
    const session = h.runtime._sessions.get(h.chat);
    await until(() => session.lastChatKey === '38461321020279810', 'canonical id accepted');
    expect(session.computerEnabled).toBe(true);
    expect(session.injected).toBe(true);
    expect(h.state().status).not.toContain('切换');
    h.runtime.dispose();
  });

  it('A-37 从对话回到 /chat/ 新空白页时，刚排队的 inject 不被清掉', async () => {
    const h = makeHarness();
    h.beginListening(h.chat);
    await until(() => h.sent.length === 1, 'first prompt');
    h.runtime.stopListening(h.chat);
    const before = h.sent.length;
    h.wc(h.chat)._setURL('https://www.doubao.com/chat/');
    h.beginListening(h.chat);
    await until(() => h.sent.length > before, 'inject delivered after blank chat switch');
    expect(h.sent.at(-1).text).toContain('持续会话');
    expect(h.state().listening).toBe(true);
    h.runtime.dispose();
  });

  it('A-38 停监听后 SPA 切到别的对话：hello 会同步状态但保留用户授权', async () => {
    const h = makeHarness();
    h.runtime.handleUi(h.chat, { action: 'system_on' });
    h.runtime.handleUi(h.chat, { action: 'computer_on' });
    expect(h.state().systemEnabled).toBe(true);
    expect(h.state().computerEnabled).toBe(true);

    h.setMessageIds(h.chat, ['other-conversation-id']);
    h.reply(h.chat, '别的对话里的旧回答', { id: 'other-conversation-id' });
    h.wc(h.chat)._setURL('https://www.doubao.com/chat/conv-other');
    h.runtime.handleUi(h.chat, { action: 'hello' });
    await until(() => h.state().status.includes('切换'), 'idle navigation resync');
    expect(h.state().systemEnabled).toBe(true);
    expect(h.state().computerEnabled).toBe(true);
    expect(h.state().status).toContain('切换');
    expect(h.toolCalls).toHaveLength(0);
    h.runtime.dispose();
  });

  it('A-39 工具执行期间 local_… 规范化成永久 id，不丢工具结果', async () => {
    const h = makeHarness();
    h.wc(h.chat)._setURL('https://www.doubao.com/chat/local_temp_tool');
    h.runtime.handleUi(h.chat, { action: 'computer_on' });
    h.beginListening(h.chat);
    await until(() => h.sent.length === 1, 'prompt sent');
    const prompt = h.sent[0].text;
    h.setToolHook(async () => {
      h.setMessageIds(h.chat, ['new-id-after-final']);
      h.setUserTexts(h.chat, [prompt]);
      h.wc(h.chat)._setURL('https://www.doubao.com/chat/38461304129971202');
    });
    h.reply(h.chat, '{"tool":"read_page","args":{}}', { id: 'tool-call' });
    await until(() => h.sent.some((row) => row.text.includes('目标页正文'))
      && h.state().status.includes('已回填 read_page'), 'tool result after canonicalization');
    expect(h.state().status).toContain('已回填 read_page');
    expect(h.state().computerEnabled).toBe(true);
    expect(h.toolCalls).toHaveLength(1);
    h.runtime.dispose();
  });

  it('A-40 DeepSeek 从根路径发送后变成 /a/chat/s/<id>，用带标记的提示词原文认作同一对话', async () => {
    const h = makeHarness();
    h.wc(h.chat)._setURL('https://chat.deepseek.com/');
    h.runtime.handleUi(h.chat, { action: 'computer_on' });
    h.beginListening(h.chat);
    await until(() => h.sent.length === 1, 'DeepSeek prompt sent');
    const prompt = h.sent[0].text;
    expect(prompt).toContain('当前平台是DeepSeek');

    h.setMessageIds(h.chat, ['ds-id-after-url-change']);
    h.setUserTexts(h.chat, [prompt]);
    h.wc(h.chat)._setURL('https://chat.deepseek.com/a/chat/s/f4bf027e-d6b4-4ed1-82c4-a9c20f896461');
    const session = h.runtime._sessions.get(h.chat);
    await until(() => session.lastChatKey === 'a/chat/s/f4bf027e-d6b4-4ed1-82c4-a9c20f896461',
      'DeepSeek conversation id accepted');
    expect(session.computerEnabled).toBe(true);
    expect(session.injected).toBe(true);
    expect(h.state().status).not.toContain('切换');
    h.runtime.dispose();
  });

  it('A-47 元宝首条发送后 /chat/<agent> 追加会话 id，带标记的提示词仍认作同一对话并继续消费回复', async () => {
    const h = makeHarness();
    h.wc(h.chat)._setURL('https://yuanbao.tencent.com/chat/naQivTmsDa');
    h.runtime.handleUi(h.chat, { action: 'computer_on' });
    h.beginListening(h.chat);
    await until(() => h.sent.length === 1, 'Yuanbao prompt sent');
    const prompt = h.sent[0].text;

    h.setMessageIds(h.chat, ['0TDrBD9SXD6_1']);
    h.setUserTexts(h.chat, [prompt]);
    h.wc(h.chat)._setURL('https://yuanbao.tencent.com/chat/naQivTmsDa/0TDrBD9SXD6');
    const session = h.runtime._sessions.get(h.chat);
    await until(() => session.lastChatKey === 'naQivTmsDa/0TDrBD9SXD6', 'Yuanbao conversation id accepted');
    expect(session.injected).toBe(true);
    expect(session.systemEnabled).toBe(true);
    expect(session.computerEnabled).toBe(true);
    expect(h.state().status).not.toContain('切换');

    h.reply(h.chat, '{"tool":"read_page","args":{}}', { id: '0TDrBD9SXD6_2' });
    await until(() => h.toolCalls.length === 1, 'Yuanbao reply consumed after URL change');
    expect(h.toolCalls[0].action.name).toBe('read_page');
    h.runtime.dispose();
  });

  it('A-41 开始监听只监听，不自动注入；手动注入才发送', async () => {
    const h = makeHarness();
    expect(h.runtime.startListening(h.chat)).toEqual({ ok: true });
    await wait(20);
    expect(h.state().listening).toBe(true);
    expect(h.state().injected).toBe(false);
    expect(h.sent).toHaveLength(0);
    expect(h.state().status).toContain('请手动注入');

    expect(h.runtime.injectPrompt(h.chat)).toEqual({ ok: true });
    await until(() => h.sent.length === 1, 'manual injection sent');
    expect(h.state().injected).toBe(true);
    expect(h.state().listening).toBe(true);
    h.runtime.dispose();
  });

  it('A-42 登录/风控中转页不清空同对话锚点，返回后 DSML final 仍被消费', async () => {
    const h = makeHarness();
    h.setMessageIds(h.chat, ['u-1', 'a-1']);
    h.reply(h.chat, '上一轮普通回答', { id: 'a-1' });
    h.beginListening(h.chat);
    await until(() => h.sent.length === 1, 'prompt sent');
    expect(h.state().injected).toBe(true);

    h.wc(h.chat)._setURL('https://www.doubao.com/sign_in');
    await wait(30);
    expect(h.state().injected).toBe(true);
    expect(h.state().listening).toBe(true);
    expect(h.state().status).not.toContain('切换');

    h.wc(h.chat)._setURL('https://www.doubao.com/chat/conv-a');
    h.reply(h.chat,
      '<｜｜DSML｜｜ calls>\n<｜｜DSML｜｜ invoke name="final">\n' +
      '<｜｜DSML｜｜ parameter name="text">登录后继续</｜｜DSML｜｜ parameter>\n' +
      '</｜｜DSML｜｜ invoke>\n</｜｜DSML｜｜ calls>',
      { id: 'a-2' });
    await until(() => h.state().status.includes('final'), 'DSML after detour consumed');
    expect(h.state().injected).toBe(true);
    h.runtime.dispose();
  });

  it('A-43 同一回复先被读成普通文字、文本补齐出 JSON 后会重新判定并执行', async () => {
    const h = makeHarness();
    h.beginListening(h.chat);
    await until(() => h.sent.length === 1, 'prompt sent');

    // 流式收尾的竞态：DOM 一度给出 streaming=false 的不完整文字。
    h.reply(h.chat, '我先读一下页面。', { id: 'late-json' });
    await until(() => h.state().status === '监听中 · 等待你的下一条消息', 'partial chat consumed');
    expect(h.toolCalls).toHaveLength(0);

    // 同一个消息节点后续补出代码块，应该重新解析而不是永久视为已消费。
    h.setReply(h.chat, 'late-json', {
      text: '我先读一下页面。\n```json\n{"tool":"read_page","args":{}}\n```',
    });
    await until(() => h.toolCalls.length === 1, 'revised reply consumed as tool');
    expect(h.toolCalls[0].action.name).toBe('read_page');
    await wait(15);
    expect(h.toolCalls).toHaveLength(1);
    h.runtime.dispose();
  });

  it('A-44 已见旧回复被虚拟化移出后，仍能用新 id 识别并执行新回复', async () => {
    const h = makeHarness();
    h.reply(h.chat, '基线里的旧回答', { id: 'baseline-old' });
    h.beginListening(h.chat);
    await until(() => h.sent.length === 1, 'prompt sent');

    // DeepSeek's virtualized transcript unmounts the handled reply; only the
    // newly appended reply is present, so no seen anchor can be found.
    h.dropReply(h.chat, 'baseline-old');
    h.reply(h.chat, '我先看一下。', { id: 'only-chat' });
    await until(
      () => h.state().status === '监听中 · 等待你的下一条消息',
      'new reply after anchor loss'
    );

    // The chat-acked reply must also count as an anchor for the next one.
    h.reply(h.chat, '{"tool":"read_page","args":{}}', { id: 'tool-after-chat' });
    await until(() => h.toolCalls.length === 1, 'tool after anchor loss');
    expect(h.toolCalls[0].action.name).toBe('read_page');
    h.runtime.dispose();
  });

  it('A-45 发送间隔在最小/最大间按 0.01 秒等待；非法设置保留原值', async () => {
    const h = makeHarness();
    const pacedWaitMs = () => h.waitCalls.filter((ms) => ms > 1).reduce((sum, ms) => sum + ms, 0);
    expect(h.state()).toMatchObject({ sendMin: 0, sendMax: 0, pacingError: '' });
    expect(h.runtime.handleUi(h.chat, { action: 'set_pacing', min: '4.00', max: '6.00' }))
      .toEqual({ ok: true });
    expect(h.state()).toMatchObject({ sendMin: 4, sendMax: 6, pacingError: '' });

    // 小数超过两位：报错但不改已保存值。
    expect(h.runtime.handleUi(h.chat, { action: 'set_pacing', min: '5.123', max: '6' }))
      .toEqual({ ok: false, error: 'invalid_min' });
    expect(h.state()).toMatchObject({ sendMin: 4, sendMax: 6 });
    expect(h.state().pacingError).toContain('最多两位小数');

    // 最小不能大于最大。
    expect(h.runtime.handleUi(h.chat, { action: 'set_pacing', min: '7', max: '6' }))
      .toEqual({ ok: false, error: 'min_exceeds_max' });
    expect(h.state().pacingError).toContain('不能大于');
    expect(h.runtime.handleUi(h.chat, { action: 'set_pacing', min: '4', max: '6' }))
      .toEqual({ ok: true });
    expect(h.state().pacingError).toBe('');

    // 4–6：random=0 是下界 4.00s；random→1 是上界 6.00s。
    h.setRandom(0);
    h.beginListening(h.chat);
    await until(() => h.sent.length === 1, 'initial prompt sent after pacing delay');
    expect(pacedWaitMs()).toBe(4000);

    h.setRandom(0.999999999);
    h.reply(h.chat, '{"tool":"read_page","args":{}}', { id: 'paced-tool' });
    await until(() => h.toolCalls.length === 1, 'paced tool executed');
    await until(() => h.sent.length === 2, 'tool result sent after pacing delay');
    expect(pacedWaitMs() - 4000).toBe(6000);
    h.runtime.dispose();
  });

  it('A-46 长间隔等待中停止再开始，新监听不会被旧计时器卡死', async () => {
    const h = makeHarness();
    h.runtime.handleUi(h.chat, { action: 'set_pacing', min: '3600', max: '3600' });
    h.beginListening(h.chat);
    await until(() => h.state().status.includes('等待发送间隔'), 'entered long pacing wait');
    expect(h.sent).toHaveLength(0);

    h.runtime.stopListening(h.chat);
    expect(h.state().listening).toBe(false);
    expect(h.state().status).toBe('已停止监听');
    // 重新开始必须生效，不能因为旧循环还在 await 一小时而永远不再发送。
    h.runtime.handleUi(h.chat, { action: 'set_pacing', min: '0', max: '0' });
    h.runtime.startListening(h.chat);
    h.runtime.injectPrompt(h.chat);
    await until(() => h.sent.length === 1, 'listener restarted during previous pacing wait');
    h.runtime.dispose();
  });

  it('A-11 旧的地址栏 agent 入口已删除；监听只由页内控件发起且不被全局 aiAskRun 取消', () => {
    expect(INDEX_SOURCE).toContain("import('./ai_agent.js')");
    expect(INDEX_SOURCE).toContain("ipcMain.on('ai:agent-ui'");
    expect(INDEX_SOURCE).not.toContain('payload.agent');
    expect(INDEX_SOURCE).not.toContain('startFromAddressBar');
    expect(INDEX_SOURCE).not.toContain('runBrowserAgent');
    expect(INDEX_SOURCE).toContain('aiAgentRuntime.dispose()');
    expect(AGENT_SOURCE).not.toContain('startFromAddressBar');
    expect(AGENT_SOURCE).not.toContain('setInterval(');
    expect(AGENT_SOURCE).not.toContain('maxSteps');
    expect(AGENT_SOURCE).not.toContain('DEFAULT_TIMEOUT_MS');
  });
});
