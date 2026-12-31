// tests/test_ai_providers.js — 地址栏 AI 搜索：平台定义、默认值持久化、页面注入脚本与自动发送编排。
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createAiStore } from '../src/main/ai_store.js';
import { askAi, sendAiPrompt } from '../src/main/ai_ask.js';

const nodeRequire = createRequire(import.meta.url);
const ai = nodeRequire('../src/shared/ai_providers.cjs');

function patchRect(el, w = 100, h = 30) {
  el.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, width: w, height: h, right: w, bottom: h });
}

function mkProvider(id) {
  return ai.getAiProvider(id);
}

function makeFakePage({ url, statuses, tabId = 1, cookies }) {
  let idx = 0;
  let currentUrl = url;
  const calls = { navigate: [], eval: [], input: [], typed: [], focus: 0, emulatedFocus: [] };
  const wc = {
    getURL: () => currentUrl,
    isDestroyed: () => false,
    focus: () => { calls.focus++; },
    executeJavaScript: async (js) => {
      calls.eval.push(js);
      return statuses[Math.min(idx++, statuses.length - 1)];
    },
    insertText: (text) => calls.typed.push(text),
    sendInputEvent: (ev) => calls.input.push(ev),
  };
  if (Array.isArray(cookies)) {
    wc.session = { cookies: { get: async () => cookies } };
  }
  const pageManager = {
    activeTab: tabId,
    tabs: new Map([[tabId, { webContents: wc }]]),
    _emulatePageFocus: (id) => { calls.emulatedFocus.push(id); return true; },
    navigate: async (u, tid) => {
      calls.navigate.push([u, tid]);
      currentUrl = u;
      return { ok: true };
    },
  };
  return { pageManager, wc, calls };
}

describe('AI 搜索平台定义', () => {
  it('AI-1 支持 DeepSeek、豆包、千问、ChatGPT 与元宝，默认 DeepSeek', () => {
    expect(ai.DEFAULT_AI_ID).toBe('deepseek');
    const list = ai.listAiProviders();
    expect(list.map((p) => p.id).sort()).toEqual(['chatgpt', 'deepseek', 'doubao', 'qwen', 'yuanbao']);
    const ds = ai.getAiProvider('deepseek');
    expect(ds.name).toBe('DeepSeek');
    expect(ds.chatUrl).toBe('https://chat.deepseek.com/');
    expect(ds.icon).toContain('<img');
    expect(ds.icon).toContain('assets/ai-deepseek.svg');
    expect(ds.color).toMatch(/^#/);
    const db = ai.getAiProvider('doubao');
    expect(db.name).toBe('豆包');
    expect(db.chatUrl).toBe('https://www.doubao.com/chat/');
    expect(list.find((p) => p.id === 'doubao').agent).toBe(true);
    expect(list.find((p) => p.id === 'deepseek').agent).toBe(true);
    expect(db.icon).toContain('<img');
    expect(db.icon).toContain('assets/ai-doubao.png');
    const qw = ai.getAiProvider('qwen');
    expect(qw.name).toBe('千问');
    expect(qw.chatUrl).toBe('https://www.qianwen.com/');
    expect(qw.icon).toContain('<img');
    expect(qw.icon).toContain('assets/ai-qwen.png');
    expect(qw.color).toMatch(/^#/);
    expect(list.find((p) => p.id === 'qwen').agent).toBe(true);
    expect(qw.agentReply.attachmentInput).toEqual({
      open: 'button[aria-label="添加附件"]',
      item: { selector: '[role="menuitem"]', text: '上传图片' },
    });
    expect(typeof ds.agentReply.attachmentInput).toBe('string');
    expect(typeof db.agentReply.attachmentInput).toBe('string');
    const gpt = ai.getAiProvider('chatgpt');
    expect(gpt.name).toBe('ChatGPT');
    expect(gpt.chatUrl).toBe('https://chatgpt.com/');
    expect(gpt.icon).toContain('<img');
    expect(gpt.icon).toContain('assets/ai-chatgpt.svg');
    expect(gpt.color).toBe('#10A37F');
    expect(list.find((p) => p.id === 'chatgpt').agent).toBe(true);
    // 匿名页和登录态都有的图片 input；upload 的 selector 判定不收逗号分组。
    expect(gpt.agentReply.attachmentInput).toBe('input[type="file"][accept="image/*"][multiple]');
    expect(gpt.inputSelectors).toContain('div.ProseMirror[contenteditable="true"][data-composer-markdown]');
    expect(gpt.sendSelectors).toContain('button[aria-label="发送"]');
    expect(gpt.agentReply.idAttributes).toEqual(['id', 'data-dil-message-id']);
    expect(gpt.agentUi.headerAnchorSelectors).toContain('header [data-app-shell-header-slot="start"]');
    const yb = ai.getAiProvider('yuanbao');
    expect(yb.name).toBe('元宝');
    expect(yb.chatUrl).toBe('https://yuanbao.tencent.com/chat/');
    expect(yb.icon).toContain('<img');
    expect(yb.icon).toContain('assets/ai-yuanbao.png');
    expect(yb.color).toMatch(/^#/);
    expect(list.find((p) => p.id === 'yuanbao').agent).toBe(true);
    expect(yb.inputSelectors).toContain('#searchbar-editor .ql-editor[contenteditable="true"]');
    expect(yb.sendSelectors).toEqual(['#yuanbao-send-btn']);
    expect(yb.trustedInput).toBe(true);
    expect(yb.agentReply).toMatchObject({
      message: '.agent-chat__list__item--ai',
      userMessage: '.agent-chat__list__item--human',
      text: '.hyc-content-md',
      id: '[data-conv-id]',
      idAttributes: ['data-conv-id'],
      generating: '.agent-chat__list__item--ai[data-conv-outputting="true"]',
    });
    expect(yb.agentUi.headerSelector).toBe('.agent-dialogue__tool');
    expect(yb.agentUi.headerAnchorSelectors).toContain('.agent-dialogue__tool__download');
    const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    expect(fs.existsSync(path.join(ROOT, 'src', 'renderer', 'assets', 'ai-deepseek.svg'))).toBe(true);
    expect(fs.existsSync(path.join(ROOT, 'src', 'renderer', 'assets', 'ai-doubao.png'))).toBe(true);
    expect(fs.existsSync(path.join(ROOT, 'src', 'renderer', 'assets', 'ai-qwen.png'))).toBe(true);
    expect(fs.existsSync(path.join(ROOT, 'src', 'renderer', 'assets', 'ai-chatgpt.svg'))).toBe(true);
    expect(fs.existsSync(path.join(ROOT, 'src', 'renderer', 'assets', 'ai-yuanbao.png'))).toBe(true);
  });

  it('AI-2 非法 id 回退默认，大小写不敏感', () => {
    expect(ai.normalizeAiId('')).toBe('deepseek');
    expect(ai.normalizeAiId('ChatGPT')).toBe('chatgpt');
    expect(ai.normalizeAiId('DeepSeek')).toBe('deepseek');
    expect(ai.normalizeAiId('DOUBAO')).toBe('doubao');
    expect(ai.normalizeAiId('QWEN')).toBe('qwen');
    expect(ai.normalizeAiId('YuanBao')).toBe('yuanbao');
    expect(ai.getAiProvider('kimi')).toBeNull();
  });

  it('AI-2b 只有带回复协议的聊天页可获得页内 agent 控件', () => {
    expect(ai.getAgentProviderForUrl('https://www.doubao.com/chat/38461267546740482')?.id).toBe('doubao');
    expect(ai.getAgentProviderForUrl('https://www.doubao.com/chat/')?.id).toBe('doubao');
    expect(ai.getAgentProviderForUrl('https://www.doubao.com/chat')?.id).toBe('doubao');
    expect(ai.getAgentProviderForUrl('https://chat.deepseek.com/')?.id).toBe('deepseek');
    expect(ai.getAgentProviderForUrl('https://chat.deepseek.com/a/chat/s/abc')?.id).toBe('deepseek');
    expect(ai.getAgentProviderForUrl('https://chat.deepseek.com/sign_in')).toBeNull();
    expect(ai.getAgentProviderForUrl('https://example.com/chat/')).toBeNull();
    expect(ai.getAgentProviderForUrl('https://www.doubao.com/')).toBeNull();
    expect(ai.isProviderChatUrl('https://www.doubao.com/chat/abc', ai.getAiProvider('doubao'))).toBe(true);
    expect(ai.isProviderChatUrl('https://www.doubao.com.evil.test/chat/abc', ai.getAiProvider('doubao'))).toBe(false);
    const qw = ai.getAiProvider('qwen');
    expect(ai.isProviderChatUrl('https://www.qianwen.com/', qw)).toBe(true);
    expect(ai.isProviderChatUrl('https://www.qianwen.com/chat', qw)).toBe(true);
    expect(ai.isProviderChatUrl('https://www.qianwen.com/chat/', qw)).toBe(true);
    expect(ai.isProviderChatUrl('https://www.qianwen.com/chat/a92e39d0', qw)).toBe(true);
    expect(ai.isProviderChatUrl('https://www.qianwen.com/login', qw)).toBe(false);
    expect(ai.isProviderChatUrl('https://www.qianwen.com.evil.test/', qw)).toBe(false);
    expect(ai.getAgentProviderForUrl('https://www.qianwen.com/')?.id).toBe('qwen');
    expect(ai.getAgentProviderForUrl('https://www.qianwen.com/chat')?.id).toBe('qwen');
    expect(ai.getAgentProviderForUrl('https://www.qianwen.com/chat/a92e39d0')?.id).toBe('qwen');
    expect(ai.getAgentProviderForUrl('https://www.qianwen.com/login')).toBeNull();
    expect(ai.getAgentProviderForUrl('https://chatgpt.com/')?.id).toBe('chatgpt');
    expect(ai.getAgentProviderForUrl('https://chatgpt.com/uc/6b29456b-7b88-83ea-8fd0-4537ecf559da')?.id).toBe('chatgpt');
    expect(ai.getAgentProviderForUrl('https://chatgpt.com/c/abc')?.id).toBe('chatgpt');
    expect(ai.getAgentProviderForUrl('https://chatgpt.com/share/abc')).toBeNull();
    expect(ai.getAgentProviderForUrl('https://chatgpt.com.evil.test/')).toBeNull();
    expect(ai.getAgentProviderForUrl('https://chatgpt.com/auth/login')).toBeNull();
    expect(ai.getAgentProviderForUrl('https://yuanbao.tencent.com/chat/')?.id).toBe('yuanbao');
    expect(ai.getAgentProviderForUrl('https://yuanbao.tencent.com/chat')?.id).toBe('yuanbao');
    expect(ai.getAgentProviderForUrl('https://yuanbao.tencent.com/chat/naQivTmsDa')?.id).toBe('yuanbao');
    expect(ai.getAgentProviderForUrl('https://yuanbao.tencent.com/chat/naQivTmsDa/0TDrBD9SXD6')?.id).toBe('yuanbao');
    expect(ai.getAgentProviderForUrl('https://yuanbao.tencent.com/chat/naQivTmsDa?yb_channel=3003')?.id).toBe('yuanbao');
    expect(ai.getAgentProviderForUrl('https://yuanbao.tencent.com/login')).toBeNull();
    expect(ai.getAgentProviderForUrl('https://yuanbao.tencent.com.evil.test/chat/')).toBeNull();
  });
});

describe('默认平台持久化', () => {
  it('AI-3 切换默认写入磁盘，重启后恢复；非法 id 不覆盖已有默认', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-store-'));
    try {
      const file = path.join(dir, 'ai_default.json');
      const s1 = createAiStore(file);
      expect(s1.getDefault()).toBe('deepseek');
      expect(s1.setDefault('doubao')).toBe('doubao');
      expect(JSON.parse(fs.readFileSync(file, 'utf8')).default).toBe('doubao');

      const s2 = createAiStore(file);
      expect(s2.getDefault()).toBe('doubao');
      expect(s2.setDefault('not-a-provider')).toBe('doubao');
      expect(s2.getDefault()).toBe('doubao');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('AI-4 文件缺失或损坏时退回 DeepSeek', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-store-'));
    try {
      const file = path.join(dir, 'ai_default.json');
      expect(createAiStore(file).getDefault()).toBe('deepseek');
      fs.writeFileSync(file, '{bad json', 'utf8');
      expect(createAiStore(file).getDefault()).toBe('deepseek');
      fs.writeFileSync(file, JSON.stringify({ default: 'unknown' }), 'utf8');
      expect(createAiStore(file).getDefault()).toBe('deepseek');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('页面注入脚本', () => {
  it('AI-5 textarea 填值后等按钮可用再点击（幂等，不重复填）', () => {
    const dom = new JSDOM(
      '<textarea id="chat-input"></textarea><button id="flow-end-msg-send" disabled aria-disabled="true">发送</button>',
      { url: 'https://www.doubao.com/chat/', runScripts: 'dangerously' }
    );
    const { window } = dom;
    const ta = window.document.querySelector('textarea');
    const btn = window.document.querySelector('button');
    patchRect(ta);
    patchRect(btn);
    const script = ai.buildAutoSendScript('doubao', '你好，帮我总结一下');

    const r1 = window.eval(script);
    expect(r1).toBe('filled');
    expect(ta.value).toBe('你好，帮我总结一下');

    let clicked = 0;
    btn.addEventListener('click', () => { clicked++; });
    expect(window.eval(script)).toBe('filled'); // 按钮仍禁用：继续等

    btn.disabled = false;
    btn.setAttribute('aria-disabled', 'false');
    expect(window.eval(script)).toBe('filled'); // 刚启用先稳定一下
    expect(clicked).toBe(0);
    const key = 'doubao\u0000你好，帮我总结一下';
    window.__aiBrowserAsk[key].armedAt = Date.now() - 500;
    // 返回按钮中心坐标，由主进程发可信鼠标点击，不在页面内 element.click()
    expect(window.eval(script)).toBe('click:50,15');
    expect(clicked).toBe(0);
    expect(ta.value).toBe('你好，帮我总结一下'); // 没有二次填值
  });

  it('AI-5b 页面清空编辑器后，相同提示词再次注入会重新填值', () => {
    const dom = new JSDOM(
      '<textarea id="chat-input"></textarea><button id="flow-end-msg-send">发送</button>',
      { url: 'https://www.doubao.com/chat/', runScripts: 'dangerously' }
    );
    const { window } = dom;
    const ta = window.document.querySelector('textarea');
    const btn = window.document.querySelector('button');
    patchRect(ta);
    patchRect(btn);
    const script = ai.buildAutoSendScript('doubao', '同一段提示词');
    expect(window.eval(script)).toBe('filled');
    expect(ta.value).toBe('同一段提示词');
    const key = 'doubao\u0000同一段提示词';
    window.__aiBrowserAsk[key].armedAt = Date.now() - 500;
    expect(window.eval(script)).toBe('click:50,15');

    // 站点发送后会清空编辑器；旧缓存条目不代表编辑器里还有那段话。
    ta.value = '';
    expect(window.eval(script)).toBe('filled');
    expect(ta.value).toBe('同一段提示词');
  });

  it('AI-6 contenteditable（ProseMirror 类）优先页内插入；不支持 execCommand 时交主进程可信输入', () => {
    const dom = new JSDOM(
      '<div contenteditable="true" class="ProseMirror"><p><br></p></div>',
      { url: 'https://www.doubao.com/chat/', runScripts: 'dangerously' }
    );
    const { window } = dom;
    const ed = window.document.querySelector('[contenteditable="true"]');
    patchRect(ed);
    window.document.execCommand = (cmd, ui, val) => { ed.textContent = val; return true; };
    expect(window.eval(ai.buildAutoSendScript('doubao', '写一段介绍'))).toBe('filled');
    expect(ed.innerHTML).toContain('写一段介绍');

    const dom2 = new JSDOM(
      '<div contenteditable="true" class="ProseMirror"><p><br></p></div>',
      { url: 'https://www.doubao.com/chat/', runScripts: 'dangerously' }
    );
    const ed2 = dom2.window.document.querySelector('[contenteditable="true"]');
    patchRect(ed2);
    dom2.window.document.execCommand = () => false;
    expect(dom2.window.eval(ai.buildAutoSendScript('doubao', '写一段介绍'))).toBe('need_type');
  });

  it('AI-6b 千问 Slate：普通登录入口不拦、占位符不算内容、可信输入后按通用流程发送', () => {
    const dom = new JSDOM(
      '<div role="textbox" contenteditable="true"><p><span data-slate-placeholder="true" contenteditable="false">向千问提问</span></p></div>' +
      '<button class="sidebar-login">登录</button><button aria-label="发送消息" disabled></button>',
      { url: 'https://www.qianwen.com/', runScripts: 'dangerously' }
    );
    const { window } = dom;
    const ed = window.document.querySelector('[role="textbox"]');
    const login = window.document.querySelector('.sidebar-login');
    const send = window.document.querySelector('button[aria-label="发送消息"]');
    patchRect(ed); patchRect(login); patchRect(send);
    let logins = 0;
    login.addEventListener('click', () => { logins++; });
    let execs = 0;
    window.document.execCommand = () => { execs++; return true; };
    const script = ai.buildAutoSendScript('qwen', '写一段介绍');
    expect(window.eval(script)).toBe('need_type');
    expect(execs).toBe(0);
    expect(logins).toBe(0);
    expect(ed.textContent).not.toContain('写一段介绍');

    // 主进程可信输入后，Slate 丢掉了 contenteditable=false 的占位符子树。
    ed.innerHTML = '<p><span>写一段介绍</span></p>';
    send.disabled = false;
    expect(window.eval(script)).toBe('filled');
    const state = window.__aiBrowserAsk['qwen\u0000写一段介绍'];
    expect(state).toBeTruthy();
    expect(window.eval(script)).toBe('filled');
    state.armedAt = Date.now() - 500;
    expect(window.eval(script)).toBe('click:50,15');

    const placeholderOnly = new JSDOM(
      '<div role="textbox" contenteditable="true"><span contenteditable="false">向千问提问</span></div>',
      { url: 'https://www.qianwen.com/', runScripts: 'dangerously' }
    );
    patchRect(placeholderOnly.window.document.querySelector('[role="textbox"]'));
    expect(placeholderOnly.window.eval(ai.buildAutoSendScript('qwen', '向千问提问'))).toBe('need_type');
  });

  it('AI-6c 千问真的弹出扫码登录框时仍返回 login_required，不填内容', () => {
    const dom = new JSDOM(
      '<div role="textbox" contenteditable="true"><p><br></p></div>' +
      '<div role="dialog">用千问 APP 扫码登录</div>',
      { url: 'https://www.qianwen.com/', runScripts: 'dangerously' }
    );
    const { window } = dom;
    const ed = window.document.querySelector('[role="textbox"]');
    const dialog = window.document.querySelector('[role="dialog"]');
    patchRect(ed); patchRect(dialog);
    Object.defineProperty(dialog, 'innerText', { value: '用千问 APP 扫码登录', configurable: true });
    expect(window.eval(ai.buildAutoSendScript('qwen', '写一段介绍'))).toBe('login_required');
    expect(ed.textContent).toBe('');
  });

  it('AI-6d ChatGPT 匿名入口：顶部「登录」按钮不拦；React textarea 必须主进程可信输入后才发送', () => {
    const dom = new JSDOM(
      '<header><span></span><div><button>登录</button><button>免费注册</button></div></header>' +
      '<textarea id="mobile-composer-prompt" data-mobile-composer-prompt aria-label="与 ChatGPT 聊天" placeholder="询问 ChatGPT"></textarea>' +
      '<button data-composer-submit aria-label="发送消息"></button>',
      { url: 'https://chatgpt.com/', runScripts: 'dangerously' }
    );
    const { window } = dom;
    const doc = window.document;
    const ta = doc.querySelector('#mobile-composer-prompt');
    const login = doc.querySelector('header button');
    const send = doc.querySelector('[data-composer-submit]');
    patchRect(ta); patchRect(login); patchRect(send);
    let logins = 0;
    login.addEventListener('click', () => { logins++; });
    const script = ai.buildAutoSendScript('chatgpt', 'Hello ChatGPT');
    expect(window.eval(script)).toBe('need_type');
    expect(ta.value).toBe('');
    expect(logins).toBe(0);
    expect(doc.activeElement).toBe(ta);

    // 主进程收到 need_type 后 insertText；页面消费可信文本后再次探测。
    ta.value = 'Hello ChatGPT';
    ta.dispatchEvent(new window.Event('input', { bubbles: true }));
    expect(window.eval(script)).toBe('filled');
    expect(ta.value).toBe('Hello ChatGPT');
    expect(doc.activeElement).not.toBe(ta);
    const state = window.__aiBrowserAsk['chatgpt\u0000Hello ChatGPT'];
    expect(state).toBeTruthy();
    expect(window.eval(script)).toBe('filled');
    state.armedAt = Date.now() - 500;
    expect(window.eval(script)).toBe('click:50,15');
    expect(logins).toBe(0);
  });


  it('AI-6e ChatGPT 登录态 contenteditable：可信输入后由「发送」按钮发送', () => {
    const dom = new JSDOM(
      '<header><div data-app-shell-header-slot="start"></div><div data-app-shell-main-titlebar="true"></div></header>' +
      '<div contenteditable="true" role="textbox" aria-label="询问 ChatGPT" data-composer-markdown class="ProseMirror"><p><br></p></div>' +
      '<button aria-label="发送" disabled></button>',
      { url: 'https://chatgpt.com/', runScripts: 'dangerously' }
    );
    const { window } = dom;
    const doc = window.document;
    const ed = doc.querySelector('[contenteditable="true"]');
    const send = doc.querySelector('button[aria-label="发送"]');
    patchRect(ed); patchRect(send);
    const script = ai.buildAutoSendScript('chatgpt', '登录态命令');
    expect(window.eval(script)).toBe('need_type');
    expect(ed.textContent.trim()).toBe('');
    ed.innerHTML = '<p>登录态命令</p>';
    send.disabled = false;
    expect(window.eval(script)).toBe('filled');
    const state = window.__aiBrowserAsk['chatgpt\u0000登录态命令'];
    expect(state).toBeTruthy();
    expect(window.eval(script)).toBe('filled');
    state.armedAt = Date.now() - 500;
    expect(window.eval(script)).toBe('click:50,15');
  });

  it('AI-6f contenteditable 可信输入后按空白归一比较，不能把换行差异当成没填', () => {
    const dom = new JSDOM(
      '<div contenteditable="true" role="textbox" aria-label="询问 ChatGPT" data-composer-markdown class="ProseMirror"><p><br></p></div>' +
      '<button aria-label="发送" disabled></button>',
      { url: 'https://chatgpt.com/', runScripts: 'dangerously' }
    );
    const { window } = dom;
    const doc = window.document;
    const ed = doc.querySelector('[contenteditable="true"]');
    const send = doc.querySelector('button[aria-label="发送"]');
    patchRect(ed); patchRect(send);
    const prompt = '第一行\n\n"ok": true\n最后';
    const script = ai.buildAutoSendScript('chatgpt', prompt);
    expect(window.eval(script)).toBe('need_type');
    // ProseMirror 按块渲染后 textContent 不再带原样的换行，但语义上已经填好。
    ed.innerHTML = '<p>第一行</p><p>"ok": true</p><p>最后</p>';
    send.disabled = false;
    expect(window.eval(script)).toBe('filled');
    expect(window.__aiBrowserAsk['chatgpt\u0000' + prompt]).toBeTruthy();
  });

  it('AI-6h ChatGPT 上下文窗口满弹窗：识别「新聊天」并从发送后探测进入恢复流程', () => {
    const dom = new JSDOM(
      '<aside role="status"><div><h3>上下文窗口已达上限</h3><div>开启新聊天，并带入自动生成的当前对话摘要；或升级套餐，继续当前对话</div></div>' +
      '<div><button id="new">新聊天</button><button>领取免费优惠</button></div></aside>' +
      '<div contenteditable="true" role="textbox" aria-label="询问 ChatGPT" class="ProseMirror"><p>旧会话待发命令</p></div>' +
      '<button aria-label="发送"></button>',
      { url: 'https://chatgpt.com/c/old', runScripts: 'dangerously' }
    );
    const { window } = dom;
    const doc = window.document;
    const btn = doc.querySelector('#new');
    const ed = doc.querySelector('[contenteditable="true"]');
    patchRect(btn); patchRect(ed);
    expect(window.eval(ai.buildAutoSendScript('chatgpt', '旧会话待发命令', { probeOnly: true }))).toBe('new_chat:50,15');
    expect(window.eval(ai.buildAutoSendScript('chatgpt', '旧会话待发命令'))).toBe('new_chat:50,15');
  });

  it('AI-6i ChatGPT 普通侧栏「新聊天」按钮不触发上下文满续接', () => {
    const dom = new JSDOM(
      '<aside><button>新聊天</button></aside>' +
      '<div contenteditable="true" role="textbox" aria-label="询问 ChatGPT" class="ProseMirror"><p><br></p></div>',
      { url: 'https://chatgpt.com/c/old', runScripts: 'dangerously' }
    );
    const { window } = dom;
    const btn = window.document.querySelector('button');
    const ed = window.document.querySelector('[contenteditable="true"]');
    patchRect(btn); patchRect(ed);
    expect(window.eval(ai.buildAutoSendScript('chatgpt', '继续'))).toBe('need_type');
  });

  it('AI-6i2 ChatGPT 对话正文里提到 context window full 时，不能把外层「新聊天」当弹窗', () => {
    const dom = new JSDOM(
      '<aside><button id="side">新聊天</button></aside>' +
      '<main><article>用户问：为什么 context window full 会出现？</article>' +
      '<button id="other">新聊天</button></main>' +
      '<div contenteditable="true" role="textbox" aria-label="询问 ChatGPT" class="ProseMirror"><p><br></p></div>',
      { url: 'https://chatgpt.com/c/old', runScripts: 'dangerously' }
    );
    const { window } = dom;
    const doc = window.document;
    for (const el of doc.querySelectorAll('button')) patchRect(el);
    patchRect(doc.querySelector('[contenteditable="true"]'));
    expect(window.eval(ai.buildAutoSendScript('chatgpt', '继续'))).toBe('need_type');
  });

  it('AI-6j ChatGPT 自动摘要草稿：追加输入保留摘要，probeOnly 区分布局状态', () => {
    const dom = new JSDOM(
      '<div contenteditable="true" role="textbox" aria-label="询问 ChatGPT" class="ProseMirror"><p>此前对话摘要</p></div>' +
      '<button aria-label="发送" disabled></button>',
      { url: 'https://chatgpt.com/c/new', runScripts: 'dangerously' }
    );
    const { window } = dom;
    const doc = window.document;
    const ed = doc.querySelector('[contenteditable="true"]');
    const send = doc.querySelector('button');
    patchRect(ed); patchRect(send);
    const prompt = '工具结果';
    expect(window.eval(ai.buildAutoSendScript('chatgpt', prompt, { append: true, probeOnly: true }))).toBe('other');
    expect(window.eval(ai.buildAutoSendScript('chatgpt', prompt, { append: true }))).toBe('need_type_append');
    // 可信输入在摘要末尾追加了待发文本。
    ed.innerHTML = '<p>此前对话摘要</p><p>工具结果</p>';
    send.disabled = false;
    expect(window.eval(ai.buildAutoSendScript('chatgpt', prompt, { append: true, probeOnly: true }))).toBe('filled');
    expect(window.eval(ai.buildAutoSendScript('chatgpt', prompt, { append: true }))).toBe('filled');
    ed.innerHTML = '<p><br></p>';
    expect(window.eval(ai.buildAutoSendScript('chatgpt', prompt, { append: true, probeOnly: true }))).toBe('empty');
  });

  it('AI-6g 元宝：Quill 走可信输入，只按 #yuanbao-send-btn 的坐标点击发送', () => {
    const dom = new JSDOM(
      '<div id="searchbar-editor"><div class="ql-editor" contenteditable="true"></div></div>' +
        '<div id="yuanbao-send-btn" aria-label="发送">发送</div>',
      { url: 'https://yuanbao.tencent.com/chat/naQivTmsDa', runScripts: 'dangerously' }
    );
    const { window } = dom;
    const ed = window.document.querySelector('.ql-editor');
    const btn = window.document.querySelector('#yuanbao-send-btn');
    patchRect(ed);
    patchRect(btn);
    const script = ai.buildAutoSendScript('yuanbao', '只说收到');

    expect(window.eval(script)).toBe('need_type');
    ed.textContent = '只说收到';
    expect(window.eval(script)).toBe('filled');
    const key = 'yuanbao\u0000只说收到';
    window.__aiBrowserAsk[key].armedAt = Date.now() - 500;
    expect(window.eval(script)).toBe('click:50,15');
    expect(window.document.querySelector('.ql-editor').textContent).toBe('只说收到');
  });

  it('AI-7 登录页返回 login_required', () => {
    const dom = new JSDOM('<input type="password"><button>登录</button>', {
      url: 'https://chat.deepseek.com/sign_in',
      runScripts: 'dangerously',
    });
    const { window } = dom;
    patchRect(window.document.querySelector('input'));
    expect(window.eval(ai.buildAutoSendScript('deepseek', '你好'))).toBe('login_required');

    const dom2 = new JSDOM('<div>请登录</div>', { url: 'https://chat.deepseek.com/sign_in', runScripts: 'dangerously' });
    expect(dom2.window.eval(ai.buildAutoSendScript('deepseek', '你好'))).toBe('login_required');
  });

  it('AI-15 豆包未登录：识别登录入口并点开扫码登录框，返回 login_required 且不填内容', () => {
    const dom = new JSDOM(
      '<textarea placeholder="发消息..."></textarea>' +
      '<button class="dbd-button login-btn-header-CTKsn1">登录</button><div class="qrcode-DeN5Ny"></div>',
      { url: 'https://www.doubao.com/chat/', runScripts: 'dangerously' }
    );
    const { window } = dom;
    const ta = window.document.querySelector('textarea');
    const btn = window.document.querySelector('button');
    const qr = window.document.querySelector('.qrcode-DeN5Ny');
    patchRect(ta);
    patchRect(btn);
    let clicked = 0;
    btn.addEventListener('click', () => { clicked++; });
    const script = ai.buildAutoSendScript('doubao', '你好');
    expect(window.eval(script)).toBe('login_required');
    expect(clicked).toBe(1);
    expect(ta.value).toBe(''); // 未登录不能先把内容填进去再让发送失败

    // 登录扫码框已经打开时不重复点按钮
    patchRect(qr);
    expect(window.eval(script)).toBe('login_required');
    expect(clicked).toBe(1);

    // 类名变了也能靠文本「登录」兜底识别
    const dom2 = new JSDOM(
      '<textarea placeholder="发消息..."></textarea><button>登录</button>',
      { url: 'https://www.doubao.com/chat/', runScripts: 'dangerously' }
    );
    const ta2 = dom2.window.document.querySelector('textarea');
    const btn2 = dom2.window.document.querySelector('button');
    patchRect(ta2);
    patchRect(btn2);
    let clicked2 = 0;
    btn2.addEventListener('click', () => { clicked2++; });
    expect(dom2.window.eval(script)).toBe('login_required');
    expect(clicked2).toBe(1);
  });

  it('AI-16 豆包登录提示明确告知扫码，DeepSeek 提示保持原意', () => {
    expect(ai.getAiProvider('doubao').loginTip).toContain('扫码');
    expect(ai.getAiProvider('deepseek').loginTip).toContain('DeepSeek');
  });

  it('AI-18 loginOnly 模式只等登录入口：点开登录按钮，扫码框出现才返回 login_required，否则 waiting 不填内容', () => {
    const dom = new JSDOM(
      '<textarea placeholder="发消息..."></textarea><button class="login-btn-header-X">登录</button>',
      { url: 'https://www.doubao.com/chat/', runScripts: 'dangerously' }
    );
    const { window } = dom;
    const ta = window.document.querySelector('textarea');
    const btn = window.document.querySelector('button');
    patchRect(ta); patchRect(btn);
    let clicked = 0;
    btn.addEventListener('click', () => {
      clicked++;
      if (clicked === 1) return; // 首次点击页面还没挂载完，没弹出扫码框
      const qr = window.document.createElement('div');
      qr.className = 'qrcode-DeN5Ny';
      window.document.body.appendChild(qr);
      patchRect(qr);
    });
    expect(window.eval(ai.buildAutoSendScript('doubao', '内容', { loginOnly: true }))).toBe('login_clicked');
    expect(window.eval(ai.buildAutoSendScript('doubao', '内容', { loginOnly: true }))).toBe('login_required');
    expect(clicked).toBe(2);
    expect(ta.value).toBe('');
    // 扫码框已打开时不再重复点
    expect(window.eval(ai.buildAutoSendScript('doubao', '内容', { loginOnly: true }))).toBe('login_required');
    expect(clicked).toBe(2);

    const dom2 = new JSDOM('<textarea placeholder="发消息..."></textarea><div>加载中</div>', {
      url: 'https://www.doubao.com/chat/',
      runScripts: 'dangerously',
    });
    const ta2 = dom2.window.document.querySelector('textarea');
    patchRect(ta2);
    expect(dom2.window.eval(ai.buildAutoSendScript('doubao', '内容', { loginOnly: true }))).toBe('waiting');
    expect(ta2.value).toBe('');
  });

  it('AI-8 找不到输入框返回 waiting；找不到发送按钮超时后提示按回车', () => {
    const dom = new JSDOM('<div>页面加载中</div>', { url: 'https://chat.deepseek.com/', runScripts: 'dangerously' });
    expect(dom.window.eval(ai.buildAutoSendScript('deepseek', '你好'))).toBe('waiting');

    const dom2 = new JSDOM('<textarea id="chat-input"></textarea>', { url: 'https://chat.deepseek.com/', runScripts: 'dangerously' });
    const { window } = dom2;
    const ta = window.document.querySelector('textarea');
    patchRect(ta);
    const script = ai.buildAutoSendScript('deepseek', '你好');
    expect(window.eval(script)).toBe('filled');
    // 模拟已经过了 >1.5s：直接改写填充时间戳
    const key = 'deepseek\u0000你好';
    window.__aiBrowserAsk[key].filledAt = Date.now() - 2000;
    expect(window.eval(script)).toBe('press_enter');
  });

  it('AI-21 豆包首次打开：先关闭下载权益弹窗，下一轮继续填内容发送', () => {
    const dom = new JSDOM(
      '<div role="dialog" data-slot="dialog-content">' +
        '<button type="button" aria-label="关闭"><svg></svg></button>' +
        '<div>下载电脑版 新用户领 30 天订阅权益</div>' +
        '<button type="button">立即下载</button>' +
      '</div>' +
      '<textarea placeholder="发消息..."></textarea>' +
      '<button id="flow-end-msg-send">发送</button>',
      { url: 'https://www.doubao.com/chat/', runScripts: 'dangerously' }
    );
    const { window } = dom;
    const document = window.document;
    const dialog = document.querySelector('[role="dialog"]');
    const close = dialog.querySelector('button[aria-label="关闭"]');
    const download = [...dialog.querySelectorAll('button')].find((b) => b.textContent === '立即下载');
    const ta = document.querySelector('textarea');
    const send = document.querySelector('#flow-end-msg-send');
    [dialog, close, download, ta, send].forEach((el) => patchRect(el));
    let closed = 0;
    let downloaded = 0;
    close.addEventListener('click', () => { closed++; dialog.remove(); });
    download.addEventListener('click', () => { downloaded++; });
    const script = ai.buildAutoSendScript('doubao', '你好');

    expect(window.eval(script)).toBe('dismissed');
    expect(closed).toBe(1);
    expect(downloaded).toBe(0);
    expect(ta.value).toBe('');

    expect(window.eval(script)).toBe('filled');
    expect(ta.value).toBe('你好');
    window.__aiBrowserAsk['doubao\u0000你好'].armedAt = Date.now() - 500;
    expect(window.eval(script)).toBe('click:50,15');
  });

  it('AI-22 豆包未登录预检也先关下载弹窗，再点登录入口', () => {
    const dom = new JSDOM(
      '<div role="dialog">下载电脑版 新用户领 30 天订阅权益<button aria-label="关闭"></button></div>' +
      '<textarea placeholder="发消息..."></textarea>' +
      '<button class="login-btn-header-X">登录</button>',
      { url: 'https://www.doubao.com/chat/', runScripts: 'dangerously' }
    );
    const { window } = dom;
    const document = window.document;
    const dialog = document.querySelector('[role="dialog"]');
    const close = dialog.querySelector('button');
    const login = document.querySelector('.login-btn-header-X');
    [dialog, close, login].forEach((el) => patchRect(el));
    close.addEventListener('click', () => dialog.remove());
    let loginClicks = 0;
    login.addEventListener('click', () => { loginClicks++; });
    const script = ai.buildAutoSendScript('doubao', '你好', { loginOnly: true });

    expect(window.eval(script)).toBe('dismissed');
    expect(loginClicks).toBe(0);
    expect(window.eval(script)).toBe('login_clicked');
    expect(loginClicks).toBe(1);
  });

  it('AI-23 不误关原本的扫码登录弹窗', () => {
    const dom = new JSDOM(
      '<div role="dialog">扫码登录<div class="qrcode-X"></div><button aria-label="关闭"></button></div>' +
      '<textarea placeholder="发消息..."></textarea>',
      { url: 'https://www.doubao.com/chat/', runScripts: 'dangerously' }
    );
    const { window } = dom;
    const dialog = window.document.querySelector('[role="dialog"]');
    const close = dialog.querySelector('button');
    const qr = dialog.querySelector('.qrcode-X');
    patchRect(dialog);
    patchRect(close);
    patchRect(qr);
    let closed = 0;
    close.addEventListener('click', () => { closed++; });

    expect(window.eval(ai.buildAutoSendScript('doubao', '你好'))).toBe('login_required');
    expect(closed).toBe(0);
  });

  it('AI-28 loginProbeOnly 只等扫码框，不重复点击尚未响应的登录入口', () => {
    const dom = new JSDOM(
      '<textarea placeholder="发消息..."></textarea><button class="login-btn-header-X">登录</button>',
      { url: 'https://www.doubao.com/chat/', runScripts: 'dangerously' }
    );
    const { window } = dom;
    const ta = window.document.querySelector('textarea');
    const btn = window.document.querySelector('button');
    patchRect(ta); patchRect(btn);
    let clicks = 0;
    btn.addEventListener('click', () => { clicks++; });
    expect(window.eval(ai.buildAutoSendScript('doubao', '', { loginOnly: true }))).toBe('login_clicked');
    expect(window.eval(ai.buildAutoSendScript('doubao', '', {
      loginOnly: true, loginProbeOnly: true,
    }))).toBe('waiting');
    expect(clicks).toBe(1);
    expect(ta.value).toBe('');
  });

  it('AI-29 填充缓存只保留当前提示词，不在页面全局累积整段会话文本', () => {
    const dom = new JSDOM('<textarea placeholder="发消息..."></textarea>', {
      url: 'https://www.doubao.com/chat/', runScripts: 'dangerously',
    });
    const { window } = dom;
    patchRect(window.document.querySelector('textarea'));
    expect(window.eval(ai.buildAutoSendScript('doubao', '第一段'))).toBe('filled');
    expect(Object.keys(window.__aiBrowserAsk)).toEqual(['doubao\u0000第一段']);
    expect(window.eval(ai.buildAutoSendScript('doubao', '第二段'))).toBe('filled');
    expect(Object.keys(window.__aiBrowserAsk)).toEqual(['doubao\u0000第二段']);
  });

});

describe('自动发送编排（askAi）', () => {
  it('AI-9 有内容：导航到聊天页，填完后用可信鼠标点击发送按钮', async () => {
    const { pageManager, calls } = makeFakePage({
      url: 'https://www.doubao.com/chat/',
      statuses: ['filled', 'click:50,60'],
    });
    const r = await askAi({
      pageManager,
      provider: mkProvider('doubao'),
      text: '  你好  ',
      wait: async () => {},
    });
    expect(r).toEqual({ ok: true, sent: true, via: 'button' });
    expect(calls.navigate).toEqual([['https://www.doubao.com/chat/', 1]]);
    expect(calls.eval.length).toBe(2);
    expect(calls.eval[0]).toContain('你好');
    // 自动回填绝不能调用 webContents.focus()（它会把窗口抢到前台）。
    expect(calls.focus).toBe(0);
    expect(calls.input.map((e) => [e.type, e.x, e.y])).toEqual([
      ['mouseMove', 50, 60],
      ['mouseDown', 50, 60],
      ['mouseUp', 50, 60],
    ]);
  });

  it('AI-9b 后台自动发送复用 PageManager 的页面焦点仿真，不触碰真实窗口焦点', async () => {
    const { pageManager, calls } = makeFakePage({
      url: 'https://chat.deepseek.com/',
      statuses: ['filled', 'press_enter'],
    });
    const r = await askAi({
      pageManager,
      provider: mkProvider('deepseek'),
      text: '后台发送',
      wait: async () => {},
    });
    expect(r).toMatchObject({ ok: true, sent: true });
    expect(calls.focus).toBe(0); // 不抢用户真实焦点
    expect(calls.emulatedFocus).toEqual([1]); // 走 existing PageManager 策略
  });

  it('AI-14 富文本输入框返回 need_type 时用 webContents.insertText 可信写入并继续发送', async () => {
    const { pageManager, calls } = makeFakePage({
      url: 'https://www.doubao.com/chat/',
      statuses: ['need_type', 'filled', 'click:30,40'],
    });
    const r = await askAi({
      pageManager,
      provider: mkProvider('doubao'),
      text: '写一段介绍',
      wait: async () => {},
    });
    expect(r).toEqual({ ok: true, sent: true, via: 'button' });
    expect(calls.typed).toEqual(['写一段介绍']);
    expect(calls.input.some((e) => e.type === 'mouseDown' && e.x === 30 && e.y === 40)).toBe(true);
  });

  it('AI-10 找不到发送按钮时用回车发送', async () => {
    const { pageManager, calls } = makeFakePage({
      url: 'https://chat.deepseek.com/',
      statuses: ['filled', 'press_enter'],
    });
    const r = await askAi({
      pageManager,
      provider: mkProvider('deepseek'),
      text: '解释一下这段代码',
      wait: async () => {},
    });
    expect(r).toEqual({ ok: true, sent: true, via: 'enter' });
    expect(calls.input.map((e) => e.type)).toEqual(['keyDown', 'char', 'keyUp']);
    expect(calls.input.every((e) => e.keyCode === 'Enter')).toBe(true);
  });

  it('AI-11 已登录且输入为空：只打开 AI 聊天页，不发送也不注入发送脚本', async () => {
    const { pageManager, calls } = makeFakePage({
      url: 'https://chat.deepseek.com/',
      statuses: ['waiting'],
      cookies: [{ name: 'sessionid', value: 'abc' }],
    });
    const r = await askAi({
      pageManager,
      provider: mkProvider('deepseek'),
      text: '   ',
      wait: async () => {},
    });
    expect(r).toEqual({ ok: true });
    expect(calls.navigate).toEqual([['https://chat.deepseek.com/', 1]]);
    expect(calls.eval).toEqual([]);
  });

  it('AI-12 需要登录时通知用户并停止', async () => {
    const { pageManager, calls } = makeFakePage({
      url: 'https://chat.deepseek.com/sign_in',
      statuses: ['login_required'],
    });
    const notes = [];
    const r = await askAi({
      pageManager,
      provider: mkProvider('deepseek'),
      text: '你好',
      notify: (m) => notes.push(m),
      wait: async () => {},
    });
    expect(r).toEqual({ ok: false, error: 'login_required' });
    expect(notes.join('')).toContain('DeepSeek');
    expect(notes.join('')).toContain('登录');
    expect(calls.input).toEqual([]);
  });

  it('AI-17 豆包未登录时停止发送并提示扫码登录', async () => {
    const { pageManager, calls } = makeFakePage({
      url: 'https://www.doubao.com/chat/',
      statuses: ['login_required'],
    });
    const notes = [];
    const r = await askAi({
      pageManager,
      provider: mkProvider('doubao'),
      text: '你好',
      notify: (m) => notes.push(m),
      wait: async () => {},
    });
    expect(r).toEqual({ ok: false, error: 'login_required' });
    expect(notes.join('')).toContain('豆包');
    expect(notes.join('')).toContain('扫码');
    expect(calls.typed).toEqual([]);
    expect(calls.input).toEqual([]);
  });

  it('AI-19 豆包 cookie 无登录态：只轮询登录入口并提示扫码，不填内容不发送', async () => {
    const { pageManager, calls } = makeFakePage({
      url: 'https://www.doubao.com/chat/',
      statuses: ['waiting', 'login_clicked', 'login_required'],
      cookies: [{ name: 'i18next', value: 'zh' }],
    });
    const notes = [];
    const r = await askAi({
      pageManager,
      provider: mkProvider('doubao'),
      text: '你好',
      notify: (m) => notes.push(m),
      wait: async () => {},
    });
    expect(r).toEqual({ ok: false, error: 'login_required' });
    expect(calls.navigate).toEqual([]); // 已在豆包聊天页，重载会把登录弹窗冲掉
    expect(calls.eval.length).toBe(3);
    expect(calls.eval.every((js) => js.includes('"loginOnly":true'))).toBe(true);
    expect(calls.typed).toEqual([]);
    expect(calls.input).toEqual([]);
    expect(notes.join('')).toContain('扫码');
  });

  it('AI-20 豆包已有登录 cookie：正常填内容并点击发送', async () => {
    const { pageManager, calls } = makeFakePage({
      url: 'https://www.doubao.com/chat/',
      statuses: ['filled', 'click:50,60'],
      cookies: [{ name: 'sessionid', value: 'abc' }],
    });
    const r = await askAi({
      pageManager,
      provider: mkProvider('doubao'),
      text: '你好',
      wait: async () => {},
    });
    expect(r).toEqual({ ok: true, sent: true, via: 'button' });
    expect(calls.eval.some((js) => js.includes('"loginOnly":true'))).toBe(false);
    expect(calls.input.some((e) => e.type === 'mouseDown')).toBe(true);
  });

  it('AI-24 遇到关闭下载权益弹窗的状态后继续等待，不把 dismissed 当发送成功', async () => {
    const { pageManager, calls } = makeFakePage({
      url: 'https://www.doubao.com/chat/',
      statuses: ['dismissed', 'filled', 'click:50,60'],
      cookies: [{ name: 'sessionid', value: 'abc' }],
    });
    const r = await askAi({
      pageManager,
      provider: mkProvider('doubao'),
      text: '你好',
      wait: async () => {},
    });
    expect(r).toEqual({ ok: true, sent: true, via: 'button' });
    expect(calls.eval.length).toBe(3);
    expect(calls.input.some((e) => e.type === 'mouseDown' && e.x === 50 && e.y === 60)).toBe(true);
  });

  it('AI-25 迟到下载广告由页面观察器关闭，不依赖主进程固定等待', async () => {
    const dom = new JSDOM('<textarea placeholder="发消息..."></textarea>', {
      url: 'https://www.doubao.com/chat/',
      runScripts: 'dangerously',
      pretendToBeVisual: true,
    });
    const { window } = dom;
    const ta = window.document.querySelector('textarea');
    patchRect(ta);
    expect(window.eval(ai.buildAutoSendScript('doubao', '你好'))).toBe('filled');

    const dialog = window.document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.innerHTML = '下载电脑版 新用户领 30 天订阅权益 <button aria-label="关闭">关闭</button>';
    const close = dialog.querySelector('button');
    patchRect(dialog);
    patchRect(close);
    let closed = 0;
    close.addEventListener('click', () => { closed++; dialog.remove(); });
    window.document.body.appendChild(dialog);
    await new Promise((resolve) => window.setTimeout(resolve, 220));

    expect(closed).toBe(1);
    expect(window.document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('AI-26 地址栏为空时打开豆包也必须过登录门禁：点登录入口并提示，不发送', async () => {
    const { pageManager, calls } = makeFakePage({
      url: 'https://www.doubao.com/chat/',
      statuses: ['login_clicked', 'login_required'],
      cookies: [{ name: 'i18next', value: 'zh' }],
    });
    const notes = [];
    const r = await askAi({
      pageManager,
      provider: mkProvider('doubao'),
      text: '   ',
      notify: (m) => notes.push(m),
      wait: async () => {},
    });
    expect(r).toEqual({ ok: false, error: 'login_required' });
    expect(calls.eval.length).toBe(2);
    expect(calls.eval.every((js) => js.includes('"loginOnly":true'))).toBe(true);
    expect(calls.typed).toEqual([]);
    expect(calls.input).toEqual([]);
    expect(notes.join('')).toContain('扫码');
  });

  it('AI-27 已在未登录的豆包聊天页：不重复 reload，直接复用页面做登录门禁', async () => {
    const { pageManager, calls } = makeFakePage({
      url: 'https://www.doubao.com/chat/abc',
      statuses: ['login_required'],
      cookies: [{ name: 'i18next', value: 'zh' }],
    });
    const notes = [];
    const r = await askAi({
      pageManager,
      provider: mkProvider('doubao'),
      text: '',
      notify: (m) => notes.push(m),
      wait: async () => {},
    });
    expect(r).toEqual({ ok: false, error: 'login_required' });
    expect(calls.navigate).toEqual([]);
    expect(calls.eval.length).toBe(1);
    expect(calls.eval[0]).toContain('"loginOnly":true');
    expect(notes.join('')).toContain('扫码');
  });

  it('AI-13 导航失败时告知用户；超时后报错不静默', async () => {
    const { pageManager } = makeFakePage({ url: '', statuses: ['waiting'] });
    pageManager.navigate = async () => ({ ok: false, error: 'ERR_NAME_NOT_RESOLVED' });
    const notes = [];
    const r1 = await askAi({
      pageManager,
      provider: mkProvider('deepseek'),
      text: '你好',
      notify: (m) => notes.push(m),
    });
    expect(r1.ok).toBe(false);
    expect(notes.join('')).toContain('打开 DeepSeek 失败');

    const { pageManager: pm2 } = makeFakePage({ url: 'https://chat.deepseek.com/', statuses: ['waiting'] });
    const notes2 = [];
    const r2 = await askAi({
      pageManager: pm2,
      provider: mkProvider('deepseek'),
      text: '你好',
      notify: (m) => notes2.push(m),
      timeoutMs: 20,
      pollMs: 2,
      wait: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 2))),
    });
    expect(r2).toEqual({ ok: false, error: 'timeout' });
    expect(notes2.join('')).toContain('没有找到输入框');
  });

  it('AI-30 自动发送走 PageManager 共享 CDP；CDP 失败才退回 Electron 输入事件', async () => {
    for (const statuses of [
      ['filled', 'click:50,60'],
      ['filled', 'press_enter'],
    ]) {
      const { pageManager, calls } = makeFakePage({
        url: 'https://www.doubao.com/chat/', statuses,
      });
      const sentCommands = [];
      pageManager.sendCdpInput = async (tabId, commands) => {
        sentCommands.push({ tabId, commands });
        return { ok: true };
      };
      const r = await sendAiPrompt({
        pageManager, provider: mkProvider('doubao'), tabId: 1, text: '你好', wait: async () => {},
      });
      expect(r).toMatchObject({ ok: true, sent: true });
      expect(sentCommands).toHaveLength(1);
      expect(sentCommands[0].tabId).toBe(1);
      expect(sentCommands[0].commands.every((c) => c.method.startsWith('Input.'))).toBe(true);
      expect(calls.input).toHaveLength(0);
    }
  });

  it('AI-31 找不到可信输入路径时如实报 send_failed，不假装已发送', async () => {
    for (const statuses of [
      ['filled', 'click:50,60'],
      ['filled', 'press_enter'],
    ]) {
      const { pageManager, wc, calls } = makeFakePage({
        url: 'https://www.doubao.com/chat/', statuses,
      });
      wc.sendInputEvent = () => { throw new Error('input unavailable'); };
      const r = await sendAiPrompt({
        pageManager, provider: mkProvider('doubao'), tabId: 1, text: '你好', wait: async () => {},
      });
      expect(r).toEqual({ ok: false, error: 'send_failed' });
      expect(calls.input).toHaveLength(0);
    }
  });

  it('AI-32 豆包非聊天页不执行填表/发送脚本；聊天页中途离开则 navigated_away', async () => {
    const off = makeFakePage({ url: 'https://www.doubao.com/', statuses: ['filled'] });
    const rOff = await sendAiPrompt({
      pageManager: off.pageManager,
      provider: mkProvider('doubao'),
      tabId: 1,
      text: '不应写入',
      deadline: Date.now() + 30,
      pollMs: 1,
      wait: async () => {},
    });
    expect(rOff.ok).toBe(false);
    expect(rOff.error).toBe('timeout');
    expect(off.calls.eval).toHaveLength(0);
    expect(off.calls.input).toHaveLength(0);

    let current = 'https://www.doubao.com/chat/abc';
    const moved = makeFakePage({ url: current, statuses: ['filled'] });
    moved.wc.getURL = () => current;
    moved.wc.executeJavaScript = async (js) => {
      moved.calls.eval.push(js);
      current = 'https://www.doubao.com/';
      return 'filled';
    };
    const rMoved = await sendAiPrompt({
      pageManager: moved.pageManager,
      provider: mkProvider('doubao'),
      tabId: 1,
      text: '也不应写入首页',
      deadline: Date.now() + 100,
      pollMs: 1,
      wait: async () => {},
    });
    expect(rMoved).toEqual({ ok: false, error: 'navigated_away' });
    expect(moved.calls.input).toHaveLength(0);
  });

  it('AI-33 DeepSeek 的登录路由直接报 login_required，不在登录页执行填表/发送脚本', async () => {
    const { pageManager, calls } = makeFakePage({
      url: 'https://chat.deepseek.com/sign_in',
      statuses: ['filled'],
    });
    const r = await sendAiPrompt({
      pageManager,
      provider: mkProvider('deepseek'),
      tabId: 1,
      text: '你好',
      wait: async () => {},
    });
    expect(r).toEqual({ ok: false, error: 'login_required' });
    expect(calls.eval).toHaveLength(0);
    expect(calls.input).toHaveLength(0);
  });

  it('AI-34 千问未登录仍从地址栏打开并发送：可信输入后走通用按钮点击，不执行登录门禁', async () => {
    const { pageManager, calls } = makeFakePage({
      url: 'https://www.baidu.com/',
      statuses: ['need_type', 'filled', 'click:60,70'],
    });
    const notes = [];
    const r = await askAi({
      pageManager,
      provider: mkProvider('qwen'),
      text: '写一段介绍',
      notify: (m) => notes.push(m),
      wait: async () => {},
    });
    expect(r).toEqual({ ok: true, sent: true, via: 'button' });
    expect(notes).toEqual([]);
    expect(calls.navigate[0]).toEqual(['https://www.qianwen.com/', 1]);
    expect(calls.typed).toEqual(['写一段介绍']);
    expect(calls.eval.length).toBeGreaterThan(0);
    expect(calls.eval.join('\n')).toContain('"trustedInput":true');
    expect(calls.eval.join('\n')).not.toContain('"loginOnly":true');
    expect(calls.input.some((e) => e.type === 'mouseDown' && e.x === 60 && e.y === 70)).toBe(true);
  });

  it('AI-35 千问页面真的弹出登录框时停止发送并给出千问登录提示', async () => {
    const { pageManager, calls } = makeFakePage({
      url: 'https://www.baidu.com/',
      statuses: ['login_required'],
    });
    const notes = [];
    const r = await askAi({
      pageManager,
      provider: mkProvider('qwen'),
      text: '写一段介绍',
      notify: (m) => notes.push(m),
      wait: async () => {},
    });
    expect(r).toEqual({ ok: false, error: 'login_required' });
    expect(notes.join('')).toContain('千问');
    expect(notes.join('')).toContain('登录');
    expect(calls.typed).toEqual([]);
    expect(calls.input).toEqual([]);
  });

  it('AI-36 ChatGPT 未登录：从地址栏打开并发送，不走登录门禁', async () => {
    const { pageManager, calls } = makeFakePage({
      url: 'https://www.baidu.com/',
      statuses: ['need_type', 'filled', 'filled', 'click:60,70'],
    });
    const notes = [];
    const r = await askAi({
      pageManager,
      provider: mkProvider('chatgpt'),
      text: '你好 ChatGPT',
      notify: (m) => notes.push(m),
      wait: async () => {},
    });
    expect(r).toEqual({ ok: true, sent: true, via: 'button' });
    expect(notes).toEqual([]);
    expect(calls.navigate[0]).toEqual(['https://chatgpt.com/', 1]);
    expect(calls.typed).toEqual(['你好 ChatGPT']);
    expect(calls.eval.join('\n')).toContain('"loginSelectors":[]');
    expect(calls.eval.join('\n')).toContain('"trustedInput":true');
    expect(calls.eval.join('\n')).not.toContain('"loginOnly":true');
    expect(calls.input.some((e) => e.type === 'mouseDown' && e.x === 60 && e.y === 70)).toBe(true);
  });

  it('AI-36b ChatGPT 发送后弹出上下文上限：自动点新聊天并在新会话发出待发内容', async () => {
    const { pageManager, calls } = makeFakePage({
      url: 'https://chatgpt.com/c/old',
      statuses: ['filled', 'filled', 'click:60,70', 'new_chat:80,90', 'need_type', 'filled', 'filled', 'click:60,70', 'empty'],
    });
    const r = await sendAiPrompt({
      pageManager,
      tabId: 1,
      provider: mkProvider('chatgpt'),
      text: '工具结果续接',
      wait: async () => {},
      pollMs: 10,
      timeoutMs: 3000,
    });
    expect(r).toEqual({ ok: true, sent: true, via: 'button', newChat: true });
    expect(calls.typed).toEqual(['工具结果续接']);
    expect(calls.input.some((e) => e.type === 'mouseDown' && e.x === 80 && e.y === 90)).toBe(true);
    expect(calls.input.some((e) => e.type === 'mouseDown' && e.x === 60 && e.y === 70)).toBe(true);
  });

  it('AI-36c ChatGPT 上限提示晚出现：发送后探测窗口内仍能捕获并续接', async () => {
    const { pageManager, calls } = makeFakePage({
      url: 'https://chatgpt.com/c/old',
      statuses: [
        'filled', 'filled', 'click:60,70',
        'filled', 'filled', 'filled', 'new_chat:80,90',
        'need_type_append', 'filled', 'filled', 'click:60,70', 'empty',
      ],
    });
    const r = await sendAiPrompt({
      pageManager,
      tabId: 1,
      provider: mkProvider('chatgpt'),
      text: '工具结果续接',
      wait: async () => {},
      pollMs: 10,
      timeoutMs: 3000,
    });
    expect(r).toEqual({ ok: true, sent: true, via: 'button', newChat: true });
    expect(calls.typed).toEqual(['\n\n工具结果续接']);
    expect(calls.input.some((e) => e.type === 'mouseDown' && e.x === 80 && e.y === 90)).toBe(true);
  });

  it('AI-37 元宝未登录：从地址栏打开、可信输入后按 #yuanbao-send-btn 发送，不走登录门禁', async () => {
    const { pageManager, calls } = makeFakePage({
      url: 'https://www.baidu.com/',
      statuses: ['need_type', 'filled', 'filled', 'click:70,30'],
    });
    const notes = [];
    const r = await askAi({
      pageManager,
      provider: mkProvider('yuanbao'),
      text: '你好 元宝',
      notify: (m) => notes.push(m),
      wait: async () => {},
    });
    expect(r).toEqual({ ok: true, sent: true, via: 'button' });
    expect(notes).toEqual([]);
    expect(calls.navigate[0]).toEqual(['https://yuanbao.tencent.com/chat/', 1]);
    expect(calls.typed).toEqual(['你好 元宝']);
    expect(calls.eval.join('\n')).toContain('#yuanbao-send-btn');
    expect(calls.eval.join('\n')).toContain('"loginSelectors":[]');
    expect(calls.eval.join('\n')).toContain('"trustedInput":true');
    expect(calls.eval.join('\n')).not.toContain('"loginOnly":true');
    expect(calls.input.some((e) => e.type === 'mouseDown' && e.x === 70 && e.y === 30)).toBe(true);
  });
});
