// tests/test_pm_cdp_input_module.js — S3b：从 page_manager 拆出的 CDP 受信输入协作者
import { describe, it, expect } from 'vitest';
import { cdpInputMethods } from '../src/main/pm_cdp_input.js';

describe('S3b pm_cdp_input', () => {
  it('_canCdp：只有 debugger 已 attach 才为 true；未 attach/异常一律 false', () => {
    const ctx = {};
    expect(cdpInputMethods._canCdp.call(ctx, { webContents: { debugger: { isAttached: () => true } } })).toBe(true);
    expect(cdpInputMethods._canCdp.call(ctx, { webContents: { debugger: { isAttached: () => false } } })).toBe(false);
    expect(cdpInputMethods._canCdp.call(ctx, null)).toBe(false);
    expect(cdpInputMethods._canCdp.call(ctx, { webContents: { debugger: { isAttached: () => { throw new Error('x'); } } } })).toBe(false);
  });

  it('_typeChars：ASCII 逐字符 rawKeyDown→char→keyUp 且带真实 code/vk；非键盘字符退回 Input.insertText', async () => {
    const events = [];
    const send = async (method, params) => { events.push({ method, params }); };
    await cdpInputMethods._typeChars.call({}, send, 'A😀1');
    expect(events.map((e) => (e.method === 'Input.insertText' ? 'insert:' + e.params.text : e.params.type))).toEqual([
      'rawKeyDown', 'char', 'keyUp',
      'insert:😀',
      'rawKeyDown', 'char', 'keyUp',
    ]);
    expect(events[0].params).toMatchObject({ key: 'A', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 8 });
    expect(events[2].params.type).toBe('keyUp');
    expect(events[4].params).toMatchObject({ key: '1', code: 'Digit1', windowsVirtualKeyCode: 49 });
  });

  it('_cdpKey：activate=true 的 Enter 走带 text 的 keyDown（产生默认动作），否则 rawKeyDown+char+keyUp', async () => {
    // keySpec('Enter') 的形状：不带 text 字段；activate=true 时由 keyDispatchPlan 补 '\r'
    const enter = { vk: 13, code: 'Enter', key: 'Enter', mod: 0 };
    const act = [];
    await cdpInputMethods._cdpKey.call({}, async (m, p) => act.push(p), enter, { activate: true });
    expect(act.map((p) => p.type)).toEqual(['keyDown', 'keyUp']);
    expect(act[0].text).toBe('\r');

    // 非激活路径：rawKeyDown（不带 text）+ keyUp；带字符的键（type 里的换行）才补一个 char
    const plain = [];
    await cdpInputMethods._cdpKey.call({}, async (m, p) => plain.push(p), enter, {});
    expect(plain.map((p) => p.type)).toEqual(['rawKeyDown', 'keyUp']);

    const withText = [];
    await cdpInputMethods._cdpKey.call({}, async (m, p) => withText.push(p), { ...enter, text: '\r' }, {});
    expect(withText.map((p) => p.type)).toEqual(['rawKeyDown', 'char', 'keyUp']);
    expect(withText[1].text).toBe('\r');
  });

  // P0-1：press 的可打印字符（字母/数字/符号/空格）必须在 keyDown 里带 text ——
  // CDP 只有带 text 的 keyDown 才会落字符（keypress/编辑默认动作）；rawKeyDown 只
  // 触发 keydown 监听，回车/退格这类有默认动作的键还好，字母数字等于被吞。
  // 带 Ctrl/Alt/Meta 的组合键是命令不是输入，必须保持无 text。
  function mockPressCtx() {
    const events = [];
    const view = {
      webContents: {
        debugger: {
          isAttached: () => true,
          sendCommand: async (_method, params) => { events.push(params); },
        },
      },
    };
    const ctx = {
      _canCdp: cdpInputMethods._canCdp,
      _owningFrameFor: async () => null,
      _focusWindow: () => {},
      _cdpKey: cdpInputMethods._cdpKey,
    };
    return { events, view, ctx };
  }

  it('_cdpPress：可打印字符逐个走带 text 的 keyDown（key/code/vk 正确），回车/控制键不受影响', async () => {
    const { events, view, ctx } = mockPressCtx();
    const r = await cdpInputMethods._cdpPress.call(
      ctx, view, '', { keys: ['a', 'B', '1', '!', ' '], interval_ms: 20 }, 1
    );
    expect(r).toMatchObject({ success: true, pressed: ['a', 'B', '1', '!', ' '] });
    // 每个键：keyDown + keyUp；keyDown 带 text（与 key 同字符）
    expect(events.map((p) => p.type)).toEqual([
      'keyDown', 'keyUp', 'keyDown', 'keyUp', 'keyDown', 'keyUp', 'keyDown', 'keyUp', 'keyDown', 'keyUp',
    ]);
    const downs = events.filter((p) => p.type === 'keyDown');
    expect(downs.map((p) => p.text)).toEqual(['a', 'B', '1', '!', ' ']);
    expect(downs[0]).toMatchObject({ key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 0 });
    expect(downs[1]).toMatchObject({ key: 'B', code: 'KeyB', windowsVirtualKeyCode: 66, modifiers: 8, text: 'B' });
    expect(downs[2]).toMatchObject({ key: '1', code: 'Digit1', windowsVirtualKeyCode: 49, text: '1' });
    expect(downs[3]).toMatchObject({ key: '!', modifiers: 8, text: '!' });
    expect(downs[4]).toMatchObject({ key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' });
  });

  it('P0-4：具名按键不区分大小写（space/enter/tab/escape），`space` 与 `Space` 等价落空格', async () => {
    const { events, view, ctx } = mockPressCtx();
    const r = await cdpInputMethods._cdpPress.call(
      ctx, view, '', { keys: ['space', 'enter', 'tab', 'escape'], interval_ms: 20 }, 1
    );
    expect(r).toMatchObject({ success: true, pressed: [' ', 'Enter', 'Tab', 'Escape'] });
    // space：带 text 的 keyDown（落字符）+ keyUp
    expect(events[0]).toMatchObject({ type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' });
    expect(events[1].type).toBe('keyUp');
    // enter：激活语义 keyDown('\r') + keyUp
    expect(events[2]).toMatchObject({ type: 'keyDown', key: 'Enter', text: '\r' });
    expect(events[3].type).toBe('keyUp');
    // tab / escape：无字符具名键保持 rawKeyDown + keyUp
    expect(events.slice(4).map((p) => p.type)).toEqual(['rawKeyDown', 'keyUp', 'rawKeyDown', 'keyUp']);
  });

  it('_cdpPress：命令修饰键（Ctrl/Alt/Meta）与具名控制键保持 rawKeyDown 不带 text', async () => {
    const { events, view, ctx } = mockPressCtx();
    // Ctrl+C 是复制不是写字母 c；Meta+A 是全选
    for (const [key, modifiers] of [['c', ['Control']], ['a', ['Meta']]]) {
      events.length = 0;
      const r = await cdpInputMethods._cdpPress.call(
        ctx, view, '', { key, modifiers, interval_ms: 20 }, 1
      );
      expect(r.success).toBe(true);
      expect(events.map((p) => p.type)).toEqual(['rawKeyDown', 'keyUp']);
      expect(events[0].text).toBe('');
      expect(events[0].modifiers & 7).not.toBe(0);
    }
    // Tab/Delete 是无字符的具名键；Enter 仍走 keyDown('\r') 触发默认动作
    events.length = 0;
    await cdpInputMethods._cdpPress.call(ctx, view, '', { keys: ['Tab', 'Delete'], interval_ms: 20 }, 1);
    expect(events.filter((p) => p.type === 'keyDown')).toEqual([]);
    events.length = 0;
    await cdpInputMethods._cdpPress.call(ctx, view, '', { key: 'Enter', interval_ms: 20 }, 1);
    expect(events.map((p) => p.type)).toEqual(['keyDown', 'keyUp']);
    expect(events[0].text).toBe('\r');
  });
});


describe('S1 坐标点击 — pm_cdp_input', () => {
  function pointCtx(events) {
    const view = {
      webContents: {
        debugger: {
          isAttached: () => true,
          sendCommand: async (method, params) => { events.push({ method, params }); },
        },
      },
    };
    const hit = {
      status: 'reachable', point: { x: 320, y: 240 }, target: null,
      hit: { data_ai_id: 'e:5', tag: 'BUTTON', dom_id: '', role: null, aria_label: 'run', title: null, class_name: 'btn' },
      blocker: null,
    };
    const ctx = {
      _canCdp: cdpInputMethods._canCdp,
      _owningFrameFor: async () => null,
      _focusWindow: () => {},
      _getView: () => view,
      _wcState: () => 'alive',
      evaluate: async (expr) => {
        if (String(expr).includes('innerWidth')) return { w: 1000, h: 800 };
        return hit;
      },
      _cdpPointerTarget: cdpInputMethods._cdpPointerTarget,
      _cdpDrag: cdpInputMethods._cdpDrag,
    };
    return { view, ctx };
  }

  it('C-AT-1：无目标的显式点点击直接派发 mouseMoved/mousePressed/mouseReleased 并带回 hit_test', async () => {
    const events = [];
    const { view, ctx } = pointCtx(events);
    const r = await cdpInputMethods._cdpPointerTarget.call(ctx, view, 'click', '', 1, null, { x: 320, y: 240 });
    expect(r).toMatchObject({ status: 'dispatched', clicked_via: 'cdp-click' });
    expect(r.hit_test).toBeTruthy();
    expect(r.hit_test.hit.data_ai_id).toBe('e:5');
    expect(events.filter((e) => e.method === 'Input.dispatchMouseEvent').map((e) => e.params.type))
      .toEqual(['mouseMoved', 'mousePressed', 'mouseReleased']);
    expect(events.find((e) => e.params && e.params.type === 'mousePressed').params).toMatchObject({ x: 320, y: 240, button: 'left' });
  });

  it('C-DRAG-SAME-1：同点 drag 走点击语义（3 个输入事件、steps<=2、click_semantics=true）', async () => {
    const events = [];
    const { view, ctx } = pointCtx(events);
    const r = await cdpInputMethods._cdpDrag.call(ctx, view, '', { from: { x: 320, y: 240 }, to: { x: 320, y: 240 } }, 1);
    expect(r.success).toBe(true);
    expect(r.click_semantics).toBe(true);
    expect(r.steps).toBeLessThanOrEqual(2);
    const mouse = events.filter((e) => e.method === 'Input.dispatchMouseEvent').map((e) => e.params.type);
    expect(mouse).toEqual(['mouseMoved', 'mousePressed', 'mouseReleased']);
  });
});
