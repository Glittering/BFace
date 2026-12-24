#!/usr/bin/env node
'use strict';
// Verify the real audio routing decision on two live tabs:
//   1) non-active tabs are audio-muted on their webContents,
//   2) only the active tab is unmuted,
//   3) switching active transfers the unmuted gate from old -> new tab.
// A 22 Hz WebAudio oscillator (gain 0.15) makes both tabs actually produce
// audio streams. NOTE: Electron's isCurrentlyAudible() reports that a stream is
// being produced and still returns true while the webContents is muted; it is
// not an "audible output" oracle. The enforced output gate is isAudioMuted(),
// which is the Chromium/Electron mute at the audio service boundary. The tone
// is sub-bass and fully stopped in finally.
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..', '..');
const { Browser } = require(path.join(ROOT, 'tools/browser.cjs'));
const { runtime, sleep, attachInspector, pmEval } = require('./stress_helpers.cjs');
const activeTab = Number(process.env.TEST_AUDIO_ACTIVE || 2);
const otherTab = Number(process.env.TEST_AUDIO_OTHER || 3);
const b = new Browser(runtime.port);
const call = (m, p = {}, t = 15000) => b.call(m, p, t);
async function api(m, p = {}, t = 15000) {
  const r = await call(m, p, t);
  if (r && r.error) throw new Error(m + ': ' + JSON.stringify(r.error));
  return r.result;
}
async function listTabs() {
  const tabs = (await api('ui.list_tabs')).tabs;
  return tabs.map((t) => ({ id: t.id, active: !!t.active, muted: !!t.muted, audible: t.audible, group: t.group }));
}
let inspector;
async function wcStates() {
  return pmEval(inspector, `
    const out = {};
    for (const [id, e] of pm._cdpTabs) {
      const w = e.wc;
      if (!w || w.isDestroyed()) { out[id] = { destroyed: true }; continue; }
      out[id] = { muted: w.isAudioMuted(), audible: w.isCurrentlyAudible(), destroyed: false };
    }
    return out;
  `);
}
async function startOscillator(tabId) {
  const code = `(async () => {
    if (window.__bfaceStressAudio) window.__bfaceStressAudio.stop();
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    gain.gain.value = 0.15;
    osc.frequency.value = 22;
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    window.__bfaceStressAudio = { ctx, osc, gain, stop() { try { osc.stop(); } catch {} try { ctx.close(); } catch {} } };
    try { await ctx.resume(); } catch {}
    return { state: ctx.state, sampleRate: ctx.sampleRate };
  })()`;
  return pmEval(inspector, `
    const e = pm._cdpTabs.get(${Number(tabId)});
    if (!e || !e.wc || e.wc.isDestroyed()) throw new Error('no live webContents for tab ${tabId}');
    return await e.wc.executeJavaScript(${JSON.stringify(code)}, true);
  `);
}
async function stopOscillator(tabId) {
  return pmEval(inspector, `
    const e = pm._cdpTabs.get(${Number(tabId)});
    if (!e || !e.wc || e.wc.isDestroyed()) return false;
    return await e.wc.executeJavaScript("(() => { if (window.__bfaceStressAudio) window.__bfaceStressAudio.stop(); return true; })()", true);
  `);
}
function row(label, tabs, wc) {
  const t = tabs.find((x) => x.id === activeTab) || {};
  return {
    label,
    activeTab: t.id,
    activeTabReportsActive: t.active,
    activeTabMuted: t.muted,
    activeWcMuted: wc[activeTab] && wc[activeTab].muted,
    otherTabReportsMuted: tabs.find((x) => x.id === otherTab).muted,
    otherWcMuted: wc[otherTab] && wc[otherTab].muted,
    activeAudible: wc[activeTab] && wc[activeTab].audible,
    otherAudible: wc[otherTab] && wc[otherTab].audible,
    allOthersMuted: tabs.filter((x) => x.id !== activeTab).every((x) => x.muted === true),
    unmutedIds: tabs.filter((x) => x.muted === false).map((x) => x.id),
  };
}
const results = [];
let ok = true;
const check = (name, cond, detail) => {
  console.log((cond ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' ' + JSON.stringify(detail) : ''));
  if (!cond) ok = false;
};
(async () => {
  await b.ready(10000);
  const info = await api('ui.server_info', {}, 10000);
  if (info.pid !== runtime.mainPid) throw new Error('wrong instance');
  inspector = await attachInspector();
  await api('ui.set_active_tab', { tab: activeTab });
  await sleep(800);
  let tabs = await listTabs();
  let wc = await wcStates();
  const r1 = row('before-audio', tabs, wc);
  results.push(r1);
  check('only active tab unmuted after activation', tabs.find((x) => x.id === activeTab).muted === false && r1.allOthersMuted, r1);
  check('webContents audio-muted flags agree with tab policy', wc[activeTab].muted === false && wc[otherTab].muted === true, { active: wc[activeTab], other: wc[otherTab] });
  const a0 = await startOscillator(activeTab);
  const o0 = await startOscillator(otherTab);
  console.log('oscillators started', JSON.stringify({ active: a0, other: o0 }));
  await sleep(1500);
  tabs = await listTabs();
  wc = await wcStates();
  const r2 = row('active-has-audio', tabs, wc);
  results.push(r2);
  check('active tab has a running audio stream and is unmuted', wc[activeTab] && wc[activeTab].audible === true && wc[activeTab].muted === false, wc[activeTab]);
  check('background tab has a running but audio-muted stream', wc[otherTab] && wc[otherTab].audible === true && wc[otherTab].muted === true, wc[otherTab]);
  await api('ui.set_active_tab', { tab: otherTab });
  await sleep(1500);
  tabs = await listTabs();
  wc = await wcStates();
  const r3 = row('after-switch', tabs, wc);
  results.push(r3);
  check('after switch: new active unmuted, old active muted', wc[otherTab].muted === false && wc[activeTab].muted === true, { old: wc[activeTab], new: wc[otherTab] });
  check('after switch: audio streams stay live, mute gate follows active tab', wc[otherTab].audible === true && wc[activeTab].audible === true, { old: wc[activeTab], new: wc[otherTab] });
  await stopOscillator(activeTab);
  await stopOscillator(otherTab);
  await api('ui.set_active_tab', { tab: activeTab });
  await sleep(1500);
  tabs = await listTabs();
  wc = await wcStates();
  check('after stopping: both probe streams are gone and active-only mute stays on', wc[activeTab].muted === false && wc[otherTab].muted === true && wc[otherTab].audible === false && wc[activeTab].audible === false, { active: wc[activeTab], other: wc[otherTab] });
  fs.writeFileSync(path.join(__dirname, 'audio_probe.json'), JSON.stringify({ at: new Date().toISOString(), ok, activeTab, otherTab, results, tabs, wc }, null, 2) + '\n');
  inspector.close();
  b.close();
  console.log(ok ? 'AUDIO_PROBE_OK' : 'AUDIO_PROBE_FAILED');
  process.exitCode = ok ? 0 : 1;
})().catch(async (e) => {
  console.error('FATAL', e && e.stack || e);
  try { if (inspector) { await stopOscillator(activeTab); await stopOscillator(otherTab); } } catch {}
  try { if (inspector) inspector.close(); } catch {}
  try { b.close(); } catch {}
  process.exitCode = 1;
});
