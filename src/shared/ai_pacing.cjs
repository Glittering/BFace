'use strict';

// 自动发送前的降速间隔。用户填的是最小/最大两个端点，所有计算都以
// 0.01 秒为单位，避免浮点尾巴；界面和主进程共用这一份校验。
const MAX_SEND_INTERVAL_SECONDS = 3600;

function secondsToCents(value) {
  const text = String(value == null ? '' : value).trim();
  if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(text)) return null;
  const seconds = Number(text);
  if (!Number.isFinite(seconds) || seconds < 0 || seconds > MAX_SEND_INTERVAL_SECONDS) return null;
  return Math.round(seconds * 100);
}

function normalizeSendPacing(input) {
  const value = input && typeof input === 'object' ? input : {};
  const min = secondsToCents(value.min);
  if (min === null) return { ok: false, error: 'invalid_min' };
  const max = secondsToCents(value.max);
  if (max === null) return { ok: false, error: 'invalid_max' };
  if (min > max) return { ok: false, error: 'min_exceeds_max' };
  return { ok: true, value: { min: min / 100, max: max / 100 } };
}

/** 每次发送前在 [min, max] 里等概率取一个整数分，包含两端。 */
function sampleSendDelayMs(pacing, random = Math.random) {
  const min = secondsToCents(pacing && pacing.min) ?? 0;
  const max = secondsToCents(pacing && pacing.max) ?? 0;
  if (!max) return 0;
  const low = Math.min(min, max);
  const span = max - low + 1;
  let r = Number(typeof random === 'function' ? random() : 0);
  if (!Number.isFinite(r)) r = 0;
  r = Math.max(0, Math.min(1, r));
  const step = Math.min(span - 1, Math.floor(r * span));
  return (low + step) * 10;
}

module.exports = {
  MAX_SEND_INTERVAL_SECONDS,
  normalizeSendPacing,
  sampleSendDelayMs,
  secondsToCents,
};
