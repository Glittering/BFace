// src/preload/visibility.cjs — 可见性判据的唯一实现（PLAN-v2 R4/P4）
//
// 两个独立事实，必须同时成立才算「页面上真的看得见」：
//   1. 未被样式/可访问性隐藏：display:none、visibility:hidden、opacity:0、[hidden]、
//      aria-hidden="true"（上述均沿祖先链继承；<dialog> 例外：关闭的 dialog 由浏览器自身控制渲染）。
//   2. 有布局面积：getBoundingClientRect 的 width>0 && height>0。
// extractor 的 iframe 入口、watcher.scanCaptcha、可点击目标的命中盒门槛共用这一份，
// 不再各自手写一份（曾出现 `width >= 0 || height >= 0` 恒真判据导致隐藏元素也进列表）。

function winOf(el) {
  try {
    var d = el && el.ownerDocument;
    var w = d && d.defaultView;
    return w || (typeof window !== 'undefined' ? window : null);
  } catch (e) {
    return typeof window !== 'undefined' ? window : null;
  }
}

function isElement(el) {
  return !!(el && typeof el === 'object' && el.nodeType === 1 && typeof el.getAttribute === 'function');
}

function isZeroOpacity(style) {
  if (!style || style.opacity === undefined || style.opacity === null || style.opacity === '') return false;
  return Number(style.opacity) === 0;
}

function isHidden(el) {
  if (!isElement(el)) return true;
  var tag = String(el.tagName || '').toLowerCase();
  if (tag === 'dialog') return false;
  var w = winOf(el);
  var style;
  try { style = w.getComputedStyle(el); } catch (e) { return false; }
  if (style.display === 'none') return true;
  if (style.visibility === 'hidden') return true;
  if (isZeroOpacity(style)) return true;
  if (el.hasAttribute && el.getAttribute('aria-hidden') === 'true') return true;
  if (el.hidden === true) return true;
  var doc = el.ownerDocument;
  var root = doc && doc.documentElement;
  var p = el.parentElement;
  while (p) {
    if (p.hidden === true) return true;
    if (p.hasAttribute && p.getAttribute('aria-hidden') === 'true') return true;
    try {
      var ps = winOf(p).getComputedStyle(p);
      if (ps.display === 'none' || ps.visibility === 'hidden' || isZeroOpacity(ps)) return true;
    } catch (e) { /* 拿不到祖先样式时以自身/已查祖先为准 */ }
    if (p === root) break;
    p = p.parentElement;
  }
  return false;
}

function hasLayoutBox(el) {
  if (!isElement(el)) return false;
  try {
    var r = el.getBoundingClientRect();
    return !!(r && r.width > 0 && r.height > 0);
  } catch (e) { return false; }
}

function isVisible(el) {
  return !isHidden(el) && hasLayoutBox(el);
}

module.exports = { isHidden: isHidden, hasLayoutBox: hasLayoutBox, isVisible: isVisible };
