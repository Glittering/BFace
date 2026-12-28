// shared/text_surface.cjs — 可聚焦文本表面（终端/日志缓冲区）value 规范化的唯一权威
//
// 为什么需要：DSM 容器的 xterm 类终端是固定高度字符网格，里面用大量 NBSP
// 填充空行/行尾。innerText 把 2213 个码点原样吐出来，其中只有 169 个可见字符、
// 4 个非空行，前 200 字全是 NBSP/空白 —— 树里的 value 前缀（200 码点）读不到
// 任何有效输出，value_full_length 也被 padding 撑大。
//
// 规范化契约（仅用于文本表面，不影响 input/textarea/contenteditable）：
//   - CRLF / CR → LF；
//   - 逐行把 NBSP（U+00A0）映射为普通空格；
//   - 去掉行尾空白（保留行首缩进与内部空格）；
//   - 丢弃纯空白行，保留非空行之间的换行。
//
// 同时被 preload/extractor.cjs（树的 node.value）与 main/page_manager.js
// （ui.act get_value）require：同一处实现，结果必然一致。

const TEXT_SURFACE_ATTR = 'data-ai-text-surface';

function normalizeTextSurface(raw) {
  if (raw === undefined || raw === null) return '';
  const text = String(raw).replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
  const lines = text.split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/[ \t]+$/g, '');
    if (!line.trim()) continue;
    out.push(line);
  }
  return out.join('\n');
}

// 多行文本表面的树 label 预览：取规范化文本的末尾（最新输出），总长 ≤ max
// code points，截断留痕（前缀 …）。单行输入仍返回空串，让调用方走普通 label 逻辑。
function surfaceTailPreview(raw, max) {
  const text = String(raw == null ? '' : raw);
  if (text.indexOf('\n') < 0) return '';
  const normalized = normalizeTextSurface(text);
  if (!normalized) return '';
  const cap = Number.isFinite(Number(max)) && Number(max) > 1 ? Math.floor(Number(max)) : 60;
  const arr = Array.from(normalized);
  if (arr.length <= cap) return normalized;
  return '\u2026' + arr.slice(arr.length - (cap - 1)).join('');
}

module.exports = {
  TEXT_SURFACE_ATTR,
  normalizeTextSurface,
  surfaceTailPreview,
};
