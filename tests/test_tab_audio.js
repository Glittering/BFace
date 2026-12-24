// tests/test_tab_audio.js — 谁的声音能出喇叭（shared/tab_audio.cjs）
//
// 规则：只有当前前台激活的标签页可以出声，其余全部静音（与 tab 归属无关）。
// 写反了有两种相反的坏结果：全静音 → 人在看的视频没声音；全放开 → 后台页一起响。
// 所以既钉"前台有声""后台必静音"，也钉"是否主动静音不看 human/agent 归属"。
import { describe, it, expect } from 'vitest';
import tabAudio from '../src/shared/tab_audio.cjs';
import tabGroup from '../src/shared/tab_group.cjs';

const { shouldMute, bgMuteEnabled } = tabAudio;
const HUMAN = tabGroup.HUMAN_GROUP;

describe('AU 开关', () => {
  it('AU-1 默认开；显式 0/false/off/no 才关', () => {
    expect(bgMuteEnabled({})).toBe(true);
    expect(bgMuteEnabled({ AI_BROWSER_BG_MUTE: '' })).toBe(true);
    expect(bgMuteEnabled({ AI_BROWSER_BG_MUTE: '1' })).toBe(true);
    for (const off of ['0', 'false', 'off', 'no', ' OFF ']) {
      expect(bgMuteEnabled({ AI_BROWSER_BG_MUTE: off }), off).toBe(false);
    }
  });
});

describe('AU 静音判据', () => {
  it('AU-2 人眼前那一页永远有声', () => {
    expect(shouldMute({ tabId: 3, activeTab: 3, group: 'agent:s1', enabled: true })).toBe(false);
  });

  it('AU-3 非前台的 agent 页静音', () => {
    expect(shouldMute({ tabId: 4, activeTab: 3, group: 'agent:s1', enabled: true })).toBe(true);
  });

  it('AU-4 非前台的人自己开的页也必须静音：判据只认前台激活，不认归属', () => {
    expect(shouldMute({ tabId: 2, activeTab: 3, group: HUMAN, enabled: true })).toBe(true);
    expect(shouldMute({ tabId: 2, activeTab: 3, group: undefined, enabled: true })).toBe(true);
  });

  it('AU-5 activeTab 还没定（空窗口）时没有任何页在前台，全部静音', () => {
    expect(shouldMute({ tabId: 1, activeTab: null, group: 'agent:s1', enabled: true })).toBe(true);
    expect(shouldMute({ tabId: 1, activeTab: null, group: HUMAN, enabled: true })).toBe(true);
    expect(shouldMute({ tabId: null, activeTab: null, group: 'agent:s1', enabled: true })).toBe(false);
  });

  it('AU-6 开关关掉时谁都不静音', () => {
    expect(shouldMute({ tabId: 4, activeTab: 3, group: 'agent:s1', enabled: false })).toBe(false);
  });

  it('AU-7 enabled 不传时读环境变量（进程里 AI_BROWSER_BG_MUTE=0 就是一条都不静音）', () => {
    const saved = process.env.AI_BROWSER_BG_MUTE;
    process.env.AI_BROWSER_BG_MUTE = '0';
    try {
      expect(shouldMute({ tabId: 4, activeTab: 3, group: 'agent:s1' })).toBe(false);
    } finally {
      if (saved === undefined) delete process.env.AI_BROWSER_BG_MUTE;
      else process.env.AI_BROWSER_BG_MUTE = saved;
    }
  });

  it('AU-8 回执只在静音时给字段（没静音的页不该带噪音）', () => {
    expect(tabAudio.muteField(true)).toEqual({ muted: true });
    expect(tabAudio.muteField(false)).toEqual({});
    expect(tabAudio.muteField(undefined)).toEqual({});
  });
});
