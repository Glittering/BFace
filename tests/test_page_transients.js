// tests/test_page_transients.js — 页面借走的原生临时 UI（下拉菜单/选择器）的归还判据。
//
// 事故（2026-12-25）：PyPI 模型页的 <select> 正开着原生 NSMenu 时点去笔记标签，
// 页面隐藏了，菜单还在窗口上；用户输入全被看不见的菜单吃掉。
// 修复不是去关某个页面的下拉框，而是"页面退到后面时，收走它借的窗口级 UI"。
// 这里钉住归还脚本的真实语义（jsdom 里真跑）和每帧分发规则。
import { describe, it, expect } from 'vitest';
import { JSDOM } from 'jsdom';
import { RELEASE_FOCUS_SCRIPT, releasePageTransients } from '../src/main/pm_transients.js';

describe('pm_transients — 焦点走一遍 失焦→回焦 归还原生弹出层', () => {
  it('PT-1 焦点在输入控件上：先 blur 再 focus，activeElement 还原', () => {
    const dom = new JSDOM('<!doctype html><input id="q"><button id="b">ok</button>', { runScripts: 'outside-only' });
    const { document } = dom.window;
    const q = document.getElementById('q');
    q.focus();
    const events = [];
    q.addEventListener('blur', () => events.push('blur'));
    q.addEventListener('focus', () => events.push('focus'));
    expect(document.activeElement).toBe(q);

    const ret = dom.window.eval(RELEASE_FOCUS_SCRIPT);

    expect(ret).toBe(true);
    expect(events).toEqual(['blur', 'focus']);
    expect(document.activeElement, '归还后焦点要回到原输入框，用户切回来能接着打').toBe(q);
  });

  it('PT-2 焦点不在控件上（body）：什么都不做，返回 false', () => {
    const dom = new JSDOM('<!doctype html><input id="q"><button id="b">ok</button>', { runScripts: 'outside-only' });
    const { document } = dom.window;
    const q = document.getElementById('q');
    let touched = 0;
    q.addEventListener('blur', () => { touched++; });
    expect(document.activeElement).toBe(document.body);

    const ret = dom.window.eval(RELEASE_FOCUS_SCRIPT);

    expect(ret).toBe(false);
    expect(document.activeElement).toBe(document.body);
    expect(touched).toBe(0);
  });

  it('PT-3 脚本是自执行表达式：空页里直接执行也有确定的返回值，不依赖我们的变量', () => {
    const dom = new JSDOM('<!doctype html><body></body>', { runScripts: 'outside-only' });
    expect(dom.window.eval(RELEASE_FOCUS_SCRIPT)).toBe(false);
  });
});

describe('pm_transients — releasePageTransients 分发', () => {
  it('PT-4 对主帧和每个子帧各发一次同样的脚本（跨进程 iframe 的下拉框不能漏）', () => {
    const calls = [];
    const frame = (name) => ({
      executeJavaScript(code, userGesture) {
        calls.push({ name, code, userGesture });
        return Promise.resolve(null);
      },
    });
    const wc = {
      isDestroyed: () => false,
      executeJavaScript: () => { throw new Error('有 mainFrame 时不该走 webContents 的便捷入口'); },
      mainFrame: { framesInSubtree: [frame('main'), frame('child-1'), frame('child-2')] },
    };
    expect(releasePageTransients({ webContents: wc })).toBe(3);
    expect(calls.map((c) => c.name)).toEqual(['main', 'child-1', 'child-2']);
    for (const c of calls) {
      expect(c.code).toBe(RELEASE_FOCUS_SCRIPT);
      expect(c.userGesture).toBe(false);
    }
  });

  it('PT-5 个别帧同步抛错/异步拒绝不拖垮其它帧，也不把错误泄漏到调用点', async () => {
    const calls = [];
    const wc = {
      isDestroyed: () => false,
      mainFrame: {
        framesInSubtree: [
          { executeJavaScript: () => { calls.push('throw'); throw new Error('frame gone'); } },
          { executeJavaScript: () => { calls.push('reject'); return Promise.reject(new Error('crashed')); } },
          { executeJavaScript: () => { calls.push('ok'); return Promise.resolve(true); } },
        ],
      },
    };
    expect(releasePageTransients({ webContents: wc })).toBe(2);
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toEqual(['throw', 'reject', 'ok']);
  });

  it('PT-6 视图已销毁 / 没有 webContents：0 次调用', () => {
    const wc = { isDestroyed: () => true, executeJavaScript: () => { throw new Error('不该调用已销毁的页'); } };
    expect(releasePageTransients({ webContents: wc })).toBe(0);
    expect(releasePageTransients({})).toBe(0);
    expect(releasePageTransients(null)).toBe(0);
  });

  it('PT-7 没有 mainFrame 的 webContents（假对象/旧形态）：退回它自己的 executeJavaScript', () => {
    const calls = [];
    const wc = {
      isDestroyed: () => false,
      executeJavaScript(code, userGesture) {
        calls.push({ code, userGesture });
        return Promise.resolve(true);
      },
    };
    expect(releasePageTransients({ webContents: wc })).toBe(1);
    expect(calls).toHaveLength(1);
    expect(calls[0].code).toBe(RELEASE_FOCUS_SCRIPT);
    expect(calls[0].userGesture).toBe(false);
  });
});
