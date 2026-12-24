// shared/tab_activity.cjs — 一个标签页的后台节流等级。
//
// 为什么只有一张表：后台节流以前是"每个 tab 出生就关掉 + 进程级三个开关"，
// 任意一页都会让别的页也全速跑。节流不是页面能力，是**资源预算**：
// 需要全速的是人眼前这一页、此刻/刚刚被 agent 操作的一页，以及正在播放媒体的
// 一页（Chromium 会暂停后台"始终静音"的视频，由 PageManager 另记媒体状态）。
// PageManager 是唯一执行者；本模块只回答"该不该节流"。
'use strict';

const POLICY_ENV = 'AI_BROWSER_TAB_THROTTLE_POLICY';
const TTL_ENV = 'AI_BROWSER_TAB_WORK_MS';
const DEFAULT_WORK_TTL_MS = 60_000;
const POLICY_FULL = 'full';
const POLICY_LEGACY = 'legacy';

/** 默认 full；只有显式 legacy 才退回旧的"每页永不节流"。 */
function readPolicy(env) {
  const src = env || (typeof process !== 'undefined' ? process.env : {}) || {};
  return String(src[POLICY_ENV] || '').trim().toLowerCase() === POLICY_LEGACY
    ? POLICY_LEGACY
    : POLICY_FULL;
}

/** 最近一次 agent 操作后保持全速的窗口；非法值回落默认，避免 0 意外泄掉性能。 */
function readWorkTtlMs(env) {
  const src = env || (typeof process !== 'undefined' ? process.env : {}) || {};
  const n = Number(src[TTL_ENV]);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : DEFAULT_WORK_TTL_MS;
}

/**
 * 后台节流是否应该打开。
 *
 * @param {{policy?: string, isActive?: boolean, workUntil?: number, now?: number}} o
 * @returns {boolean}
 */
function shouldThrottle(o) {
  const t = o || {};
  if ((t.policy || readPolicy()) === POLICY_LEGACY) return false;
  if (t.isActive === true) return false;
  return !(Number(t.workUntil) > Number(t.now === undefined ? Date.now() : t.now));
}

module.exports = {
  POLICY_ENV,
  TTL_ENV,
  DEFAULT_WORK_TTL_MS,
  POLICY_FULL,
  POLICY_LEGACY,
  readPolicy,
  readWorkTtlMs,
  shouldThrottle,
};
