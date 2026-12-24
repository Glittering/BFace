#!/usr/bin/env node
'use strict';
// What happens when a still-background tab starts a muted video after its work lease expired?
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const ROOT = path.resolve(__dirname, '..', '..');
const { Browser } = require(path.join(ROOT, 'tools/browser.cjs'));
const { runtime, sleep, attachInspector, pmEval } = require(
  path.join(__dirname, '..', '2026-12-25-perf-audit', 'stress_helpers.cjs'));

const VIDEO = path.join(ROOT, 'docs', 'marketing', 'demo_vertical.mp4');
const HTML = `<!doctype html><html><head><meta charset="utf-8"></head><body>
<video id="v" src="/video" muted loop playsinline preload="auto"></video>
<script>
window.__playTry = null;
window.__vr = () => {
  const v = document.getElementById('v');
  return { t: v.currentTime, paused: v.paused, ended: v.ended, ready: v.readyState,
    muted: v.muted, volume: v.volume, duration: v.duration, visible: document.visibilityState,
    playTry: window.__playTry, ua: navigator.userActivation && navigator.userActivation.hasBeenActive };
};
setTimeout(() => {
  const v = document.getElementById('v');
  window.__playTry = 'called';
  v.play().then(() => { window.__playTry = 'ok'; }).catch((e) => { window.__playTry = 'error:' + e.message; });
}, 8000);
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
  try {
    await b.ready(10000);
    const info = await api('ui.server_info', {}, 10000);
    if (info.pid !== runtime.mainPid) throw new Error('wrong instance ' + JSON.stringify(info));
    const tabs0 = (await api('ui.list_tabs', {}, 10000)).tabs;
    const active0 = tabs0.find((t) => t.active);
    const opened = await api('ui.new_tab', { url: 'http://127.0.0.1:' + web.port + '/page', show: false }, 30000);
    const tabId = opened.tab;
    console.log('opened tab', tabId, 'current active', active0 && active0.id, 'pid', info.pid, 'ttl', runtime.workTtlMs);

    await pmEval(ins, `
      globalThis.__mev = [];
      const wc = pm.tabs.get(${Number(tabId)}).webContents;
      for (const ev of ['media-started-playing', 'media-paused']) {
        wc.on(ev, () => globalThis.__mev.push({ ev, t: Date.now() }));
      }
      return true;
    `);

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
    const state = () => pmEval(ins, `
      const id = ${Number(tabId)}, w = pm.tabs.get(id);
      return w ? { active: pm.activeTab === id, bt: w.webContents.getBackgroundThrottling(),
        muted: w.webContents.isAudioMuted(), visible: w.getVisible(),
        work: Math.round((pm._tabWorkUntil.get(id) || 0) - Date.now()) } : null;
    `);
    const snap = async (label) => {
      const [v, s, ev] = await Promise.all([read(), state(), pmEval(ins, 'return globalThis.__mev || []')]);
      console.log(label, JSON.stringify({ v, s, ev }));
      return { v, s };
    };

    for (let i = 0; i < 16; i++) {
      await sleep(1000);
      await snap('t+' + (i + 1) + 's');
    }

    console.log('--- after it is paused, give a working lease (simulates media-started handler unthrottling)');
    await pmEval(ins, `pm.markTabWorking(${Number(tabId)}, 30000); return true;`);
    await sleep(1200);
    await snap('after-lease');
    await sleep(2500);
    await snap('after-lease+2.5s');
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
