// tests/test_ai_agent.js — Web AI 文本协议 agent 的纯逻辑与最小闭环。
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import {
  buildAgentPrompt,
  extractJsonObject,
  normalizeAgentUrl,
  parseAgentAction,
  runBrowserAgent,
} from '../src/main/ai_agent.js';

const nodeRequire = createRequire(import.meta.url);
const ai = nodeRequire('../src/shared/ai_providers.cjs');
const INDEX_SOURCE = fs.readFileSync(new URL('../src/main/index.js', import.meta.url), 'utf8');
const AGENT_SOURCE = fs.readFileSync(new URL('../src/main/ai_agent.js', import.meta.url), 'utf8');

function makeAgentHarness({ responses = [], pages = {}, streamingSnapshots = 0, loginRequired = false } = {}) {
  const calls = { newTabInGroup: [], setActive: [], navigate: [] };
  const sentTexts = [];
  const queue = responses.slice();
  const tabs = new Map();
  let latestReply = null;
  let latestText = '';
  let replySeq = 0;
  let streamingLeft = 0;
  let snapshotCalls = 0;
  let targetPage = { title: '初始页', url: 'https://target.test/', text: '初始页面文本' };
  let chatView = null;

  function sendOnEnter() {
    if (!latestText) throw new Error('no pending text');
    if (!queue.length) throw new Error('fake has no queued response');
    const text = latestText;
    latestText = '';
    sentTexts.push(text);
    replySeq++;
    latestReply = { id: 'reply-' + replySeq, text: queue.shift(), streaming: streamingSnapshots > 0 };
    streamingLeft = streamingSnapshots;
  }

  function makeView(kind) {
    let url = kind === 'target' ? targetPage.url : 'about:blank';
    const wc = {
      isDestroyed: () => false,
      focus: () => {},
      getURL: () => url,
      insertText: (text) => { latestText = text; },
      sendInputEvent: (ev) => {
        if (ev && ev.type === 'keyUp' && ev.keyCode === 'Enter') sendOnEnter();
      },
      executeJavaScript: async (js) => {
        if (js.includes('/*bface-agent-page*/')) {
          return { ok: true, title: targetPage.title, url: targetPage.url, text: targetPage.text };
        }
        if (js.includes('/*bface-agent-reply*/')) {
          snapshotCalls++;
          if (latestReply && latestReply.streaming) {
            if (streamingLeft > 0) streamingLeft--;
            else latestReply.streaming = false;
          }
          return latestReply;
        }
        const line = js.split('\n').find((x) => x.includes('var cfg = '));
        if (!line) throw new Error('unexpected executeJavaScript');
        const payload = JSON.parse(line.slice(line.indexOf('var cfg = ') + 10).trim().replace(/;$/, ''));
        if (loginRequired) return 'login_required';
        latestText = payload.text;
        return 'press_enter';
      },
    };
    return {
      wc,
      setUrl: (next) => { url = next; },
    };
  }

  const target = makeView('target');
  tabs.set(1, { webContents: target.wc });

  const pageManager = {
    activeTab: 1,
    tabs,
    groupOfTab: () => 'human',
    newTabInGroup: (group, url) => {
      calls.newTabInGroup.push([group, url]);
      chatView = makeView('chat');
      if (url) chatView.setUrl(url);
      tabs.set(2, { webContents: chatView.wc });
      return 2;
    },
    setActive: (id) => calls.setActive.push(id),
    navigate: async (url, id) => {
      calls.navigate.push([url, id]);
      if (id === 2) {
        chatView.setUrl(url);
        return { ok: true, url };
      }
      const page = pages[url];
      targetPage = page ? { ...page, url } : { title: '', url, text: '' };
      return { ok: true, url };
    },
  };

  return {
    pageManager,
    calls,
    sentTexts,
    get snapshotCalls() { return snapshotCalls; },
  };
}

describe('Web AI agent 文本协议', () => {
  it('A-1 提示词给出收敛工具集和单行 JSON 约束，并保留用户目标', () => {
    const prompt = buildAgentPrompt(ai.getAiProvider('doubao'), '  读一下\n这个页面  ');
    expect(prompt).toContain('read_page()');
    expect(prompt).toContain('open_url(url)');
    expect(prompt).toContain('final(text)');
    expect(prompt).toContain('每次只回复一个 JSON 对象');
    expect(prompt).toContain('用户目标：读一下 这个页面');
    expect(prompt).not.toContain('\n');
  });

  it('A-2 解析单个 JSON（允许代码块/前后解释），并拒绝未知工具与非法 URL', () => {
    expect(parseAgentAction('{"tool":"read_page","args":{}}')).toEqual({
      ok: true, action: { type: 'tool', name: 'read_page', args: {} },
    });
    expect(parseAgentAction('说明\n```json\n{"tool":"open_url","args":{"url":"https://example.com/a"}}\n```')).toEqual({
      ok: true, action: { type: 'tool', name: 'open_url', args: { url: 'https://example.com/a' } },
    });
    expect(parseAgentAction('{"tool":"final","arguments":{"text":"标题是 {A}"}}')).toEqual({
      ok: true, action: { type: 'final', text: '标题是 {A}' },
    });
    expect(parseAgentAction('{"tool":"open_url","args":{"url":"file:///etc/passwd"}}'))
      .toMatchObject({ ok: false, error: 'invalid_url' });
    expect(parseAgentAction('{"tool":"click","args":{}}')).toMatchObject({ ok: false, error: 'unknown_tool' });
    expect(parseAgentAction('不是 JSON')).toMatchObject({ ok: false, error: 'invalid_json' });
    expect(extractJsonObject('{"x":"a } b","y":1}')).toEqual({ x: 'a } b', y: 1 });
    expect(normalizeAgentUrl('https://example.com/x')).toBe('https://example.com/x');
    expect(normalizeAgentUrl('javascript:alert(1)')).toBe('');
  });
});

describe('Web AI agent 循环', () => {
  it('A-3 读页 → 打开网址 → 再读页 → final，工具结果回填给下一轮', async () => {
    const h = makeAgentHarness({
      pages: { 'https://example.com/': { title: 'Example Domain', text: 'Example Domain 正文' } },
      responses: [
        '{"tool":"read_page","args":{}}',
        '{"tool":"open_url","args":{"url":"https://example.com/"}}',
        '{"tool":"read_page","args":{}}',
        '{"tool":"final","args":{"text":"标题是 Example Domain"}}',
      ],
    });
    const notes = [];
    const result = await runBrowserAgent({
      pageManager: h.pageManager,
      provider: ai.getAiProvider('doubao'),
      goal: '读当前页，打开 example.com，再告诉我标题',
      targetTab: 1,
      wait: async () => {},
      notify: (m) => notes.push(m),
    });

    expect(result).toEqual({ ok: true, answer: '标题是 Example Domain', steps: 4 });
    expect(h.calls.newTabInGroup).toEqual([['human', 'https://www.doubao.com/chat/']]);
    expect(h.calls.setActive).toEqual([2]);
    expect(h.calls.navigate).toEqual([
      ['https://example.com/', 1],
    ]);
    expect(h.sentTexts).toHaveLength(4);
    expect(h.sentTexts[0]).toContain('用户目标：读当前页，打开 example.com，再告诉我标题');
    expect(h.sentTexts[1]).toContain('BFace 工具 read_page 返回');
    expect(h.sentTexts[1]).toContain('初始页面文本');
    expect(h.sentTexts[2]).toContain('BFace 工具 open_url 返回');
    expect(h.sentTexts[3]).toContain('Example Domain 正文');
    expect(notes.join('')).toContain('AI 已完成');
  });

  it('A-4 流式回复要等 data-streaming 消失并看到新 id 后才解析', async () => {
    const h = makeAgentHarness({
      responses: ['{"tool":"final","args":{"text":"完成了"}}'],
      streamingSnapshots: 2,
    });
    const result = await runBrowserAgent({
      pageManager: h.pageManager,
      provider: ai.getAiProvider('doubao'),
      goal: '完成',
      targetTab: 1,
      wait: async () => {},
    });
    expect(result).toEqual({ ok: true, answer: '完成了', steps: 1 });
    expect(h.snapshotCalls).toBeGreaterThan(2);
  });

  it('A-5 非法回复会要求重发协议 JSON，最多 maxSteps 后停下', async () => {
    const junk = makeAgentHarness({ responses: ['我先想想', '{"tool":"final","args":{"text":"好的"}}'] });
    const good = await runBrowserAgent({
      pageManager: junk.pageManager,
      provider: ai.getAiProvider('doubao'),
      goal: '回答',
      targetTab: 1,
      wait: async () => {},
    });
    expect(good).toEqual({ ok: true, answer: '好的', steps: 2 });
    expect(junk.sentTexts[1]).toContain('回复无效');

    const h = makeAgentHarness({
      responses: ['{"tool":"read_page","args":{}}', '{"tool":"read_page","args":{}}', '{"tool":"read_page","args":{}}'],
    });
    const notes = [];
    const limit = await runBrowserAgent({
      pageManager: h.pageManager,
      provider: ai.getAiProvider('doubao'),
      goal: '一直读',
      targetTab: 1,
      maxSteps: 2,
      wait: async () => {},
      notify: (m) => notes.push(m),
    });
    expect(limit).toEqual({ ok: false, error: 'step_limit', steps: 2 });
    expect(notes.join('')).toContain('2 步内');
  });

  it('A-6 新请求取消时不再开标签页，空目标不会启动', async () => {
    const h = makeAgentHarness();
    const cancelled = await runBrowserAgent({
      pageManager: h.pageManager,
      provider: ai.getAiProvider('doubao'),
      goal: '别做',
      targetTab: 1,
      shouldContinue: () => false,
    });
    expect(cancelled).toEqual({ ok: false, error: 'cancelled' });
    expect(h.calls.newTabInGroup).toEqual([]);

    const empty = await runBrowserAgent({
      pageManager: h.pageManager,
      provider: ai.getAiProvider('doubao'),
      goal: '   ',
      targetTab: 1,
    });
    expect(empty).toEqual({ ok: false, error: 'empty_goal' });
    expect(h.calls.newTabInGroup).toEqual([]);
  });

  it('A-7 主进程只在 agent 分支动态加载执行器，不在启动时静态加载', () => {
    expect(INDEX_SOURCE).toContain("import('./ai_agent.js')");
    expect(INDEX_SOURCE).not.toMatch(/import\s+[^;]*from\s+['"]\.\/ai_agent\.js['"]/);
    expect(INDEX_SOURCE).toContain('payload.agent');
    expect(INDEX_SOURCE).toContain('payload.providerId');
    expect(AGENT_SOURCE).not.toContain('setInterval(');
  });

  it('A-8 豆包未登录时不发送、安静停止，交回与普通 AI 搜索相同的登录提示', async () => {
    const h = makeAgentHarness({ loginRequired: true });
    const notes = [];
    const result = await runBrowserAgent({
      pageManager: h.pageManager,
      provider: ai.getAiProvider('doubao'),
      goal: '读页面',
      targetTab: 1,
      wait: async () => {},
      notify: (m) => notes.push(m),
    });
    expect(result).toEqual({ ok: false, error: 'login_required' });
    expect(h.sentTexts).toEqual([]);
    expect(notes.join('')).toContain('豆包需要先登录');
  });
});
