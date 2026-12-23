import fs from 'node:fs';
import path from 'node:path';
import pacing from '../shared/ai_pacing.cjs';

// 页内 Web AI 的持久设置。以后有新设置也放这里，不把每个偏好都塞进
// ai_default.json（它只负责默认 AI 平台）。坏文件静默回到“不等待”。
export function createAiAgentSettingsStore(filePath) {
  let sendPacing = { interval: 0, jitter: 0 };
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const normalized = pacing.normalizeSendPacing({
      interval: parsed && parsed.sendInterval,
      jitter: parsed && parsed.sendJitter,
    });
    if (normalized.ok) sendPacing = normalized.value;
  } catch (_) {
    sendPacing = { interval: 0, jitter: 0 };
  }

  function save() {
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      const tmp = filePath + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({
        version: 1,
        sendInterval: sendPacing.interval,
        sendJitter: sendPacing.jitter,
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
      if (normalized.value.interval !== sendPacing.interval
          || normalized.value.jitter !== sendPacing.jitter) {
        sendPacing = normalized.value;
        save();
      }
      return { ok: true, value: { ...sendPacing } };
    },
  };
}
