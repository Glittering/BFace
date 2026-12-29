// tests/test_tab_activity.js — 标签活动节流的纯策略（shared/tab_activity.cjs）
//
// 只有一个问题：这一页现在该不该按 Chromium 默认后台策略节流。
// 判据是"没有一条 awake 理由才节流"：active / working 租约 / 媒体在播 /
// 手动长活(keepAlive) / 全局长活(keepAliveAll)；legacy 是显式逃生阀。
// 理由各有各的回收规则（状态分开记），这里只测合并判据。
import { describe, it, expect } from 'vitest';
import tabActivity from '../src/shared/tab_activity.cjs';

const {
  shouldThrottle, awakeReasons, readPolicy, readWorkTtlMs, DEFAULT_WORK_TTL_MS,
  REASON_ACTIVE, REASON_WORKING, REASON_MEDIA, REASON_KEEP_ALIVE, REASON_KEEP_ALIVE_ALL, REASON_LEGACY,
} = tabActivity;

describe('TA 开关', () => {
  it('TA-1 默认 full；只有显式 legacy 才回退旧策略', () => {
    expect(readPolicy({})).toBe('full');
    expect(readPolicy({ AI_BROWSER_TAB_THROTTLE_POLICY: '' })).toBe('full');
    expect(readPolicy({ AI_BROWSER_TAB_THROTTLE_POLICY: 'full' })).toBe('full');
    expect(readPolicy({ AI_BROWSER_TAB_THROTTLE_POLICY: ' LEGACY ' })).toBe('legacy');
  });

  it('TA-2 租约默认 60s；正数生效，非法/非正数回落默认', () => {
    expect(DEFAULT_WORK_TTL_MS).toBe(60_000);
    expect(readWorkTtlMs({})).toBe(60_000);
    expect(readWorkTtlMs({ AI_BROWSER_TAB_WORK_MS: '1500' })).toBe(1500);
    for (const bad of ['', '0', '-5', 'NaN', 'abc']) {
      expect(readWorkTtlMs({ AI_BROWSER_TAB_WORK_MS: bad }), bad).toBe(60_000);
    }
  });
});

describe('TA 节流判据', () => {
  it('TA-3 active 永远全速：即使租约为空/为 0', () => {
    expect(shouldThrottle({ policy: 'full', isActive: true, workUntil: 0, now: 100 })).toBe(false);
  });

  it('TA-4 非 active 页只在 working 租约内全速；到期（含刚好到点）就节流', () => {
    expect(shouldThrottle({ policy: 'full', isActive: false, workUntil: 100, now: 99 })).toBe(false);
    expect(shouldThrottle({ policy: 'full', isActive: false, workUntil: 100, now: 100 })).toBe(true);
    expect(shouldThrottle({ policy: 'full', isActive: false, workUntil: 100, now: 101 })).toBe(true);
    expect(shouldThrottle({ policy: 'full', isActive: false, workUntil: 0, now: 0 })).toBe(true);
  });

  it('TA-5 legacy 对所有页都不节流（只用于回退旧行为）', () => {
    expect(shouldThrottle({ policy: 'legacy', isActive: false, workUntil: 0, now: 100 })).toBe(false);
  });
});

describe('TA awake 理由（长活 / 媒体并入同一条判据）', () => {
  it('TA-6 什么理由都没有 → 节流，awakeReasons 为空', () => {
    const o = { policy: 'full', now: 100 };
    expect(awakeReasons(o)).toEqual([]);
    expect(shouldThrottle(o)).toBe(true);
  });

  it('TA-7 keepAlive 是声明式意图：租约过期 / 没有 active 也一直全速', () => {
    const o = { policy: 'full', keepAlive: true, isActive: false, workUntil: 0, now: 9_999_999 };
    expect(awakeReasons(o)).toEqual([REASON_KEEP_ALIVE]);
    expect(shouldThrottle(o)).toBe(false);
  });

  it('TA-8 keepAliveAll 对任何页生效（含没有其它理由的后台页）', () => {
    const o = { policy: 'full', keepAliveAll: true, isActive: false };
    expect(awakeReasons(o)).toEqual([REASON_KEEP_ALIVE_ALL]);
    expect(shouldThrottle(o)).toBe(false);
  });

  it('TA-9 mediaPlaying 是自动理由：在播即全速，停了立刻回节流（不写 keepAlive）', () => {
    const playing = { policy: 'full', mediaPlaying: true };
    expect(awakeReasons(playing)).toEqual([REASON_MEDIA]);
    expect(shouldThrottle(playing)).toBe(false);
    const paused = { policy: 'full', mediaPlaying: false };
    expect(shouldThrottle(paused)).toBe(true);
  });

  it('TA-10 多个理由同时成立时全部列出，顺序即展示优先级', () => {
    const o = {
      policy: 'full', keepAlive: true, keepAliveAll: true, mediaPlaying: true,
      isActive: true, workUntil: 200, now: 100,
    };
    expect(awakeReasons(o)).toEqual([
      REASON_KEEP_ALIVE, REASON_KEEP_ALIVE_ALL, REASON_MEDIA, REASON_ACTIVE, REASON_WORKING,
    ]);
    expect(shouldThrottle(o)).toBe(false);
  });

  it('TA-11 legacy 也是一个理由（排在最后），不会被误当成节流', () => {
    expect(awakeReasons({ policy: 'legacy', now: 100 })).toEqual([REASON_LEGACY]);
  });
});
