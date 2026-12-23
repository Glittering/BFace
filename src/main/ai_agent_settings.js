import fs from 'node:fs';
import path from 'node:path';
import pacing from '../shared/ai_pacing.cjs';

// 页内 Web AI 的持久设置。以后有新设置也放这里，不把每个偏好都塞进
// ai_default.json（它只负责默认 AI 平台）。坏文件静默回到“不等待”。
export function createAiAgentSettingsStore(filePath) {
  let sendPacing = { min: 0, max: 0 };

  function readStoredPacing(parsed) {
    if (!parsed || typeof parsed !== 'object') return { ok: false };
    if ('sendMin' in parsed || 'sendMax' in parsed) {
      return pacing.normalizeSendPacing({ min: parsed.sendMin, max: parsed.sendMax });
    }
    // 1.x/3.5.2 曾存过 interval ± jitter；升级时换成等价的 min/max 两端点。
    if (!('sendInterval' in parsed)) return { ok: false };
    const interval = pacing.secondsToCents(parsed.sendInterval);
    const jitter = pacing.secondsToCents(parsed.sendJitter ?? 0);
    if (interval === null || jitter === null || jitter > interval) return { ok: false };
    return pacing.normalizeSendPacing({
      min: (interval - jitter) / 100,
      max: (interval + jitter) / 100,
    });
  }

  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const normalized = readStoredPacing(parsed);
    if (normalized.ok) sendPacing = normalized.value;
  } catch (_) {
    sendPacing = { min: 0, max: 0 };
  }

  function save() {
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      const tmp = filePath + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({
        version: 2,
        sendMin: sendPacing.min,
        sendMax: sendPacing.max,
      }, null, 2), 'utf8');
      fs.renameSync(tmp, filePath);
    } catch (_) {
      /* 写盘失败仍保留内存态；下次变更会再试 */
    }
  }

  return {
    getSendPacing: () => ({ ...sendPacing }),
    /** 校验失败返回错误且不改内存态；成功才写盘。 */
    setSendPacing: (next) => {
      const normalized = pacing.normalizeSendPacing(next);
      if (!normalized.ok) return normalized;
      if (normalized.value.min !== sendPacing.min
          || normalized.value.max !== sendPacing.max) {
        sendPacing = normalized.value;
        save();
      }
      return { ok: true, value: { ...sendPacing } };
    },
  };
}
