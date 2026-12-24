// tests/test_tab_activity.js — 标签活动节流的纯策略（shared/tab_activity.cjs）
//
// 只有一个问题：这一页现在该不该按 Chromium 默认后台策略节流。
// active 永远不节流；working 租约内不节流；其余（含人/agent 的 idle 页）都节流。
// legacy 是显式逃生阀，只用于 A/B 对照，不是默认真实路径。
import { describe, it, expect } from 'vitest';
import tabActivity from '../src/shared/tab_activity.cjs';

const { shouldThrottle, readPolicy, readWorkTtlMs, DEFAULT_WORK_TTL_MS } = tabActivity;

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
