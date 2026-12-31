// tests/test_world_scope.js — R1/R4：文档森林（同源帧解析、iframe 普通节点、逐文档探针）
// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const findRefUtil = require('../src/shared/find_ref.cjs');
const extractor = require('../src/preload/extractor.cjs');
const { diffProbe, applyProbe } = await import('../src/shared/page_probe.js');

function rect(x, y, width, height) {
  return { x, y, width, height, top: y, left: x, right: x + width, bottom: y + height };
}
function setRect(el, r) {
  Object.defineProperty(el, 'getBoundingClientRect', { configurable: true, value: () => r });
}
function flatten(tree) {
  const out = [];
  (function walk(n) { if (!n) return; out.push(n); (n.children || []).forEach(walk); })(tree);
  return out;
}

describe('R1 find_ref：同一份解析器，页面内可穿透同源 iframe', () => {
  it('findRefWorldExpr 在顶层执行也能命中同源 iframe 与其中 shadow root 的 ref', () => {
    document.body.innerHTML = '';
    const ifr = document.createElement('iframe');
    document.body.appendChild(ifr);
    ifr.contentDocument.open();
    ifr.contentDocument.write('<div id="host"></div><button id="in-btn">IN</button>');
    ifr.contentDocument.close();
    const btn = ifr.contentDocument.getElementById('in-btn');
    btn.setAttribute('data-ai-id', 'e:in-1');
    const host = ifr.contentDocument.getElementById('host');
    const sr = host.attachShadow({ mode: 'open' });
    sr.innerHTML = '<input id="shadow-in" />';
    sr.getElementById('shadow-in').setAttribute('data-ai-id', 'e:in-2');

    const worldExpr = findRefUtil.findRefWorldExpr(JSON.stringify('e:in-1'));
    expect(window.eval(worldExpr)).toBe(btn);
    expect(window.eval(findRefUtil.findRefWorldExpr(JSON.stringify('e:in-2')))).toBe(sr.getElementById('shadow-in'));
    // 局部解析器保持坐标/帧内语义：顶层只看本文档（不跨帧）
    expect(window.eval(findRefUtil.findRefExpr(JSON.stringify('e:in-1')))).toBeNull();
    ifr.remove();
  });
});

describe('R1 extractor iframe：可见性闸 + 普通节点 id（删 iframe-N 命名空间）', () => {
  it('0×0 的隐藏 iframe 不进树；可见 iframe 走原生 id，删除兄弟后 id 不抖动', () => {
    document.body.innerHTML = '';
    const hidden = document.createElement('iframe');
    hidden.id = 'hidden-terminal';
    setRect(hidden, rect(0, 0, 0, 0));
    const visible = document.createElement('iframe');
    visible.id = 'dock-frame';
    setRect(visible, rect(10, 10, 800, 600));
    visible.contentDocument.open();
    visible.contentDocument.write('<button id="dock-btn">DOCK</button>');
    visible.contentDocument.close();
    document.body.appendChild(hidden);
    document.body.appendChild(visible);

    let tree = extractor.extractTree();
    let flat = flatten(tree);
    expect(flat.find((n) => n.id === 'hidden-terminal')).toBeUndefined();
    expect(flat.find((n) => n.id === 'dock-btn')).toBeTruthy();
    const before = flat.find((n) => n.role === 'iframe_body' && n.id === 'dock-frame');
    expect(before).toBeTruthy();
    expect(flat.some((n) => /^iframe-\d+$/.test(String(n.id)))).toBe(false);

    hidden.remove();
    tree = extractor.extractTree();
    flat = flatten(tree);
    const after = flat.find((n) => n.role === 'iframe_body' && n.id === 'dock-frame');
    expect(after).toBeTruthy();
    expect(after.id).toBe('dock-frame');
    visible.remove();
  });
});

describe('R1/R4 page_probe：逐文档采样与作用域三态', () => {
  const doc = (k, t, n, d, u = 'https://a.test/x') => ({ k, t, h: 'h' + t, n, d, u });
  const snapshot = (t, childT, unobserved = 0) => {
    const main = doc('main', t, 500, 0);
    const child = doc('child', childT, 80, 0, 'https://a.test/frame');
    return { ...main, docs: [main, child], frame_count: 2, unobserved };
  };

  it('子帧文档变化 → changed:true（不再只看主文档误报 false）', () => {
    const d = diffProbe(snapshot(100, 50), snapshot(100, 70));
    expect(d.changed).toBe(true);
    expect(d.domChanged).toBe(true);
  });

  it('全部文档已观测且都没变 → changed:false', () => {
    const d = diffProbe(snapshot(100, 50), snapshot(100, 50));
    expect(d.changed).toBe(false);
    expect(d.scope).toEqual({ frames: 2, unobserved: 0 });
  });

  it('都没变但存在未观测帧 → changed:null + page_scope，不出误导性 hint', () => {
    const before = snapshot(100, 50, 1);
    const after = snapshot(100, 50, 1);
    const d = diffProbe(before, after);
    expect(d.changed).toBeNull();
    expect(d.scope).toEqual({ frames: 2, unobserved: 1 });
    const out = applyProbe({ success: true }, before, after, 'click');
    expect(out.page_changed).toBeUndefined();
    expect(out.effect_hint).toBeUndefined();
    expect(out.page_scope).toEqual({ frames: 2, unobserved: 1 });
  });
});
