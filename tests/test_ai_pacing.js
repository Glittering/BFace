// tests/test_ai_pacing.js — Web AI 发送间隔：两位小数校验、随机精度和持久化。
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
  it('P-1 校验秒数：最多两位小数、0-3600 秒、随机不能大于间隔', () => {
    expect(pacing.normalizeSendPacing({ interval: '5', jitter: '1' }))
      .toEqual({ ok: true, value: { interval: 5, jitter: 1 } });
    expect(pacing.normalizeSendPacing({ interval: '.5', jitter: '.25' }))
      .toEqual({ ok: true, value: { interval: 0.5, jitter: 0.25 } });
    expect(pacing.normalizeSendPacing({ interval: '3600.00', jitter: '0' }).ok).toBe(true);
    expect(pacing.normalizeSendPacing({ interval: '5.123', jitter: '1' }))
      .toEqual({ ok: false, error: 'invalid_interval' });
    expect(pacing.normalizeSendPacing({ interval: '5', jitter: '1.001' }))
      .toEqual({ ok: false, error: 'invalid_jitter' });
    expect(pacing.normalizeSendPacing({ interval: '2', jitter: '2.01' }))
      .toEqual({ ok: false, error: 'jitter_exceeds_interval' });
    expect(pacing.normalizeSendPacing({ interval: '-1', jitter: '0' })).toEqual({ ok: false, error: 'invalid_interval' });
    expect(pacing.normalizeSendPacing({ interval: '3600.01', jitter: '0' })).toEqual({ ok: false, error: 'invalid_interval' });
    expect(pacing.normalizeSendPacing({ interval: 'abc', jitter: '0' })).toEqual({ ok: false, error: 'invalid_interval' });
  });

  it('P-2 随机延迟是区间内的整毫秒，按 0.01 秒取点且包含两端', () => {
    const p = { interval: 5, jitter: 1 };
    expect(pacing.sampleSendDelayMs(p, () => 0)).toBe(4000);
    expect(pacing.sampleSendDelayMs(p, () => 0.5)).toBe(5000);
    expect(pacing.sampleSendDelayMs(p, () => 1)).toBe(6000);
    expect(pacing.sampleSendDelayMs({ interval: 5, jitter: 0 }, () => 0.99)).toBe(5000);
    expect(pacing.sampleSendDelayMs({ interval: 0, jitter: 0 }, () => 0.99)).toBe(0);

    const seen = new Set();
    for (let i = 0; i < 2000; i++) {
      const ms = pacing.sampleSendDelayMs(p, () => i / 2000);
      expect(ms).toBeGreaterThanOrEqual(4000);
      expect(ms).toBeLessThanOrEqual(6000);
      expect(ms % 10).toBe(0);
      seen.add(ms);
    }
    expect(seen.size).toBeGreaterThan(100);
  });

  it('P-3 设置持久化；校验失败不改内存和文件；损坏文件回默认', () => {
    const file = tmpFile();
    const store = createAiAgentSettingsStore(file);
    expect(store.getSendPacing()).toEqual({ interval: 0, jitter: 0 });
    expect(store.setSendPacing({ interval: '5.5', jitter: '1.25' }))
      .toEqual({ ok: true, value: { interval: 5.5, jitter: 1.25 } });
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toMatchObject({
      version: 1, sendInterval: 5.5, sendJitter: 1.25,
    });
    expect(store.setSendPacing({ interval: '5.123', jitter: '1' }).ok).toBe(false);
    expect(store.getSendPacing()).toEqual({ interval: 5.5, jitter: 1.25 });
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).sendInterval).toBe(5.5);
    expect(createAiAgentSettingsStore(file).getSendPacing()).toEqual({ interval: 5.5, jitter: 1.25 });

    fs.writeFileSync(file, '{broken', 'utf8');
    expect(createAiAgentSettingsStore(file).getSendPacing()).toEqual({ interval: 0, jitter: 0 });
    fs.writeFileSync(file, JSON.stringify({ sendInterval: 5, sendJitter: 9 }), 'utf8');
    expect(createAiAgentSettingsStore(file).getSendPacing()).toEqual({ interval: 0, jitter: 0 });
  });
});
