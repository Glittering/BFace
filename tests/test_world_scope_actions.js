// tests/test_world_scope_actions.js — R1/R3 主进程侧：统一帧解析 + type 焦点归属与目标自身校验
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cdpInputMethods } from '../src/main/pm_cdp_input.js';
import { findRefExpr } from '../src/shared/find_ref.cjs';

function fakeView(frame) {
  frame.framesInSubtree = frame.framesInSubtree || [frame];
  return { webContents: { mainFrame: frame, debugger: { isAttached: () => true, sendCommand: vi.fn(async () => ({})) } } };
}

describe('R1 主进程 ref → 所属帧：单一解析器', () => {
  it('顶层命中 → inTop:true；顶层未命中 → 返回持有元素的子帧', async () => {
    const root = { id: 'root', executeJavaScript: vi.fn() };
    const child = { id: 'child', executeJavaScript: vi.fn(async () => true) };
    root.framesInSubtree = [root, child];
    const view = fakeView(root);
    const ctx = { evaluate: vi.fn(async () => true) };
    const top = await cdpInputMethods._resolveRefFrame.call(ctx, view, 'e:btn-1', 1);
    expect(top.inTop).toBe(true);
    expect(top.frame).toBe(root);

    ctx.evaluate = vi.fn(async () => false);
    const sub = await cdpInputMethods._resolveRefFrame.call(ctx, view, 'e:in-1', 1);
    expect(sub.inTop).toBe(false);
    expect(sub.frame).toBe(child);
    expect(child.executeJavaScript).toHaveBeenCalled();
    // 子帧搜索用的是局部解析器（不能跨帧，保证坐标/帧内语义）
    expect(String(child.executeJavaScript.mock.calls[0][0])).toContain('querySelectorAll');
    expect(String(child.executeJavaScript.mock.calls[0][0])).not.toContain('contentDocument');
  });

  it('_owningFrameFor：同源 iframe 普通 id 返回子帧；_findSubframeForRef 不再重复查主帧', async () => {
    const root = { id: 'root', executeJavaScript: vi.fn() };
    const child = { id: 'child', executeJavaScript: vi.fn(async () => true) };
    root.framesInSubtree = [root, child];
    const view = fakeView(root);
    const ctx = Object.assign({}, cdpInputMethods, { evaluate: vi.fn(async () => false) });
    const owner = await ctx._owningFrameFor(view, 'e:in-1', 1);
    expect(owner).toBe(child);
    ctx.evaluate.mockClear();
    const bySub = await ctx._findSubframeForRef(view, 'e:in-1');
    expect(bySub).toBe(child);
    expect(ctx.evaluate).not.toHaveBeenCalled();
  });

  it('frame-N 门节点按 pickSubframe 映射，不查页面', async () => {
    const root = { id: 'root', executeJavaScript: vi.fn() };
    const child = { id: 'child', executeJavaScript: vi.fn() };
    root.framesInSubtree = [root, child];
    const ctx = { evaluate: vi.fn() };
    const r = await cdpInputMethods._resolveRefFrame.call(ctx, fakeView(root), 'frame-1', 1);
    expect(r.frame).toBe(child);
    expect(ctx.evaluate).not.toHaveBeenCalled();
  });
});

describe('R3 type：派发前确认焦点归属，写后校验读目标元素自身', () => {
  beforeEach(() => {
    document.body.innerHTML = '<input id="target" /><input id="decoy" />';
  });

  function makeCtx(target, overrides = {}) {
    const ctx = Object.assign({}, cdpInputMethods, {
      _canCdp: () => true,
      _owningFrameFor: vi.fn(async () => null),
      _focusWindow: vi.fn(),
      evaluate: vi.fn(async (fn) => window.eval(fn)),
      _cdpPointerTarget: vi.fn(async () => ({ status: 'dispatched' })),
      _selectAllFallback: vi.fn(async () => true),
      _cdpKey: vi.fn(async () => {}),
      _typeChars: vi.fn(async (send, s) => { target.value = (target.value || '') + s; }),
    }, overrides);
    return ctx;
  }

  it('目标未拿到焦点且点击后仍未拿到 → 拒绝派发按键（effect_state:none）', async () => {
    const target = document.getElementById('target');
    target.focus = () => {}; // 模拟 Notion：focus() 不生效
    const view = fakeView({ executeJavaScript: vi.fn() });
    const ctx = makeCtx(target, {});
    const r = await ctx._inputViaCdp(view, 'target', 'hello', 1, { replace: true });
    expect(r).toMatchObject({ success: false, method: 'cdp-input-focus', effect_state: 'none' });
    expect(r.error).toContain('input_focus_not_acquired');
    expect(ctx._cdpPointerTarget).toHaveBeenCalled();
    expect(ctx._typeChars).not.toHaveBeenCalled();
    expect(view.webContents.debugger.sendCommand).not.toHaveBeenCalled();
  });

  it('focus() 未生效 → 受信指针点击让目标拿到焦点后继续输入', async () => {
    const target = document.getElementById('target');
    const realFocus = target.focus.bind(target);
    let allowFocus = false;
    target.focus = () => { if (allowFocus) realFocus(); };
    const view = fakeView({ executeJavaScript: vi.fn() });
    const ctx = makeCtx(target, {});
    ctx._cdpPointerTarget = vi.fn(async () => { allowFocus = true; realFocus(); return { status: 'dispatched' }; });
    const r = await ctx._inputViaCdp(view, 'target', 'hello', 1, { replace: true });
    expect(r).toMatchObject({ success: true, method: 'cdp-input' });
    expect(ctx._cdpPointerTarget).toHaveBeenCalledTimes(1);
    expect(target.value).toBe('hello');
  });

  it('写后校验读目标自身：输入后焦点跑到别的输入框仍判成功，chars 是目标长度', async () => {
    const target = document.getElementById('target');
    const decoy = document.getElementById('decoy');
    const view = fakeView({ executeJavaScript: vi.fn() });
    const ctx = makeCtx(target, {
      _typeChars: vi.fn(async (send, s) => {
        target.value = (target.value || '') + s;
        decoy.value = 'Z'.repeat(500);
        decoy.focus(); // 模拟块编辑器把焦点还回页面/别处
      }),
    });
    const r = await ctx._inputViaCdp(view, 'target', 'hello', 1, { replace: true });
    expect(r).toMatchObject({ success: true, method: 'cdp-input' });
    expect(r.chars).toBe(5);
  });
});
