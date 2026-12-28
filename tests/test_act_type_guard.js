// tests/test_act_type_guard.js — P0-3：type 落在"可聚焦但不可编辑"目标上时，
// 拒绝必须给出路（而不是一句无信息的 "Not a text input"）。
// 真实故障链：DSM 容器终端聚合成 role=text + actions:['focus'] 之后，agent 看得见、
// 能 focus，下一步最自然的就是 type —— type 到非可编辑目标是做不到的，但错误必须
// 告诉它改用 press + keys（K-07 实测：keyDown 带 text 在 focusable div 上会触发
// keypress，终端式控件据此读字符）。
// @vitest-environment jsdom
import { describe, it, expect, beforeAll } from 'vitest';

let actions;
beforeAll(async () => {
  const mod = await import('../src/preload/actions.cjs');
  actions = mod.default || mod;
});

describe('P0-3 type 对不可编辑目标给出可执行的出路', () => {
  it('TA-1: 可聚焦文本表面拒绝 type，说明不可编辑且指向 press + keys，目标内容不变', () => {
    document.body.innerHTML = '<div id="surf" data-ai-id="surf" tabindex="0"><span>&gt;</span><span>l</span><span>s</span></div>';
    const surf = document.getElementById('surf');
    const before = surf.textContent;
    const r = actions.executeAction('surf', 'type', { text: 'ls -la' });
    expect(r.success).toBe(false);
    expect(r.error).toMatch(/not editable/i);
    expect(r.error + ' ' + (r.hint || '')).toMatch(/press/i);
    expect(r.error + ' ' + (r.hint || '')).toMatch(/keys/i);
    expect(typeof r.hint).toBe('string');
    expect(surf.textContent).toBe(before);
  });

  it('TA-2: 普通 div 也一样拿到 hint（不是只有文本表面特判）', () => {
    document.body.innerHTML = '<div id="plain" data-ai-id="plain">hello</div>';
    const r = actions.executeAction('plain', 'type', { text: 'x' });
    expect(r.success).toBe(false);
    expect(r.hint).toMatch(/editable/i);
  });

  it('TA-3: 对照 —— input 仍然是可用的 type 目标（不误伤正常路径）', () => {
    document.body.innerHTML = '<input id="fld" data-ai-id="fld" type="text">';
    const r = actions.executeAction('fld', 'type', { text: 'ok' });
    expect(r.success).toBe(true);
    expect(document.getElementById('fld').value).toBe('ok');
  });
});