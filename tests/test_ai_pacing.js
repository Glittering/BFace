// tests/test_ai_pacing.js — Web AI 发送间隔：最小/最大两位小数校验、0.01 秒取点和持久化。
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createAiAgentSettingsStore } from '../src/main/ai_agent_settings.js';

const nodeRequire = createRequire(import.meta.url);
const pacing = nodeRequire('../src/shared/ai_pacing.cjs');

const dirs = [];
function tmpFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bface-pacing-'));
  dirs.push(dir);
  return path.join(dir, 'ai_agent_settings.json');
}

afterEach(() => {
  while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true });
});

describe('Web AI 发送间隔', () => {
  it('P-1 校验最小/最大秒数：最多两位小数、0-3600 秒、最小不能大于最大', () => {
    expect(pacing.normalizeSendPacing({ min: '4', max: '6' }))
      .toEqual({ ok: true, value: { min: 4, max: 6 } });
    expect(pacing.normalizeSendPacing({ min: '.5', max: '1.25' }))
      .toEqual({ ok: true, value: { min: 0.5, max: 1.25 } });
    expect(pacing.normalizeSendPacing({ min: '0', max: '3600.00' }).ok).toBe(true);
    expect(pacing.normalizeSendPacing({ min: '5.123', max: '6' }))
      .toEqual({ ok: false, error: 'invalid_min' });
    expect(pacing.normalizeSendPacing({ min: '4', max: '6.001' }))
      .toEqual({ ok: false, error: 'invalid_max' });
    expect(pacing.normalizeSendPacing({ min: '6', max: '5' }))
      .toEqual({ ok: false, error: 'min_exceeds_max' });
    expect(pacing.normalizeSendPacing({ min: '-1', max: '6' })).toEqual({ ok: false, error: 'invalid_min' });
    expect(pacing.normalizeSendPacing({ min: '0', max: '3600.01' })).toEqual({ ok: false, error: 'invalid_max' });
    expect(pacing.normalizeSendPacing({ min: 'abc', max: '6' })).toEqual({ ok: false, error: 'invalid_min' });
    expect(pacing.normalizeSendPacing({ min: '4', max: 'abc' })).toEqual({ ok: false, error: 'invalid_max' });
  });

  it('P-2 延迟在最小–最大之间按 0.01 秒等概率取点，包含两端', () => {
    const p = { min: 4, max: 6 };
    expect(pacing.sampleSendDelayMs(p, () => 0)).toBe(4000);
    expect(pacing.sampleSendDelayMs(p, () => 0.5)).toBe(5000);
    expect(pacing.sampleSendDelayMs(p, () => 1)).toBe(6000);
    expect(pacing.sampleSendDelayMs({ min: 5, max: 5 }, () => 0.99)).toBe(5000);
    expect(pacing.sampleSendDelayMs({ min: 0, max: 0 }, () => 0.99)).toBe(0);

    const seen = new Set();
    for (let i = 0; i < 2000; i++) {
      const ms = pacing.sampleSendDelayMs(p, () => i / 2000);
      expect(ms).toBeGreaterThanOrEqual(4000);
      expect(ms).toBeLessThanOrEqual(6000);
      expect(ms % 10).toBe(0);
      seen.add(ms);
    }
    expect(seen.size).toBe(201);
  });

  it('P-3 设置持久化；校验失败不改内存和文件；损坏文件回默认', () => {
    const file = tmpFile();
    const store = createAiAgentSettingsStore(file);
    expect(store.getSendPacing()).toEqual({ min: 0, max: 0 });
    expect(store.setSendPacing({ min: '5.5', max: '6.75' }))
      .toEqual({ ok: true, value: { min: 5.5, max: 6.75 } });
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({
      version: 2, sendMin: 5.5, sendMax: 6.75,
    });
    expect(store.setSendPacing({ min: '5.123', max: '6' }).ok).toBe(false);
    expect(store.getSendPacing()).toEqual({ min: 5.5, max: 6.75 });
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).sendMin).toBe(5.5);
    expect(createAiAgentSettingsStore(file).getSendPacing()).toEqual({ min: 5.5, max: 6.75 });

    fs.writeFileSync(file, '{broken', 'utf8');
    expect(createAiAgentSettingsStore(file).getSendPacing()).toEqual({ min: 0, max: 0 });
  });

  it('P-4 旧版 interval ± jitter 设置自动换算成 min/max；非法旧值回默认', () => {
    const legacy = tmpFile();
    fs.writeFileSync(legacy, JSON.stringify({ version: 1, sendInterval: 5.5, sendJitter: 1.25 }), 'utf8');
    expect(createAiAgentSettingsStore(legacy).getSendPacing()).toEqual({ min: 4.25, max: 6.75 });

    fs.writeFileSync(legacy, JSON.stringify({ sendInterval: 5, sendJitter: 9 }), 'utf8');
    expect(createAiAgentSettingsStore(legacy).getSendPacing()).toEqual({ min: 0, max: 0 });
  });
});
