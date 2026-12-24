#!/usr/bin/env node
'use strict';
// Live check for the media hysteresis fix in the isolated BFace.
// A previously visible, always-muted video must keep playing after being hidden;
// once paused it returns to Chromium throttling, and a hidden-start video must stay hidden+throttled.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const ROOT = path.resolve(__dirname, '..', '..');
const { Browser } = require(path.join(ROOT, 'tools/browser.cjs'));
const { runtime, sleep, attachInspector, pmEval } = require(
  path.join(__dirname, '..', '2026-12-25-perf-audit', 'stress_helpers.cjs'));

const VIDEO = path.join(ROOT, 'docs', 'marketing', 'demo_vertical.mp4');
const HTML = `<!doctype html><html><head><meta charset="utf-8"></head><body>
<video id="v" src="/video" muted autoplay loop playsinline preload="auto"></video>
<script>
window.__vr = () => {
  const v = document.getElementById('v');
  return { t: v.currentTime, paused: v.paused, ended: v.ended, ready: v.readyState,
    muted: v.muted, volume: v.volume, duration: v.duration, vis: document.visibilityState };
};
</script></body></html>`;

function serve() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1');
      if (u.pathname === '/page') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end(HTML);
      }
      if (u.pathname === '/video') {
        const stat = fs.statSync(VIDEO);
        res.writeHead(200, { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': stat.size });
        return fs.createReadStream(VIDEO).pipe(res);
      }
      res.writeHead(404); res.end('not found');
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}
function closeAll(ins, web) {
  try { ins.close(); } catch (_) {}
  try { web.server.closeAllConnections && web.server.closeAllConnections(); web.server.close(); } catch (_) {}
}
function assert(cond, label, details) {
  console.log((cond ? 'PASS ' : 'FAIL ') + label + (details !== undefined ? ' ' + JSON.stringify(details) : ''));
  if (!cond) process.exitCode = 1;
}

async function main() {
  const web = await serve();
  const b = new Browser(runtime.port);
  const call = async (m, p = {}, t = 30000) => {
    const r = await b.call(m, p, t);
    if (r && r.error) throw new Error(m + ': ' + JSON.stringify(r.error));
    return r.result;
  };
  const ins = await attachInspector();
  let tabId = null;
  const cdpEval = (expr) => pmEval(ins, `
    const entry = pm._cdpTabs && pm._cdpTabs.get(${Number(tabId)});
    if (!entry) return { error: 'no-cdp-entry' };
    try {
      const r = await entry.wc.debugger.sendCommand('Runtime.evaluate', {
        expression: ${JSON.stringify(expr)}, returnByValue: true, awaitPromise: true,
      });
      return r && r.result ? r.result.value : r;
    } catch (e) { return { error: String((e && e.message) || e) }; }
  `);
  const read = () => cdpEval('window.__vr && window.__vr()');
  const tabState = () => pmEval(ins, `
    const id = ${Number(tabId)}, w = pm.tabs.get(id);
    return w ? { active: pm.activeTab === id, bt: w.webContents.getBackgroundThrottling(),
      muted: w.webContents.isAudioMuted(), visible: w.getVisible(),
      work: Math.round((pm._tabWorkUntil.get(id) || 0) - Date.now()),
      media: pm._tabMediaPlaying && pm._tabMediaPlaying.has(id) } : null;
  `);
  const snap = async (label) => {
    const [v, s, ev] = await Promise.all([read(), tabState(), pmEval(ins, 'return globalThis.__mev || []')]);
    console.log(label, JSON.stringify({ v, s, ev }));
    return { v, s };
  };
  const forceExpire = () => pmEval(ins, `
    pm._tabWorkUntil.set(${Number(tabId)}, 0); pm._applyTabActivity(${Number(tabId)});
    return true;
  `);
  const pauser = (expr) => cdpEval(expr);
  try {
    await b.ready(10000);
    const info = await call('ui.server_info', {}, 10000);
    if (info.pid !== runtime.mainPid) throw new Error('wrong instance ' + JSON.stringify(info));
    const before = await call('ui.list_tabs', {}, 10000);
    const blank = before.tabs.find((t) => !t.url || /^about:blank/.test(t.url)) || before.tabs[0];
    if (!blank) throw new Error('no blank tab to switch to');
    const opened = await call('ui.new_tab', { url: 'http://127.0.0.1:' + web.port + '/page', show: false }, 30000);
    tabId = opened.tab;
    await pmEval(ins, `
      globalThis.__mev = [];
      const wc = pm.tabs.get(${Number(tabId)}).webContents;
      for (const ev of ['media-started-playing', 'media-paused']) {
        wc.on(ev, () => globalThis.__mev.push({ ev, t: Date.now() }));
      }
      return true;
    `);
    console.log('opened tab', tabId, 'blank', blank.id, 'pid', info.pid);
    await call('ui.set_active_tab', { tab: tabId }, 10000);
    for (let i = 0; i < 40; i++) {
      await sleep(250);
      const v = await read();
      if (v && v.ready >= 2 && v.duration > 1) break;
    }
    const a0 = await snap('A0 active');
    await sleep(2500);
    const a1 = await snap('A1 active');
    assert(a1.v && !a1.v.paused && a1.v.t !== a0.v.t, 'A active video advances', { t0: a0.v.t, t1: a1.v.t });
    assert(a1.s && a1.s.media === true, 'A media state recorded');

    await forceExpire(); // lease gone while still active; next transition must use hysteresis
    await call('ui.set_active_tab', { tab: blank.id }, 10000);
    await sleep(500);
    const b0 = await snap('B0 background (was visible playing)');
    await sleep(2500);
    const b1 = await snap('B1 background (was visible playing)');
    assert(b1.s && b1.s.bt === false, 'B background video tab stays un-throttled');
    assert(b1.v && !b1.v.paused && b1.v.t !== b0.v.t, 'B background video continues playing', { t0: b0.v.t, t1: b1.v.t });
    assert(b1.s && b1.s.active === false && b1.s.muted === true, 'B only background output is muted');
    const bm = (await pmEval(ins, 'return Math.round(pm._tabWorkUntil.get(' + Number(tabId) + ') - Date.now())'));
    await sleep(150);

    await pauser(`(() => { document.getElementById('v').pause(); return 'paused'; })()`);
    await sleep(500);
    const c0 = await snap('C0 paused in background');
    assert(c0.v && c0.v.paused === true, 'C video is paused by page');
    assert(c0.s && c0.s.bt === true, 'C once media pauses, background tab is throttled');
    assert(c0.v && c0.v.vis === 'hidden', 'C paused background page is hidden');

    const playHidden = await pauser(`(() => { const v=document.getElementById('v'); return v.play().then(()=> 'play-ok').catch((e)=>'play-error: '+e.message); })()`);
    await sleep(500);
    const d0 = await snap('D0 hidden-start playback');
    assert(playHidden === 'play-ok', 'D hidden autoplay play attempt', playHidden);
    assert(d0.s && d0.s.bt === false && d0.s.active === false && d0.s.muted === true, 'D hidden-start playback stays full-speed and still muted');
    assert(d0.v && !d0.v.paused, 'D hidden-start video plays');
    await sleep(2500);
    const d1 = await snap('D1 hidden-start playback');
    const dAdvance = (d1.v.t - d0.v.t + d1.v.duration) % d1.v.duration;
    assert(d1.v && !d1.v.paused && dAdvance > 1.5, 'D hidden-start video advances ~1x', { advance: dAdvance, t0: d0.v.t, t1: d1.v.t });

    await pmEval(ins, `pm.markTabWorking(${Number(tabId)}); return true;`);
    await sleep(500);
    const e0 = await snap('E0 working');
    assert(e0.s && e0.s.bt === false, 'E working makes the hidden page full speed');
    await sleep(6200);
    const e1 = await snap('E1 working lease expired while playing');
    assert(e1.s && e1.s.media === true && e1.s.bt === false, 'E media lease expiry keeps full speed');
    assert(e1.v && !e1.v.paused, 'E video still playing after lease expiry');

    await pauser(`(() => { document.getElementById('v').pause(); return 'paused'; })()`);
    await sleep(500);
    const f0 = await snap('F paused after working');
    assert(f0.s && f0.s.bt === true && f0.v.vis === 'hidden', 'F pause returns the background tab to throttled/hidden');
  } finally {
    try { if (tabId !== null) await pmEval(ins, `return true;`); } catch (_) {}
    closeAll(ins, web);
  }
}
main().then(() => process.exit(process.exitCode || 0)).catch((e) => {
  console.error(e && e.stack || e);
  process.exit(1);
});
