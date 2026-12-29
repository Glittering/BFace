// shared/tab_activity.cjs — 一个标签页"为什么可以全速跑"的唯一判据。
//
// 节流是默认态：后台页只有在至少存在一个 awake 理由时才不吃 Chromium 的后台节流。
// 理由各有各的来源和回收规则，所以**状态分开记、判据合并算**，绝不合并成一个布尔：
//   · keep_alive / keep_alive_all —— 人/agent 的声明式意图：只能由显式关闭（或关页）收回
//   · mediaPlaying                —— 页面自己上报在播媒体：暂停/导航即收回
//   · isActive                    —— 布局事实：人正看着这页
//   · working 租约                —— 最近被 agent 操作过：TTL 到期即收回
//   · policy legacy               —— 环境变量逃生阀（A/B 对照）
// "现在是否节流"是这些理由的派生值（awakeReasons().length === 0 才节流），
// 不要缓存成第二份状态：让媒体事件去写 keep_alive 之类的合并写法会把各自的
// 回收规则搅在一起（暂停把长活清掉？手动关了长活还在播要不要放行？）。
// PageManager 是唯一执行者；本模块只回答"该不该节流 / 因为哪些理由"。
'use strict';

const POLICY_ENV = 'AI_BROWSER_TAB_THROTTLE_POLICY';
const TTL_ENV = 'AI_BROWSER_TAB_WORK_MS';
const DEFAULT_WORK_TTL_MS = 60_000;
const POLICY_FULL = 'full';
const POLICY_LEGACY = 'legacy';

const REASON_KEEP_ALIVE = 'keep_alive';
const REASON_KEEP_ALIVE_ALL = 'keep_alive_all';
const REASON_MEDIA = 'media';
const REASON_ACTIVE = 'active';
const REASON_WORKING = 'working';
const REASON_LEGACY = 'legacy';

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
 * 这一页此刻全速的全部理由（空数组 = 该节流）。
 * 顺序即展示优先级：手动长活 > 全局长活 > 媒体在播 > 前台 > working 租约 > legacy。
 *
 * @param {{
 *   policy?: string, isActive?: boolean, keepAlive?: boolean, keepAliveAll?: boolean,
 *   mediaPlaying?: boolean, workUntil?: number, now?: number
 * }} o
 * @returns {string[]}
 */
function awakeReasons(o) {
  const t = o || {};
  const now = Number(t.now === undefined ? Date.now() : t.now);
  const out = [];
  if (t.keepAlive === true) out.push(REASON_KEEP_ALIVE);
  if (t.keepAliveAll === true) out.push(REASON_KEEP_ALIVE_ALL);
  if (t.mediaPlaying === true) out.push(REASON_MEDIA);
  if (t.isActive === true) out.push(REASON_ACTIVE);
  if (Number(t.workUntil) > now) out.push(REASON_WORKING);
  if ((t.policy || readPolicy()) === POLICY_LEGACY) out.push(REASON_LEGACY);
  return out;
}

/**
 * 后台节流是否应该打开 = 一个 awake 理由都没有。
 *
 * @param {{
 *   policy?: string, isActive?: boolean, keepAlive?: boolean, keepAliveAll?: boolean,
 *   mediaPlaying?: boolean, workUntil?: number, now?: number
 * }} o
 * @returns {boolean}
 */
function shouldThrottle(o) {
  return awakeReasons(o).length === 0;
}

module.exports = {
  POLICY_ENV,
  TTL_ENV,
  DEFAULT_WORK_TTL_MS,
  POLICY_FULL,
  POLICY_LEGACY,
  REASON_KEEP_ALIVE,
  REASON_KEEP_ALIVE_ALL,
  REASON_MEDIA,
  REASON_ACTIVE,
  REASON_WORKING,
  REASON_LEGACY,
  readPolicy,
  readWorkTtlMs,
  awakeReasons,
  shouldThrottle,
};