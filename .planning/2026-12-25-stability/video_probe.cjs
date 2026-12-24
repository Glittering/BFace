#!/usr/bin/env node
'use strict';
// Root-cause isolation for background video pausing in the isolated BFace.
// Only touches the test instance declared in runtime.json (never the user's).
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
    muted: v.muted, volume: v.volume, duration: v.duration, visible: document.visibilityState };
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

async function main() {
  const web = await serve();
  const b = new Browser(runtime.port);
  const call = (m, p = {}, t = 30000) => b.call(m, p, t);
  const api = async (m, p = {}, t = 30000) => {
    const r = await call(m, p, t);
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
      work: Math.round((pm._tabWorkUntil.get(id) || 0) - Date.now()) } : null;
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
  try {
    await b.ready(10000);
    const info = await api('ui.server_info', {}, 10000);
    if (info.pid !== runtime.mainPid || info.pid === 18005) throw new Error('wrong instance ' + JSON.stringify(info));
    const blank = (await api('ui.list_tabs', {}, 10000)).tabs.find((t) => t.id !== tabId && t.id !== 2);
    const opened = await api('ui.new_tab', { url: 'http://127.0.0.1:' + web.port + '/page', show: false }, 30000);
    tabId = opened.tab;
    await pmEval(ins, `
      globalThis.__mev = [];
      const wc = pm.tabs.get(${Number(tabId)}).webContents;
      for (const ev of ['media-started-playing', 'media-paused']) {
        wc.on(ev, () => globalThis.__mev.push({ ev, t: Date.now() }));
      }
      return true;
    `);
    console.log('opened tab', tabId, 'blank', blank && blank.id, 'pid', info.pid);
    await api('ui.set_active_tab', { tab: tabId }, 10000);
    await api('ui.evaluate', { tab: tabId, js: '1+1' }, 10000);
    for (let i = 0; i < 20; i++) {
      await sleep(500);
      const v = await read();
      if (v && v.ready >= 2 && v.duration > 0) break;
    }

    console.log('--- A: active, page muted, full speed');
    await snap('A0');
    await sleep(3000);
    await snap('A1');

    console.log('--- B: background working (BT=false, visible, muted, lease alive)');
    await api('ui.set_active_tab', { tab: blank.id }, 10000);
    await pmEval(ins, `pm.markTabWorking(${tabId}, 30000); return true;`);
    await snap('B0');
    await sleep(3000);
    await snap('B1');

    console.log('--- C: background idle (BT=true, hidden, page muted)');
    await forceExpire();
    await snap('C0');
    await sleep(5000);
    await snap('C1');

    console.log('--- C2: make working again; does Chromium auto-resume the paused video?');
    await pmEval(ins, `pm.markTabWorking(${tabId}, 30000); return true;`);
    await sleep(1500);
    await snap('C2');

    console.log('--- C3: throttle again; does a muted video that was auto-resumed pause again?');
    await forceExpire();
    await snap('C3-0');
    await sleep(3000);
    await snap('C3-1');

    console.log('--- D: background idle, page unmuted but WebContents audio muted');
    const d = await cdpEval(`(() => {
      const v = document.getElementById('v');
      v.muted = false; v.volume = 0.5;
      return v.play().then(() => 'play-ok').catch((e) => 'play-error: ' + e.message);
    })()`);
    console.log('unmute page', JSON.stringify(d));
    await snap('D0');
    await sleep(5000);
    await snap('D1');

    console.log('--- E: background idle, page muted again (expect pause)');
    await cdpEval(`(() => {
      const v = document.getElementById('v');
      v.muted = true;
      return v.play().then(() => 'play-ok').catch((e) => 'play-error: ' + e.message);
    })()`);
    await snap('E0');
    await sleep(5000);
    await snap('E1');
  } finally {
    try { ins.close(); } catch (_) {}
    web.server.closeAllConnections && web.server.closeAllConnections();
    web.server.close();
  }
}

main().then(() => process.exit(process.exitCode || 0)).catch((e) => {
  console.error(e && e.stack || e);
  process.exit(1);
});
