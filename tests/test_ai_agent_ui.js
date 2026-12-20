// tests/test_ai_agent_ui.js — 豆包页面里的 BFace 注入/监听控件（纯 DOM，不起 Electron）。
import { describe, it, expect } from 'vitest';
import { JSDOM } from 'jsdom';
import { createRequire } from 'node:module';

const nodeRequire = createRequire(import.meta.url);
const ui = nodeRequire('../src/preload/ai_agent_ui.cjs');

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
  const dom = new JSDOM('<body><main>豆包</main></body>', { url, runScripts: 'dangerously' });
  const fake = makeIpc();
  const mounted = ui.createAiAgentUi({
    doc: dom.window.document,
    ipc: fake.ipc,
    providerId: 'doubao',
  });
  return { dom, fake, mounted };
}

describe('豆包页内 BFace 控件', () => {
  it('UI-1 只挂一处、ShadowRoot 关闭，初始按钮和 hello 协议可见', () => {
    const { dom, fake, mounted } = makeUi();
    expect(mounted).toBeTruthy();
    expect(dom.window.document.querySelectorAll('#__bface_agent_ui__')).toHaveLength(1);
    expect(mounted.host.shadowRoot).toBeNull(); // 页面脚本不能穿透控件
    expect(mounted.shadow.querySelector('.name').textContent).toBe('BFace 双面');
    expect(mounted.elements.inject.textContent).toBe('注入提示词');
    expect(mounted.elements.toggle.textContent).toBe('开始监听');
    expect(mounted.elements.status.textContent).toBe('未监听');
    expect(fake.sent).toContainEqual({ channel: 'ai:agent-ui', payload: { action: 'hello' } });

    // 同一文档再次创建不会挂第二份。
    const again = ui.createAiAgentUi({
      doc: dom.window.document, ipc: fake.ipc, providerId: 'doubao',
    });
    expect(again).toBeNull();
    expect(dom.window.document.querySelectorAll('#__bface_agent_ui__')).toHaveLength(1);
    mounted.destroy();
  });

  it('UI-2 注入/开始/停止都只通过主进程；主进程状态更新改按钮和状态文本', () => {
    const { dom, fake, mounted } = makeUi();
    const click = (el) => el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, composed: true }));

    click(mounted.elements.inject);
    expect(fake.sent.at(-1)).toEqual({ channel: 'ai:agent-ui', payload: { action: 'inject' } });
    click(mounted.elements.toggle);
    expect(fake.sent.at(-1)).toEqual({ channel: 'ai:agent-ui', payload: { action: 'listen_on' } });

    fake.emit('ai:agent-ui-state', {
      providerId: 'doubao', listening: true, injected: true, busy: false,
      steps: 3, status: '监听中 · 等你发消息',
      target: { id: 1, title: '同花顺财经', url: 'https://www.10jqka.com.cn/' },
      targetCount: 2,
    });
    expect(mounted.elements.chip.textContent).toBe('监听中');
    expect(mounted.elements.toggle.textContent).toBe('停止监听');
    expect(mounted.elements.toggle.getAttribute('aria-pressed')).toBe('true');
    expect(mounted.elements.inject.textContent).toBe('再次注入');
    expect(mounted.elements.status.textContent).toBe('监听中 · 等你发消息');
    expect(mounted.elements.target.textContent).toBe('同花顺财经');
    expect(mounted.elements.steps.textContent).toBe('已处理 3 步');
    expect(mounted.elements.switch.hidden).toBe(false);

    click(mounted.elements.toggle);
    expect(fake.sent.at(-1)).toEqual({ channel: 'ai:agent-ui', payload: { action: 'listen_off' } });
    click(mounted.elements.switch);
    expect(fake.sent.at(-1)).toEqual({ channel: 'ai:agent-ui', payload: { action: 'next_target' } });
    mounted.destroy();
  });

  it('UI-3 折叠不会发 IPC；再次点开恢复，状态和错误仍显示', () => {
    const { fake, mounted } = makeUi();
    expect(mounted.elements.card.classList.contains('is-collapsed')).toBe(false);
    mounted.elements.fold.click();
    expect(mounted.elements.card.classList.contains('is-collapsed')).toBe(true);
    expect(mounted.elements.fold.getAttribute('aria-expanded')).toBe('false');
    expect(fake.sent.at(-1).payload.action).toBe('hello'); // fold 没发任何动作

    mounted.setState({
      providerId: 'doubao', listening: true, injected: true, busy: true,
      steps: 1, status: '监听出错：timeout', target: null, targetCount: 0,
    });
    expect(mounted.elements.card.classList.contains('is-busy')).toBe(true);
    expect(mounted.elements.status.textContent).toContain('监听出错');
    expect(mounted.elements.target.textContent).toBe('未找到可操作页');
    mounted.elements.fold.click();
    expect(mounted.elements.card.classList.contains('is-collapsed')).toBe(false);
    mounted.destroy();
  });

  it('UI-4 install 只在豆包 chat 页面挂载；非聊天站不碰页面', () => {
    const fake = makeIpc();
    const doubao = new JSDOM('<body><main>豆包</main></body>', {
      url: 'https://www.doubao.com/chat/conv-a', runScripts: 'dangerously',
    });
    ui.installAiAgentUi({ win: doubao.window, doc: doubao.window.document, ipc: fake.ipc });
    if (doubao.window.document.readyState === 'loading') {
      doubao.window.document.dispatchEvent(new doubao.window.Event('DOMContentLoaded'));
    }
    expect(doubao.window.document.getElementById(ui.HOST_ID)).not.toBeNull();

    const example = new JSDOM('<body><main>Example</main></body>', {
      url: 'https://example.com/', runScripts: 'dangerously',
    });
    ui.installAiAgentUi({ win: example.window, doc: example.window.document, ipc: fake.ipc });
    if (example.window.document.readyState === 'loading') {
      example.window.document.dispatchEvent(new example.window.Event('DOMContentLoaded'));
    }
    expect(example.window.document.getElementById(ui.HOST_ID)).toBeNull();
  });
});
