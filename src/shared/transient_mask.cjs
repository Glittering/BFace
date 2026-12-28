'use strict';
// shared/transient_mask.cjs — S5 瞬时加载遮罩的唯一权威判定与等待常量。
//
// 为什么需要：DSM / Vue / Element 一类站点在切换页面后会短暂盖一层
// `.v-spin-wrapper-masking` / `.el-loading-mask`（通常 100–400ms）。旧实现
// 第一次命中测试被挡住就直接返回 click_blocked，agent 只能盲重试（多一次
// 整轮工具调用）或误判为弹窗遮挡。
//
// 白名单刻意保持窄：只有「明确在转圈/忙碌」的信号才允许有界等待，普通
// modal/overlay（没有这些信号）仍然立即失败、绝不穿透。
// 唯一权威 —— 页面侧 hit_point.cjs 只负责把命中元素的属性/祖先链如实带回，
// 不做任何判断；判定只在这里进行。

const MAX_TRANSIENT_WAIT_MS = 600;
const TRANSIENT_POLL_MS = 120;
// 匹配单个 class token（按空白分隔）：
//   spin / spinner / loading / busy，可带前缀/后缀并以 - 或 _ 分隔。
//   `.v-spin-wrapper-masking`、`.el-loading-mask`、`.loading-spinner` 命中；
//   `spinnerless`、单独的 `mask` 不命中。
const TRANSIENT_CLASS_TOKEN_RE = /(^|[-_])(spin|spinner|loading|busy)([-_]|$)/;

function isTransientMaskNode(node) {
  if (!node || typeof node !== 'object') return false;
  const busy = node.aria_busy !== undefined ? node.aria_busy : node['aria-busy'];
  if (String(busy == null ? '' : busy).toLowerCase() === 'true') return true;
  if (String(node.role || '').toLowerCase() === 'progressbar') return true;
  const cls = String(node.class_name !== undefined ? node.class_name : (node.className || ''));
  if (!cls) return false;
  return cls.split(/\s+/).some((token) => token && TRANSIENT_CLASS_TOKEN_RE.test(token));
}

/**
 * 命中测试结果是否被「窄白名单瞬时遮罩」挡住。
 * 检查 blocker 本身与遮挡链（blocker_chain，命中元素 → 祖先）任一处满足。
 * 旧调用方/单测可能只提供 blocker、没有 chain，此时退回 blocker/hit。
 *
 * @param {Object|null|undefined} hitTest  hitTestResultExpr / hitPointResultExpr 结果。
 * @returns {boolean}
 */
function hasTransientBlockerSignal(hitTest) {
  if (!hitTest || hitTest.status !== 'occluded') return false;
  const chain = Array.isArray(hitTest.blocker_chain) ? hitTest.blocker_chain : null;
  if (chain && chain.length) return chain.some(isTransientMaskNode);
  return isTransientMaskNode(hitTest.blocker) || isTransientMaskNode(hitTest.hit);
}

module.exports = {
  MAX_TRANSIENT_WAIT_MS,
  TRANSIENT_POLL_MS,
  TRANSIENT_CLASS_TOKEN_RE,
  isTransientMaskNode,
  hasTransientBlockerSignal,
};
