'use strict';

// 自动发送前的降速间隔。所有计算都以 0.01 秒为单位，避免 5 ± 1 时出现
// 4.999999999 之类的浮点尾巴；界面和主进程共用这一份校验。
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
  const interval = secondsToCents(value.interval);
  if (interval === null) return { ok: false, error: 'invalid_interval' };
  const jitter = secondsToCents(value.jitter);
  if (jitter === null) return { ok: false, error: 'invalid_jitter' };
  if (jitter > interval) return { ok: false, error: 'jitter_exceeds_interval' };
  return { ok: true, value: { interval: interval / 100, jitter: jitter / 100 } };
}

/** 每次发送前抽一个值：interval ± jitter，精确到 0.01 秒，端点可取到。 */
function sampleSendDelayMs(pacing, random = Math.random) {
  const base = secondsToCents(pacing && pacing.interval) ?? 0;
  const jitter = secondsToCents(pacing && pacing.jitter) ?? 0;
  if (!base) return 0;
  const low = Math.max(0, base - jitter);
  const high = base + jitter;
  const span = high - low + 1;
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
