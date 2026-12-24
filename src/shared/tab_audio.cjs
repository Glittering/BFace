// shared/tab_audio.cjs — 一个标签页的声音该不该出喇叭。
//
// 规则只有一条：只有当前前台激活的标签页可以出声，其它所有标签页默认静音。
// 不区分 tab 是人开的还是 agent 开的 —— 判断依据是"用户现在正在看哪一页"，
// 而不是这页从哪来。只有一个例外通道：用户显式点过音频按钮的手动选择
// （page_manager._muteOverrides）优先于这条自动判据。
'use strict';

/** 关掉这条行为的开关：AI_BROWSER_BG_MUTE=0（默认开）。 */
const ENV_KEY = 'AI_BROWSER_BG_MUTE';

function bgMuteEnabled(env) {
  const src = env || (typeof process !== 'undefined' ? process.env : {}) || {};
  const raw = src[ENV_KEY];
  if (raw === undefined || raw === null || raw === '') return true;
  return !/^(0|false|off|no)$/i.test(String(raw).trim());
}

/**
 * 这一页现在该不该静音。
 *
 * @param {{tabId?:*, activeTab?:*, enabled?:boolean}} o
 *   enabled 不传时读环境变量。
 * @returns {boolean}
 */
function shouldMute(o) {
  const t = o || {};
  const enabled = t.enabled === undefined ? bgMuteEnabled() : t.enabled === true;
  if (!enabled) return false;
  if (t.tabId === undefined || t.tabId === null) return false;
  // 只有当前前台激活的那一页不静音；activeTab 尚未确定时没有任何页在前台。
  if (t.activeTab === undefined || t.activeTab === null) return true;
  return t.tabId !== t.activeTab;
}

/**
 * 回执里怎么写。静音要**说出来**：agent 截图看到视频在动却没声音，或者人反馈
 * "这一页没声音"，判据只能是这一条字段，不能靠猜。
 * 不静音时不给字段（省 token，也不制造"每次都要判"的噪音）。
 */
function muteField(muted) {
  return muted ? { muted: true } : {};
}

module.exports = {
  ENV_KEY,
  bgMuteEnabled,
  shouldMute,
  muteField,
};
