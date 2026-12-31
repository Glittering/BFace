// tests/test_state_actions.js — R3 状态与动作：click.count、slider setValue、blur 显式动作、值类 get_value
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createRequire } from 'module';
import { cdpInputMethods } from '../src/main/pm_cdp_input.js';
import { actParams } from '../src/main/mcp_args.js';

const require = createRequire(import.meta.url);
const extractor = require('../src/preload/extractor.cjs');
const actParamsCjs = require('../src/shared/act_params.cjs');

function flatten(tree) {
  const out = [];
  (function walk(n) { if (!n) return; out.push(n); (n.children || []).forEach(walk); })(tree);
  return out;
}

describe('R3 参数面：click.count / interval_ms 全链路可达', () => {
  it('ACTION_KEYS 与 hoistActParams 认识 count / interval_ms', () => {
    expect(actParamsCjs.ACTION_KEYS).toContain('count');
    expect(actParamsCjs.ACTION_KEYS).toContain('interval_ms');
    const r = actParamsCjs.hoistActParams({ action: 'click', target: 'e:1', count: 2, interval_ms: 60 });
    expect(r.params).toMatchObject({ count: 2, interval_ms: 60 });
    expect(r.hoisted).toEqual(expect.arrayContaining(['count', 'interval_ms']));
  });

  it('MCP 分组参数 click.count / click.interval_ms 映射到扁平 params', () => {
    const p = actParams({ action: 'click', target: 'e:1', click: { count: 2, interval_ms: 50 } });
    expect(p.count).toBe(2);
    expect(p.interval_ms).toBe(50);
  });
});

describe('R3 actions 自述：值类角色补 get_value，slider 补 setValue', () => {
  it('textbox / select / slider / 文本表面 都能被声明可读；slider 可 setValue', () => {
    document.body.innerHTML = `
      <input id="ti" type="text" value="abc" />
      <textarea id="ta">xyz</textarea>
      <select id="sel"><option value="1">one</option><option value="2" selected>two</option></select>
      <div id="sl" role="slider" aria-valuemin="0" aria-valuemax="100" aria-valuenow="50" tabindex="0">50</div>
      <div id="ts" tabindex="0" data-ai-text-surface="1">long terminal output line</div>`;
    const flat = flatten(extractor.extractTree());
    const byId = (id) => flat.find((n) => n.id === id);
    expect(byId('ti').actions).toContain('get_value');
    expect(byId('ta').actions).toContain('get_value');
    expect(byId('sel').actions).toContain('get_value');
    expect(byId('sl').actions).toEqual(expect.arrayContaining(['setValue', 'get_value']));
    expect(byId('ts').actions).toContain('get_value');
  });
});

describe('R3 click.count：受信指针按 clickCount=1..N 重复派发', () => {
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
    };
    return { view, ctx };
  }

  it('count=2 派发两轮 press/release，clickCount 依次 1,1,2,2，回执 click_count=2', async () => {
    const events = [];
    const { view, ctx } = pointCtx(events);
    const r = await cdpInputMethods._cdpPointerTarget.call(
      ctx, view, 'click', '', 1, null, { x: 320, y: 240 }, { count: 2, interval_ms: 1 }
    );
    expect(r).toMatchObject({ status: 'dispatched', click_count: 2 });
    const mouse = events.filter((e) => e.method === 'Input.dispatchMouseEvent')
      .map((e) => ({ type: e.params.type, clickCount: e.params.clickCount }));
    expect(mouse.filter((m) => m.type === 'mousePressed' || m.type === 'mouseReleased')
      .map((m) => m.clickCount)).toEqual([1, 1, 2, 2]);
  });

  it('默认 count=1 行为不变，回执 click_count=1', async () => {
    const events = [];
    const { view, ctx } = pointCtx(events);
    const r = await cdpInputMethods._cdpPointerTarget.call(ctx, view, 'click', '', 1, null, { x: 320, y: 240 });
    expect(r.click_count).toBe(1);
    const pressed = events.filter((e) => e.method === 'Input.dispatchMouseEvent' && e.params.type === 'mousePressed');
    expect(pressed).toHaveLength(1);
    expect(pressed[0].params.clickCount).toBe(1);
  });
});

describe('R3 slider setValue：受信键盘步进并读回校验', () => {
  it('native input[type=range]：Home 到 min 后按步长步进，读回值等于目标（容差一步）', async () => {
    document.body.innerHTML = '<input id="rng" type="range" min="0" max="100" step="10" value="0" />';
    const el = document.getElementById('rng');
    const view = { webContents: { debugger: { sendCommand: vi.fn(async () => ({})) } } };
    const keys = [];
    const ctx = {
      _canCdp: () => true,
      _owningFrameFor: vi.fn(async () => null),
      _focusWindow: vi.fn(),
      evaluate: vi.fn(async (fn) => window.eval(fn)),
      _cdpKey: vi.fn(async (send, spec) => {
        if (spec.key === 'Home') el.value = el.min;
        if (spec.key === 'ArrowRight') el.value = String(Number(el.value) + Number(el.step));
        keys.push(spec.key);
      }),
    };
    const r = await cdpInputMethods._cdpSetValue.call(ctx, view, 'rng', { value: 30 }, 1);
    expect(r).toMatchObject({ success: true, method: 'cdp-slider', requested: 30 });
    expect(Math.abs(Number(r.value) - 30)).toBeLessThanOrEqual(10);
    expect(keys[0]).toBe('Home');
    expect(keys.filter((k) => k === 'ArrowRight').length).toBe(3);
  });

  it('role=slider 读 aria-valuemin/max/now 并校验 aria-valuenow 读回', async () => {
    document.body.innerHTML = '<div id="sl" role="slider" aria-valuemin="0" aria-valuemax="10" aria-valuenow="0" tabindex="0">0</div>';
    const el = document.getElementById('sl');
    const view = { webContents: { debugger: { sendCommand: vi.fn(async () => ({})) } } };
    const ctx = {
      _canCdp: () => true,
      _owningFrameFor: vi.fn(async () => null),
      _focusWindow: vi.fn(),
      evaluate: vi.fn(async (fn) => window.eval(fn)),
      _cdpKey: vi.fn(async (send, spec) => {
        if (spec.key === 'Home') el.setAttribute('aria-valuenow', '0');
        if (spec.key === 'ArrowRight') el.setAttribute('aria-valuenow', String(Number(el.getAttribute('aria-valuenow')) + 1));
      }),
    };
    const r = await cdpInputMethods._cdpSetValue.call(ctx, view, 'sl', { value: 4 }, 1);
    expect(r).toMatchObject({ success: true, method: 'cdp-slider', requested: 4, value: 4 });
  });

  it('缺 bounds/不可数值 → 明确失败，不谎报成功', async () => {
    document.body.innerHTML = '<div id="plain" role="slider" tabindex="0">x</div>';
    const view = { webContents: { debugger: { sendCommand: vi.fn(async () => ({})) } } };
    const ctx = {
      _canCdp: () => true,
      _owningFrameFor: vi.fn(async () => null),
      _focusWindow: vi.fn(),
      evaluate: vi.fn(async (fn) => window.eval(fn)),
      _cdpKey: vi.fn(),
    };
    const r = await cdpInputMethods._cdpSetValue.call(ctx, view, 'plain', { value: 4 }, 1);
    expect(r.success).toBe(false);
    expect(ctx._cdpKey).not.toHaveBeenCalled();
  });
});

describe('R3 blur 显式动作：真实 el.blur()，回执 focused_after:false', () => {
  beforeEach(() => { document.body.innerHTML = '<input id="inp" /><input id="other" />'; });

  it('blur 目标输入框后焦点离开它', async () => {
    const inp = document.getElementById('inp');
    inp.focus();
    expect(document.activeElement).toBe(inp);
    const view = { webContents: { debugger: { sendCommand: vi.fn(async () => ({})) } } };
    const ctx = {
      _canCdp: () => true,
      _owningFrameFor: vi.fn(async () => null),
      evaluate: vi.fn(async (fn) => window.eval(fn)),
    };
    const r = await cdpInputMethods._cdpBlur.call(ctx, view, 'inp', 1);
    expect(r).toMatchObject({ success: true, focused_after: false });
    expect(document.activeElement).not.toBe(inp);
  });
});

describe('R3 type 不再自动 blur；focused_after 如实回执', () => {
  it('输入完成后目标仍保持焦点，focused_after:true，无 committed_by_blur', async () => {
    document.body.innerHTML = '<input id="t" />';
    const target = document.getElementById('t');
    const view = { webContents: { debugger: { isAttached: () => true, sendCommand: vi.fn(async () => ({})) } } };
    const ctx = Object.assign({}, cdpInputMethods, {
      _canCdp: () => true,
      _owningFrameFor: vi.fn(async () => null),
      _focusWindow: vi.fn(),
      evaluate: vi.fn(async (fn) => window.eval(fn)),
      _cdpPointerTarget: vi.fn(async () => ({ status: 'dispatched' })),
      _selectAllFallback: vi.fn(async () => true),
      _cdpKey: vi.fn(async () => {}),
      _typeChars: vi.fn(async (send, s) => { target.value = (target.value || '') + s; }),
    });
    const r = await ctx._inputViaCdp(view, 't', 'hello', 1, { replace: true });
    expect(r).toMatchObject({ success: true, method: 'cdp-input', focused_after: true });
    expect(r.committed_by_blur).toBeUndefined();
    expect(document.activeElement).toBe(target);
  });
});
