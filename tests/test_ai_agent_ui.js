// tests/test_ai_agent_ui.js — 豆包标题栏里的 BFace 注入/监听入口（纯 DOM，不起 Electron）。
import { describe, it, expect } from 'vitest';
import { JSDOM } from 'jsdom';
import { createRequire } from 'node:module';

const nodeRequire = createRequire(import.meta.url);
const ui = nodeRequire('../src/preload/ai_agent_ui.cjs');

const HEADER_HTML = (
  '<div data-testid="sidebar-skills">' +
    '<button type="button" data-testid="create_conversation_button">侧栏新建</button>' +
  '</div>' +
  '<div class="h-header-height" id="chat-header">' +
    '<div class="header-left" id="header-left">' +
      '<button type="button" data-testid="siderbar_close_btn">收起侧栏</button>' +
      '<span class="contents"><button type="button" data-testid="create_conversation_button">新建</button></span>' +
    '</div>' +
    '<div class="header-center">标题</div>' +
    '<div class="header-right"></div>' +
  '</div>' +
  '<main>豆包</main>'
);

function makeIpc() {
  const listeners = new Map();
  const sent = [];
  return {
    sent,
    ipc: {
      on(channel, fn) {
        if (!listeners.has(channel)) listeners.set(channel, []);
        listeners.get(channel).push(fn);
      },
      removeListener(channel, fn) {
        const list = listeners.get(channel) || [];
        const at = list.indexOf(fn);
        if (at >= 0) list.splice(at, 1);
      },
      send(channel, payload) { sent.push({ channel, payload }); },
    },
    emit(channel, ...args) {
      for (const fn of (listeners.get(channel) || []).slice()) fn({}, ...args);
    },
  };
}

function makeUi(url = 'https://www.doubao.com/chat/conv-a') {
  const dom = new JSDOM('<body>' + HEADER_HTML + '</body>', { url, runScripts: 'dangerously' });
  const fake = makeIpc();
  const mounted = ui.createAiAgentUi({
    doc: dom.window.document,
    ipc: fake.ipc,
    providerId: 'doubao',
  });
  return { dom, fake, mounted };
}

function click(dom, el) {
  el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, composed: true }));
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(check, timeoutMs = 600) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (check()) return;
    await wait(10);
  }
  throw new Error('timeout waiting for condition');
}

function makeGeometryUi({ viewportWidth = 1264, hostLeft = 1092.28125, panelWidth = 258 } = {}) {
  const dom = new JSDOM('<body>' + HEADER_HTML + '</body>', {
    url: 'https://www.doubao.com/chat/conv-a', runScripts: 'dangerously',
  });
  const layout = { viewportWidth, hostLeft, panelWidth };
  Object.defineProperty(dom.window.document.documentElement, 'clientWidth', {
    configurable: true, get: () => layout.viewportWidth,
  });
  Object.defineProperty(dom.window, 'innerWidth', {
    configurable: true, get: () => layout.viewportWidth,
  });
  const fake = makeIpc();
  const mounted = ui.createAiAgentUi({
    doc: dom.window.document,
    ipc: fake.ipc,
    providerId: 'doubao',
  });
  const panel = mounted.elements.panel;
  // JSDOM 没有排版引擎；用真实观测到的几何模拟展开后相对触发器左对齐的原始位置。
  panel.getBoundingClientRect = () => {
    const shift = Number.parseFloat(panel.style.left) || 0;
    const left = layout.hostLeft + shift;
    return {
      x: left, y: 50, left, top: 50,
      right: left + layout.panelWidth, bottom: 150,
      width: layout.panelWidth, height: 100,
      toJSON() {},
    };
  };
  return { dom, mounted, layout };
}

function makeChipInsetUi({ viewportWidth = 1264, hostRight = 1264, hostWidth = 171.71875 } = {}) {
  const dom = new JSDOM('<body>' + HEADER_HTML + '</body>', {
    url: 'https://www.doubao.com/chat/conv-a', runScripts: 'dangerously',
  });
  const layout = { viewportWidth, hostRight, hostWidth };
  Object.defineProperty(dom.window.document.documentElement, 'clientWidth', {
    configurable: true, get: () => layout.viewportWidth,
  });
  Object.defineProperty(dom.window, 'innerWidth', {
    configurable: true, get: () => layout.viewportWidth,
  });
  const fake = makeIpc();
  const mounted = ui.createAiAgentUi({
    doc: dom.window.document,
    ipc: fake.ipc,
    providerId: 'doubao',
  });
  // JSDOM 没有排版引擎；margin-right 会把触发器左推，模拟真实 flex 布局。
  mounted.host.getBoundingClientRect = () => {
    const marginRight = Number.parseFloat(mounted.host.style.marginRight) || 0;
    const right = layout.hostRight - marginRight;
    const left = right - layout.hostWidth;
    return {
      x: left, y: 6, left, top: 6,
      right, bottom: 54, width: layout.hostWidth, height: 48,
      toJSON() {},
    };
  };
  mounted.refreshLayout();
  return { dom, mounted, layout };
}

describe('豆包标题栏内 BFace 控件', () => {
  it('UI-1 按钮挂在标题栏两个按钮右边，默认只占标题栏位置，不开浮层', () => {
    const { dom, fake, mounted } = makeUi();
    const doc = dom.window.document;
    expect(mounted).toBeTruthy();
    expect(doc.querySelectorAll('#__bface_agent_ui__')).toHaveLength(1);
    expect(mounted.host.shadowRoot).toBeNull(); // 页面脚本不能穿透控件
    expect(mounted.host.parentElement.id).toBe('chat-header');
    expect(mounted.host.previousElementSibling.id).toBe('header-left');
    expect(mounted.host.nextElementSibling.className).toBe('header-center');

    const style = mounted.shadow.querySelector('style').textContent;
    expect(style).not.toMatch(/position:\s*fixed/); // 不再悬浮挡正文
    expect(style).toContain('border: 1px solid var(--bf-line)'); // 明确是一个键，不是普通文字
    expect(style).toContain('.trigger.is-live'); // 激活态有独立样式
    expect(mounted.elements.trigger.textContent).toContain('BFace 双面');
    expect(mounted.elements.chip.textContent).toBe('未监听');
    expect(mounted.elements.panel.hidden).toBe(true);
    expect(mounted.elements.trigger.getAttribute('aria-expanded')).toBe('false');
    expect(fake.sent).toContainEqual({ channel: 'ai:agent-ui', payload: { action: 'hello' } });

    // 侧栏里的同名“新建”不会被选成锚点，标题栏仍只挂一份。
    expect(doc.querySelectorAll('#__bface_agent_ui__')).toHaveLength(1);
    expect(ui.createAiAgentUi({
      doc, ipc: fake.ipc, providerId: 'doubao',
    })).toBeNull();
    mounted.destroy();
  });

  it('UI-2 点标题栏按钮才展开；注入/开始/停止只通过主进程发意图', () => {
    const { dom, fake, mounted } = makeUi();
    expect(mounted.elements.panel.hidden).toBe(true);
    click(dom, mounted.elements.trigger);
    expect(mounted.elements.panel.hidden).toBe(false);
    expect(mounted.elements.trigger.getAttribute('aria-expanded')).toBe('true');

    click(dom, mounted.elements.inject);
    expect(fake.sent.at(-1)).toEqual({ channel: 'ai:agent-ui', payload: { action: 'inject' } });
    expect(mounted.elements.panel.hidden).toBe(false); // 点击面板内动作不会把自己关掉

    click(dom, mounted.elements.toggle);
    expect(fake.sent.at(-1)).toEqual({ channel: 'ai:agent-ui', payload: { action: 'listen_on' } });

    fake.emit('ai:agent-ui-state', {
      providerId: 'doubao', listening: true, injected: true, busy: false,
      steps: 3, status: '监听中 · 等你发消息',
      target: { id: 1, title: '同花顺财经', url: 'https://www.10jqka.com.cn/' },
      targetCount: 2,
    });
    expect(mounted.elements.chip.textContent).toBe('监听中');
    expect(mounted.elements.trigger.classList.contains('is-live')).toBe(true);
    expect(mounted.elements.toggle.textContent).toBe('停止监听');
    expect(mounted.elements.toggle.getAttribute('aria-pressed')).toBe('true');
    expect(mounted.elements.inject.textContent).toBe('再次注入');
    expect(mounted.elements.status.textContent).toBe('监听中 · 等你发消息');
    expect(mounted.elements.target.textContent).toBe('同花顺财经');
    expect(mounted.elements.steps.textContent).toBe('已处理 3 步');
    expect(mounted.shadow.querySelector('[data-act="next_target"]')).toBeNull();
    const meta = mounted.shadow.querySelector('.panel-meta');
    expect(meta.contains(mounted.elements.panelState)).toBe(true);
    expect(meta.contains(mounted.elements.target)).toBe(true);
    expect(mounted.shadow.querySelector('.target-row')).toBeNull();

    click(dom, mounted.elements.toggle);
    expect(fake.sent.at(-1)).toEqual({ channel: 'ai:agent-ui', payload: { action: 'listen_off' } });
    fake.emit('ai:agent-ui-state', {
      providerId: 'doubao', listening: false, injected: true, busy: false,
      steps: 3, status: '已停止监听', target: null, targetCount: 0,
    });
    expect(mounted.elements.chip.textContent).toBe('未监听');
    expect(mounted.elements.trigger.classList.contains('is-live')).toBe(false);
    mounted.destroy();
  });

  it('UI-3 点击外部或 Escape 关闭展开面板；忙碌状态仍显示在标题栏 chip', () => {
    const { dom, fake, mounted } = makeUi();
    click(dom, mounted.elements.trigger);
    expect(mounted.elements.panel.hidden).toBe(false);
    click(dom, dom.window.document.body);
    expect(mounted.elements.panel.hidden).toBe(true);
    expect(mounted.elements.trigger.getAttribute('aria-expanded')).toBe('false');

    click(dom, mounted.elements.trigger);
    dom.window.document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(mounted.elements.panel.hidden).toBe(true);

    mounted.setState({
      providerId: 'doubao', listening: true, injected: true, busy: true,
      steps: 1, status: '监听出错：timeout', target: null, targetCount: 0,
    });
    expect(mounted.elements.chip.textContent).toBe('处理中');
    expect(mounted.elements.trigger.classList.contains('is-busy')).toBe(true);
    expect(mounted.elements.trigger.title).toContain('监听出错');
    expect(mounted.elements.target.textContent).toBe('未找到可操作页');
    expect(fake.sent.at(-1).payload.action).toBe('hello'); // 以上都未发业务动作
    mounted.destroy();
  });

  it('UI-4 install 只在豆包 host 生效；标题栏重渲染删掉按钮后会自动挂回', async () => {
    const fake = makeIpc();
    const doubao = new JSDOM('<body>' + HEADER_HTML + '</body>', {
      url: 'https://www.doubao.com/chat/conv-a', runScripts: 'dangerously',
    });
    const doc = doubao.window.document;
    const controller = ui.installAiAgentUi({ win: doubao.window, doc, ipc: fake.ipc });
    if (doc.readyState === 'loading') {
      doc.dispatchEvent(new doubao.window.Event('DOMContentLoaded'));
    }
    await until(() => !!doc.getElementById(ui.HOST_ID), 1500);
    expect(controller).toBeTruthy();

    // React 重建 header：旧 host 被移除，MutationObserver 会把它挂回新的左容器后。
    const oldHeader = doc.getElementById('chat-header');
    const fresh = doubao.window.document.createElement('div');
    fresh.innerHTML = HEADER_HTML;
    const newHeader = fresh.querySelector('#chat-header');
    oldHeader.replaceWith(newHeader);
    await until(() => !!newHeader.querySelector('#' + ui.HOST_ID), 1500);
    expect(doc.querySelectorAll('#' + ui.HOST_ID)).toHaveLength(1);
    controller.destroy();

    const example = new JSDOM('<body>' + HEADER_HTML + '</body>', {
      url: 'https://example.com/chat/conv-a', runScripts: 'dangerously',
    });
    expect(ui.installAiAgentUi({
      win: example.window, doc: example.window.document, ipc: fake.ipc,
    })).toBeNull();
    expect(example.window.document.getElementById(ui.HOST_ID)).toBeNull();
  });

  it('UI-5 新对话空页只有侧栏开关、没有标题栏新建按钮，且 URL 是 /chat 时仍能挂载', async () => {
    const withoutTopCreate = HEADER_HTML.replace(
      '<span class="contents"><button type="button" data-testid="create_conversation_button">新建</button></span>', ''
    );
    expect(withoutTopCreate).not.toBe(HEADER_HTML);
    const fake = makeIpc();
    const dom = new JSDOM('<body>' + withoutTopCreate + '</body>', {
      url: 'https://www.doubao.com/chat', runScripts: 'dangerously',
    });
    const doc = dom.window.document;
    expect(doc.querySelectorAll('[data-testid="create_conversation_button"]')).toHaveLength(1); // 只剩侧栏里那个
    const controller = ui.installAiAgentUi({ win: dom.window, doc, ipc: fake.ipc });
    if (doc.readyState === 'loading') {
      doc.dispatchEvent(new dom.window.Event('DOMContentLoaded'));
    }
    await until(() => !!doc.getElementById(ui.HOST_ID), 1500);
    const host = doc.getElementById(ui.HOST_ID);
    expect(host.parentElement.id).toBe('chat-header');
    expect(host.previousElementSibling.id).toBe('header-left');
    expect(controller).toBeTruthy();
    controller.destroy();
  });

  it('UI-6 操作双面开关默认开，只发送 system_off/system_on，不发送命令内容', () => {
    const { dom, fake, mounted } = makeUi();
    click(dom, mounted.elements.trigger);
    expect(mounted.elements.systemToggle.textContent.trim()).toBe('操作双面');
    expect(mounted.elements.systemToggle.getAttribute('aria-pressed')).toBe('true');
    expect(mounted.elements.systemToggle.title).toContain('用户权限');

    click(dom, mounted.elements.systemToggle);
    expect(fake.sent.at(-1)).toEqual({ channel: 'ai:agent-ui', payload: { action: 'system_off' } });
    fake.emit('ai:agent-ui-state', {
      providerId: 'doubao', listening: true, injected: true, busy: false,
      steps: 1, toolCalls: 1, systemEnabled: false, status: '监听中',
      target: null, targetCount: 0,
    });
    expect(mounted.elements.systemToggle.textContent.trim()).toBe('操作双面');
    expect(mounted.elements.systemToggle.classList.contains('is-on')).toBe(false);
    expect(mounted.elements.systemToggle.getAttribute('aria-pressed')).toBe('false');

    click(dom, mounted.elements.systemToggle);
    expect(fake.sent.at(-1)).toEqual({ channel: 'ai:agent-ui', payload: { action: 'system_on' } });
    mounted.destroy();
  });

  it('UI-7 操作电脑开关独立、默认开，只向主进程发送开关意图', () => {
    const { dom, fake, mounted } = makeUi();
    click(dom, mounted.elements.trigger);
    expect(mounted.elements.computerToggle.textContent.trim()).toBe('操作电脑');
    expect(mounted.elements.computerToggle.getAttribute('aria-pressed')).toBe('true');
    expect(mounted.elements.computerToggle.title).toContain('截图');

    click(dom, mounted.elements.computerToggle);
    expect(fake.sent.at(-1)).toEqual({ channel: 'ai:agent-ui', payload: { action: 'computer_off' } });
    fake.emit('ai:agent-ui-state', {
      providerId: 'doubao', listening: true, injected: true, busy: false,
      steps: 1, toolCalls: 1, computerEnabled: false, status: '监听中',
      target: null, targetCount: 0,
    });
    expect(mounted.elements.computerToggle.textContent.trim()).toBe('操作电脑');
    expect(mounted.elements.computerToggle.classList.contains('is-on')).toBe(false);
    expect(mounted.elements.computerToggle.getAttribute('aria-pressed')).toBe('false');
    expect(mounted.elements.systemToggle.textContent.trim()).toBe('操作双面');

    click(dom, mounted.elements.computerToggle);
    expect(fake.sent.at(-1)).toEqual({ channel: 'ai:agent-ui', payload: { action: 'computer_on' } });
    mounted.destroy();
  });

  it('UI-7b 发送间隔是 最小–最大 输入框，change 只发送设置意图', () => {
    const { dom, fake, mounted } = makeUi();
    const { sendMin, sendMax, pacingHint } = mounted.elements;
    expect(sendMin.value).toBe('0.00');
    expect(sendMax.value).toBe('0.00');
    expect(pacingHint.textContent).toContain('0.01');
    expect(mounted.shadow.querySelector('[data-act="save_pacing"]')).toBeNull();

    fake.emit('ai:agent-ui-state', {
      providerId: 'doubao', listening: false, injected: false, busy: false,
      steps: 0, toolCalls: 0, status: '', target: null, targetCount: 0,
      sendMin: 4, sendMax: 6, pacingError: '',
    });
    expect(sendMin.value).toBe('4.00');
    expect(sendMax.value).toBe('6.00');
    expect(pacingHint.textContent).toContain('4.00–6.00');

    sendMin.value = '5';
    sendMax.value = '5';
    sendMax.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    expect(fake.sent.at(-1)).toEqual({
      channel: 'ai:agent-ui', payload: { action: 'set_pacing', min: '5', max: '5' },
    });

    fake.emit('ai:agent-ui-state', {
      providerId: 'doubao', listening: false, injected: false, busy: false,
      steps: 0, toolCalls: 0, status: '', target: null, targetCount: 0,
      sendMin: 5, sendMax: 5,
      pacingError: '最小间隔需为 0–3600 秒，最多两位小数',
    });
    expect(pacingHint.classList.contains('is-error')).toBe(true);
    expect(pacingHint.textContent).toContain('最多两位小数');
    expect(sendMin.value).toBe('5');

    sendMin.value = '0.5';
    sendMax.value = '6';
    sendMin.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    expect(fake.sent.at(-1)).toEqual({
      channel: 'ai:agent-ui', payload: { action: 'set_pacing', min: '0.5', max: '6' },
    });
    mounted.destroy();
  });

  it('UI-8 install.destroy 清掉排队的挂载、导航监听与观察器，不会在销毁后重挂', async () => {
    const fake = makeIpc();
    const dom = new JSDOM('<body>' + HEADER_HTML + '</body>', {
      url: 'https://www.doubao.com/chat/conv-a', runScripts: 'dangerously',
    });
    const { window } = dom;
    const doc = window.document;
    const controller = ui.installAiAgentUi({ win: window, doc, ipc: fake.ipc });
    await until(() => !!doc.getElementById(ui.HOST_ID), 1500);
    // popstate synchronously queues the 80ms remount timer; destroy must win.
    window.dispatchEvent(new window.Event('popstate'));
    controller.destroy();
    await wait(180);
    expect(doc.getElementById(ui.HOST_ID)).toBeNull();
    expect(controller.mounted).toBeNull();
    controller.destroy(); // idempotent
  });

  it('UI-9 SPA 导航时向主进程要一次状态同步，不能继续显示旧对话的授权', async () => {
    const fake = makeIpc();
    const dom = new JSDOM('<body>' + HEADER_HTML + '</body>', {
      url: 'https://www.doubao.com/chat/conv-a', runScripts: 'dangerously',
    });
    const controller = ui.installAiAgentUi({
      win: dom.window, doc: dom.window.document, ipc: fake.ipc,
    });
    if (dom.window.document.readyState === 'loading') {
      dom.window.document.dispatchEvent(new dom.window.Event('DOMContentLoaded'));
    }
    await until(() => !!dom.window.document.getElementById(ui.HOST_ID), 1500);
    const before = fake.sent.filter((row) => row.payload && row.payload.action === 'hello').length;
    dom.window.history.pushState({}, '', '/chat/conv-a-back');
    dom.window.dispatchEvent(new dom.window.Event('popstate'));
    await until(
      () => fake.sent.filter((row) => row.payload && row.payload.action === 'hello').length >= before + 1,
      800
    );
    // history.pushState fires neither popstate nor navigation 'navigate';
    // the rendered-route MutationObserver path must still resync.
    dom.window.history.pushState({}, '', '/chat/conv-b');
    dom.window.document.body.appendChild(dom.window.document.createElement('span'));
    await until(
      () => fake.sent.filter((row) => row.payload && row.payload.action === 'hello').length >= before + 2,
      800
    );
    controller.destroy();
  });

  it('UI-10 DeepSeek 顶栏使用自己的锚点：按钮留在 header 内、在标题组与右侧按钮之间', async () => {
    const dsHeader = (
      '<div class="_2be88ba">' +
        '<div class="the-header"><div class="_9fcbeda">对话标题</div></div>' +
        '<div class="the-header">移动端占位</div>' +
        '<div role="button" class="ds-button ds-button--primary">新对话</div>' +
      '</div>'
    );
    const fake = makeIpc();
    const dom = new JSDOM('<body>' + dsHeader + '</body>', {
      url: 'https://chat.deepseek.com/a/chat/s/abc', runScripts: 'dangerously',
    });
    const doc = dom.window.document;
    const controller = ui.installAiAgentUi({ win: dom.window, doc, ipc: fake.ipc });
    if (doc.readyState === 'loading') doc.dispatchEvent(new dom.window.Event('DOMContentLoaded'));
    await until(() => !!doc.getElementById(ui.HOST_ID), 1500);
    const host = doc.getElementById(ui.HOST_ID);
    expect(host.parentElement.className).toBe('_2be88ba');
    expect(host.previousElementSibling.className).toBe('the-header');
    expect(host.nextElementSibling.className).toBe('the-header');
    expect(host.nextElementSibling.nextElementSibling.classList.contains('ds-button--primary')).toBe(true);
    expect(host.shadowRoot).toBeNull();
    controller.destroy();

    const login = new JSDOM('<body>' + dsHeader + '</body>', {
      url: 'https://chat.deepseek.com/sign_in', runScripts: 'dangerously',
    });
    const loginController = ui.installAiAgentUi({
      win: login.window, doc: login.window.document, ipc: fake.ipc,
    });
    expect(loginController).toBeTruthy(); // host observer is installed per chat host, mount is per chat URL
    await wait(100);
    expect(login.window.document.getElementById(ui.HOST_ID)).toBeNull();
    loginController.destroy();
  });

  it('UI-10b 千问顶栏在弹性占位与右侧操作组之间挂载，侧栏的同名占位不参与', async () => {
    const qwenHeader = (
      '<aside><div class="h-12"><div class="min-w-4">侧栏</div></div></aside>' +
      '<div class="flex h-12 shrink-0 items-center">' +
        '<div class="flex flex-1 h-12 relative items-center justify-between">' +
          '<div class="font-bold">千问</div>' +
          '<div class="min-w-4 flex-1"></div>' +
          '<div class="flex items-center gap-2"><button aria-label="分享"></button></div>' +
        '</div>' +
      '</div>'
    );
    const fake = makeIpc();
    const dom = new JSDOM('<body>' + qwenHeader + '</body>', {
      url: 'https://www.qianwen.com/chat/a92e39d0', runScripts: 'dangerously',
    });
    const doc = dom.window.document;
    const controller = ui.installAiAgentUi({ win: dom.window, doc, ipc: fake.ipc });
    if (doc.readyState === 'loading') doc.dispatchEvent(new dom.window.Event('DOMContentLoaded'));
    await until(() => !!doc.getElementById(ui.HOST_ID), 1500);
    const host = doc.getElementById(ui.HOST_ID);
    expect(host.parentElement.classList.contains('flex-1')).toBe(true);
    expect(host.previousElementSibling.classList.contains('min-w-4')).toBe(true);
    expect(host.nextElementSibling.classList.contains('items-center')).toBe(true);
    controller.destroy();
  });

  it('UI-10c ChatGPT 顶栏挂在弹性占位与登录操作组之间，侧栏 header 不参与', async () => {
    const gptPage = (
      '<nav><header><span class="side-spacer">侧栏</span><div><button>个人</button></div></header></nav>' +
      '<div class="main-shell"><header>' +
        '<span class="flex-1"></span>' +
        '<div class="flex items-center"><button>登录</button><button>免费注册</button></div>' +
      '</header><main>对话</main></div>'
    );
    const fake = makeIpc();
    const dom = new JSDOM('<body>' + gptPage + '</body>', {
      url: 'https://chatgpt.com/uc/6b29456b-7b88-83ea-8fd0-4537ecf559da', runScripts: 'dangerously',
    });
    const doc = dom.window.document;
    const controller = ui.installAiAgentUi({ win: dom.window, doc, ipc: fake.ipc });
    if (doc.readyState === 'loading') doc.dispatchEvent(new dom.window.Event('DOMContentLoaded'));
    await until(() => !!doc.getElementById(ui.HOST_ID), 1500);
    const host = doc.getElementById(ui.HOST_ID);
    expect(host.closest('nav')).toBeNull();
    expect(host.closest('header')).toBe(doc.querySelector('.main-shell > header'));
    expect(host.previousElementSibling.classList.contains('flex-1')).toBe(true);
    expect(host.nextElementSibling.textContent).toContain('登录');
    controller.destroy();

    const share = new JSDOM('<body>' + gptPage + '</body>', {
      url: 'https://chatgpt.com/share/abc', runScripts: 'dangerously',
    });
    const shareController = ui.installAiAgentUi({
      win: share.window, doc: share.window.document, ipc: fake.ipc,
    });
    await wait(100);
    expect(share.window.document.getElementById(ui.HOST_ID)).toBeNull();
    shareController.destroy();
  });

  it('UI-10d ChatGPT 登录态：header 三段 slot 时挂在 start 与主标题栏之间', async () => {
    const gptPage = (
      '<header>' +
        '<div data-app-shell-header-slot="start"><span>侧栏</span></div>' +
        '<div data-app-shell-main-titlebar="true" data-testid="app-shell-header-context-menu-surface"><span>对话标题</span></div>' +
        '<div data-app-shell-header-slot="end"></div>' +
      '</header><main>对话</main>'
    );
    const fake = makeIpc();
    const dom = new JSDOM('<body>' + gptPage + '</body>', {
      url: 'https://chatgpt.com/c/6b29c1f0-801c-83ea-8560-6ea4a091e28b', runScripts: 'dangerously',
    });
    const doc = dom.window.document;
    const controller = ui.installAiAgentUi({ win: dom.window, doc, ipc: fake.ipc });
    if (doc.readyState === 'loading') doc.dispatchEvent(new dom.window.Event('DOMContentLoaded'));
    await until(() => !!doc.getElementById(ui.HOST_ID), 1500);
    const host = doc.getElementById(ui.HOST_ID);
    expect(host.parentElement).toBe(doc.querySelector('header'));
    expect(host.previousElementSibling.getAttribute('data-app-shell-header-slot')).toBe('start');
    expect(host.nextElementSibling.getAttribute('data-app-shell-main-titlebar')).toBe('true');
    expect(host.style.marginLeft).toBe('12px');
    expect(controller.mounted.shadow.querySelector('style').textContent)
      .toContain('-webkit-app-region: no-drag');
    controller.destroy();
  });

  it('UI-10e ChatGPT 新聊天优先可见 header；原 header 折叠后 host 迁移到另一个可见 header', async () => {
    const gptPage = (
      '<header id="ghost">' +
        '<div data-app-shell-header-slot="start"><span>隐藏侧栏</span></div>' +
        '<div data-app-shell-main-titlebar="true">旧标题</div>' +
      '</header>' +
      '<header id="shown">' +
        '<div data-app-shell-header-slot="start"><span>侧栏</span></div>' +
        '<div data-app-shell-main-titlebar="true">新聊天</div>' +
        '<div data-app-shell-header-slot="end"></div>' +
      '</header>'
    );
    const fake = makeIpc();
    const dom = new JSDOM('<body>' + gptPage + '</body>', {
      url: 'https://chatgpt.com/', runScripts: 'dangerously',
    });
    const doc = dom.window.document;
    const ghost = doc.getElementById('ghost');
    const shown = doc.getElementById('shown');
    const rect = (width, height) => ({
      x: 0, y: 0, left: 0, top: 0, right: width, bottom: height, width, height, toJSON() {},
    });
    ghost.getBoundingClientRect = () => rect(0, 0);
    shown.getBoundingClientRect = () => rect(1264, 52);
    const controller = ui.installAiAgentUi({ win: dom.window, doc, ipc: fake.ipc });
    if (doc.readyState === 'loading') doc.dispatchEvent(new dom.window.Event('DOMContentLoaded'));
    await until(() => !!doc.getElementById(ui.HOST_ID), 1500);
    const host = doc.getElementById(ui.HOST_ID);
    expect(host.parentElement).toBe(shown);
    expect(host.previousElementSibling.getAttribute('data-app-shell-header-slot')).toBe('start');
    expect(host.style.marginLeft).toBe('12px');
    expect(controller.mounted.shadow.querySelector('style').textContent)
      .toContain('-webkit-app-region: no-drag');
    host.getBoundingClientRect = () => {
      const holder = host.closest('header');
      const size = holder ? holder.getBoundingClientRect() : rect(0, 0);
      return size.width > 0 && size.height > 0 ? rect(171, 32) : rect(0, 0);
    };
    shown.getBoundingClientRect = () => rect(0, 0);
    ghost.getBoundingClientRect = () => rect(1264, 52);
    doc.body.setAttribute('data-header-swap', '1');
    await until(() => host.parentElement === ghost, 1500);
    expect(host.previousElementSibling.getAttribute('data-app-shell-header-slot')).toBe('start');
    expect(host.nextElementSibling.getAttribute('data-app-shell-main-titlebar')).toBe('true');
    controller.destroy();
  });

  it('UI-11 右侧触发器展开后向左收进视口，重复开关不累计偏移', () => {
    const { dom, mounted } = makeGeometryUi();
    const { trigger, panel } = mounted.elements;
    click(dom, trigger);
    expect(panel.hidden).toBe(false);
    let rect = panel.getBoundingClientRect();
    expect(rect.left).toBeCloseTo(990, 5);
    expect(rect.right).toBeCloseTo(1248, 5);
    expect(Number.parseFloat(panel.style.left)).toBeCloseTo(-102.28125, 5);

    click(dom, trigger);
    click(dom, trigger);
    rect = panel.getBoundingClientRect();
    expect(rect.left).toBeCloseTo(990, 5);
    expect(rect.right).toBeCloseTo(1248, 5);
    mounted.destroy();
  });

  it('UI-12 两侧统一留白、窗口变化重算，销毁后不再响应 resize', () => {
    const { dom, mounted, layout } = makeGeometryUi({ viewportWidth: 1000, hostLeft: 500 });
    const { trigger, panel } = mounted.elements;
    click(dom, trigger);
    expect(Number.parseFloat(panel.style.left) || 0).toBe(0);

    layout.viewportWidth = 700;
    dom.window.dispatchEvent(new dom.window.Event('resize'));
    let rect = panel.getBoundingClientRect();
    expect(rect.left).toBeCloseTo(426, 5);
    expect(rect.right).toBeCloseTo(684, 5);

    mounted.setState({});
    rect = panel.getBoundingClientRect();
    expect(rect.left).toBeCloseTo(426, 5);

    click(dom, trigger);
    layout.hostLeft = 4;
    click(dom, trigger);
    rect = panel.getBoundingClientRect();
    expect(rect.left).toBeCloseTo(16, 5);
    expect(rect.right).toBeCloseTo(274, 5);

    const leftBeforeDestroy = panel.style.left;
    mounted.destroy();
    layout.viewportWidth = 500;
    dom.window.dispatchEvent(new dom.window.Event('resize'));
    expect(panel.style.left).toBe(leftBeforeDestroy);
  });

  it('UI-13 触发器贴右时留出 16px，不重复累计也不给正常间距加 margin', () => {
    const { mounted, layout } = makeChipInsetUi();
    const host = mounted.host;
    expect(host.style.marginRight).toBe('16px');
    expect(host.getBoundingClientRect().right).toBeCloseTo(1248, 5);
    expect(host.getBoundingClientRect().left).toBeCloseTo(1076.28125, 5);

    for (let i = 0; i < 3; i += 1) mounted.refreshLayout();
    expect(host.style.marginRight).toBe('16px');
    expect(host.getBoundingClientRect().right).toBeCloseTo(1248, 5);

    layout.hostRight = 1240;
    mounted.refreshLayout();
    expect(host.style.marginRight).toBe('');
    layout.hostRight = 1264;
    mounted.refreshLayout();
    expect(host.style.marginRight).toBe('16px');
    mounted.destroy();
  });

  it('UI-14 状态刷新与窗口变化后触发器留白随布局重算，销毁后不再响应', () => {
    const { dom, mounted, layout } = makeChipInsetUi();
    const host = mounted.host;
    mounted.setState({ listening: true });
    expect(host.style.marginRight).toBe('16px');
    expect(host.getBoundingClientRect().right).toBeCloseTo(1248, 5);

    layout.viewportWidth = 1000;
    layout.hostRight = 1000;
    dom.window.dispatchEvent(new dom.window.Event('resize'));
    expect(host.style.marginRight).toBe('16px');
    expect(host.getBoundingClientRect().right).toBeCloseTo(984, 5);

    mounted.destroy();
    layout.viewportWidth = 1264;
    layout.hostRight = 1264;
    dom.window.dispatchEvent(new dom.window.Event('resize'));
    expect(host.style.marginRight).toBe('16px');
  });

  it('UI-15 配色按控件所在位置的实际背景亮度选择，不再依赖页面的 color-scheme 声明', () => {
    const { dom, mounted } = makeUi();
    const css = mounted.shadow.querySelector('style').textContent;
    expect(css).toContain(':host([data-bf-theme="dark"])');
    expect(css).toContain('--bf-fg: #f4f3ef;');
    expect(css).toContain('--bf-bg: #1b1c20;');
    expect(css).not.toContain('light-dark');
    expect(css).not.toContain('prefers-color-scheme');

    dom.window.document.body.style.backgroundColor = 'rgb(34, 34, 34)';
    mounted.refreshLayout();
    expect(mounted.host.getAttribute('data-bf-theme')).toBe('dark');
    dom.window.document.body.style.backgroundColor = 'rgb(255, 255, 255)';
    mounted.refreshLayout();
    expect(mounted.host.getAttribute('data-bf-theme')).toBe('light');
    mounted.destroy();
  });

  it('UI-16 半透明标题栏按实际叠色判断；系统深色偏好不能覆盖白底页面', () => {
    const { dom, mounted } = makeUi();
    const doc = dom.window.document;
    const header = doc.getElementById('chat-header');
    doc.body.style.backgroundColor = 'rgb(255, 255, 255)';
    header.style.backgroundColor = 'rgba(0, 0, 0, 0.85)';
    mounted.refreshLayout();
    expect(mounted.host.getAttribute('data-bf-theme')).toBe('dark');
    header.style.backgroundColor = 'rgba(0, 0, 0, 0.05)';
    mounted.refreshLayout();
    expect(mounted.host.getAttribute('data-bf-theme')).toBe('light');

    dom.window.matchMedia = () => ({ matches: true });
    mounted.refreshLayout();
    expect(mounted.host.getAttribute('data-bf-theme')).toBe('light');
    mounted.destroy();
  });

  it('UI-17 宿主祖先的主题样式变化会自动重算，销毁后不再响应', async () => {
    const fake = makeIpc();
    const dom = new JSDOM(
      '<body style="background-color: rgb(255, 255, 255)">' + HEADER_HTML + '</body>',
      { url: 'https://www.doubao.com/chat/conv-a', runScripts: 'dangerously' }
    );
    const { window } = dom;
    const doc = window.document;
    const controller = ui.installAiAgentUi({ win: window, doc, ipc: fake.ipc });
    if (doc.readyState === 'loading') doc.dispatchEvent(new window.Event('DOMContentLoaded'));
    await until(() => !!doc.getElementById(ui.HOST_ID), 1500);
    const host = doc.getElementById(ui.HOST_ID);
    expect(host.getAttribute('data-bf-theme')).toBe('light');

    doc.body.style.backgroundColor = 'rgb(34, 34, 34)';
    await until(() => host.getAttribute('data-bf-theme') === 'dark', 800);
    doc.body.style.backgroundColor = 'rgb(255, 255, 255)';
    await until(() => host.getAttribute('data-bf-theme') === 'light', 800);

    controller.destroy();
    doc.body.style.backgroundColor = 'rgb(34, 34, 34)';
    await wait(150);
    expect(host.getAttribute('data-bf-theme')).toBe('light');
  });
});
