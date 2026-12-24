#!/usr/bin/env node
'use strict';
// Background stability + CPU/memory stress for the isolated fixed BFace instance.
// Never call ui.evaluate/get_tree on the stability tab while measuring it: every
// page RPC renews the working lease. Read its state through main-process CDP.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { execFileSync } = require('node:child_process');
const ROOT = path.resolve(__dirname, '..', '..');
const { Browser } = require(path.join(ROOT, 'tools/browser.cjs'));
const { WebSocketServer } = require(path.join(ROOT, 'node_modules/ws'));
const { runtime, sleep, attachInspector, pmEval } = require(path.join(__dirname, '..', '2026-12-25-perf-audit', 'stress_helpers.cjs'));

const SMOKE = process.argv.includes('--smoke');
const OUT = __dirname;
const SAMPLES = path.join(OUT, SMOKE ? 'smoke_samples.jsonl' : 'samples.jsonl');
const STABILITY = path.join(OUT, SMOKE ? 'smoke_stability.jsonl' : 'stability.jsonl');
const RESULT = path.join(OUT, SMOKE ? 'smoke_result.json' : 'result.json');
const RUSAGE = path.join(__dirname, '..', '2026-12-25-perf-audit', 'rusage.py');
const VIDEO = path.join(ROOT, 'docs', 'marketing', 'demo_vertical.mp4');
const PAGE_HTML = `<!doctype html><html><head><meta charset="utf-8"><title>stability-probe</title>
<style>body{font:14px/1.5 -apple-system,sans-serif;padding:16px}video{width:140px;height:249px;background:#000}</style></head>
<body><h1>BFace stability probe</h1><video id="video" src="/video" muted autoplay loop playsinline preload="auto"></video><pre id="stats">starting</pre>
<script>
(function () {
  var st = { runId: (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Math.random()) + Date.now(),
    startedAt: Date.now(), tick: 0, raf: 0, lastTickAt: 0, tickMaxGapMs: 0,
    wsOpenCount: 0, wsCloseCount: 0, wsErrorCount: 0, wsMsgs: 0, wsGap: 0, wsLastSeq: -1,
    wsConnId: null, reconnectCount: 0, lastMsgAt: 0, msgMaxGapMs: 0,
    videoPlayed: 0, videoLoops: 0, videoErrorCount: 0, videoError: '', playError: '',
    videoTime: 0, videoPaused: null, videoEnded: null, videoDuration: 0, videoReadyState: 0 };
  window.__stab = st;
  setInterval(function () {
    var now = Date.now();
    if (st.lastTickAt) { var gap = now - st.lastTickAt; if (gap > st.tickMaxGapMs) st.tickMaxGapMs = gap; }
    st.lastTickAt = now; st.tick++;
  }, 50);
  (function raf() { st.raf++; requestAnimationFrame(raf); })();
  var v = document.getElementById('video');
  var lastVt = 0;
  function readVideo() {
    st.videoTime = v.currentTime; st.videoPaused = v.paused; st.videoEnded = v.ended;
    st.videoDuration = v.duration; st.videoReadyState = v.readyState;
    try { var q = v.getVideoPlaybackQuality && v.getVideoPlaybackQuality(); if (q) { st.videoFrames = q.totalVideoFrames; st.videoDroppedFrames = q.droppedVideoFrames; } } catch (e) {}
  }
  v.addEventListener('timeupdate', function () {
    var t = v.currentTime, d = t - lastVt;
    if (d < -1) { st.videoLoops++; d += (v.duration || 0); }
    if (d > 0 && d < 2) st.videoPlayed += d;
    lastVt = t; readVideo();
  });
  v.addEventListener('error', function () { st.videoErrorCount++; st.videoError = (v.error && v.error.message) || String(v.error); });
  readVideo();
  if (v.play) v.play().catch(function (e) { st.playError = String((e && e.message) || e); });

  function connect() {
    st.wsOpenCount++;
    var ws = new WebSocket('ws://' + location.host + '/ws');
    ws.onmessage = function (ev) {
      var m = JSON.parse(ev.data);
      if (m.t === 'hello') { st.wsConnId = m.id; st.wsLastSeq = -1; st.lastMsgAt = Date.now(); return; }
      if (m.t === 'pulse') {
        var now = Date.now();
        if (st.lastMsgAt) { var gap = now - st.lastMsgAt; if (gap > st.msgMaxGapMs) st.msgMaxGapMs = gap; }
        st.lastMsgAt = now;
        if (st.wsLastSeq >= 0 && m.seq !== st.wsLastSeq + 1) st.wsGap += Math.max(0, m.seq - st.wsLastSeq - 1);
        st.wsLastSeq = m.seq; st.wsMsgs++;
      }
    };
    ws.onclose = function () { st.wsCloseCount++; st.reconnectCount++; setTimeout(connect, 500); };
    ws.onerror = function () { st.wsErrorCount++; };
  }
  connect();

  window.__stabRead = function () {
    readVideo();
    return { runId: st.runId, startedAt: st.startedAt, now: Date.now(), tick: st.tick, raf: st.raf,
      tickMaxGapMs: st.tickMaxGapMs, lastTickAt: st.lastTickAt,
      wsOpenCount: st.wsOpenCount, wsCloseCount: st.wsCloseCount, wsErrorCount: st.wsErrorCount,
      wsMsgs: st.wsMsgs, wsGap: st.wsGap, wsLastSeq: st.wsLastSeq, wsConnId: st.wsConnId,
      reconnectCount: st.reconnectCount, msgMaxGapMs: st.msgMaxGapMs, lastMsgAt: st.lastMsgAt,
      videoPlayed: st.videoPlayed, videoLoops: st.videoLoops, videoErrorCount: st.videoErrorCount,
      videoError: st.videoError, playError: st.playError, videoTime: st.videoTime,
      videoPaused: st.videoPaused, videoEnded: st.videoEnded, videoDuration: st.videoDuration,
      videoReadyState: st.videoReadyState, videoFrames: st.videoFrames || 0,
      videoDroppedFrames: st.videoDroppedFrames || 0,
      visibility: document.visibilityState, hidden: document.hidden, hasFocus: document.hasFocus() };
  };
  setInterval(function () {
    var e = document.getElementById('stats');
    if (e) e.textContent = JSON.stringify(window.__stabRead());
  }, 1000);
})();
</script></body></html>`;

const PAGES = [
  ['token-plan', 'https://platform.qianwenai.com/home/analytics/token-plan/individual'],
  ['qwen-home', 'https://platform.qianwenai.com/home'],
  ['aliyun-home', 'https://www.aliyun.com/'],
  ['console-home', 'https://home.console.aliyun.com/home/dashboard/ProductAndService'],
  ['ecs', 'https://ecs.console.aliyun.com/home'],
  ['bailian', 'https://bailian.console.aliyun.com/'],
  ['oss', 'https://oss.console.aliyun.com/overview'],
  ['rds', 'https://rdsnext.console.aliyun.com/dashboard'],
  ['vpc', 'https://vpc.console.aliyun.com/overview'],
  ['ram', 'https://ram.console.aliyun.com/users'],
];
const PROBE = `(() => {
  const m = performance.memory || {};
  const text = (document.body && document.body.innerText) || '';
  return { ready: document.readyState, title: document.title, url: location.origin + location.pathname,
    bodyLen: text.length, nodes: document.getElementsByTagName('*').length,
    scripts: document.scripts.length, aplus: document.querySelectorAll('script[src*="aplus.qianwenai.com"]').length,
    heap: m.usedJSHeapSize || null };
})()`;

function startServer() {
  return new Promise((resolve) => {
    let connSeq = 0;
    const wss = new WebSocketServer({ noServer: true });
    const server = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1');
      if (u.pathname === '/bg') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(PAGE_HTML);
        return;
      }
      if (u.pathname === '/video') {
        const stat = fs.statSync(VIDEO);
        const range = req.headers.range;
        if (range) {
          const m = /bytes=(\d*)-(\d*)/.exec(range);
          let start = m && m[1] ? Number(m[1]) : 0;
          let end = m && m[2] ? Number(m[2]) : stat.size - 1;
          if (!Number.isFinite(start) || start < 0) start = 0;
          if (!Number.isFinite(end) || end >= stat.size) end = stat.size - 1;
          if (end < start) { res.writeHead(416); res.end(); return; }
          res.writeHead(206, { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes',
            'Content-Range': 'bytes ' + start + '-' + end + '/' + stat.size, 'Content-Length': end - start + 1 });
          fs.createReadStream(VIDEO, { start, end }).pipe(res);
        } else {
          res.writeHead(200, { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': stat.size });
          fs.createReadStream(VIDEO).pipe(res);
        }
        return;
      }
      res.writeHead(404); res.end('not found');
    });
    server.on('upgrade', (req, socket, head) => {
      const u = new URL(req.url, 'http://127.0.0.1');
      if (u.pathname !== '/ws') { socket.destroy(); return; }
      wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
    });
    wss.on('connection', (ws) => {
      const id = ++connSeq;
      ws.send(JSON.stringify({ t: 'hello', id }));
      let seq = 0;
      const timer = setInterval(() => {
        if (ws.readyState === 1) {
          try { ws.send(JSON.stringify({ t: 'pulse', seq: ++seq, at: Date.now() })); } catch (_) {}
        }
      }, 100);
      ws.on('close', () => clearInterval(timer));
    });
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, wss, port: server.address().port, origin: 'http://127.0.0.1:' + server.address().port });
    });
  });
}

function rawMetrics(ins) {
  return pmEval(ins, `
    const out = [];
    for (const [id, view] of pm.tabs) {
      let pid = null, bt = null, muted = null, url = '', vis = null, media = false;
      try {
        pid = view.webContents.getOSProcessId();
        bt = view.webContents.getBackgroundThrottling();
        muted = view.webContents.isAudioMuted();
        url = view.webContents.getURL().slice(0, 160);
        vis = view.getVisible ? view.getVisible() : null;
        media = !!(pm._tabMediaPlaying && pm._tabMediaPlaying.has(id));
      } catch (e) { url = String(e); }
      out.push({ id, pid, active: id === pm.activeTab, bt, muted, visible: vis, media, url,
        workRemainingMs: (pm._tabWorkUntil.get(id) || 0) - Date.now() });
    }
    return { at: Date.now(), tabs: out, activeTab: pm.activeTab, ttl: pm._tabWorkTtlMs,
      load: req('os').loadavg(), policy: pm._tabThrottlePolicy };
  `);
}

function appMetrics(ins) {
  return pmEval(ins, `
    return req('electron').app.getAppMetrics().map((p) => ({
      pid: p.pid, type: p.type, name: p.name, serviceName: p.serviceName,
      workingSetBytes: p.memory ? p.memory.workingSetSize || 0 : 0,
    }));
  `);
}

function rusage(pids) {
  const out = execFileSync('python3', [RUSAGE, ...pids.map(String)], { encoding: 'utf8', maxBuffer: 4e6 });
  return JSON.parse(out);
}

function stabStats(ins, tabId) {
  return pmEval(ins, `
    const entry = pm._cdpTabs && pm._cdpTabs.get(${Number(tabId)});
    if (!entry) return { error: 'no-cdp-entry' };
    try {
      const r = await entry.wc.debugger.sendCommand('Runtime.evaluate', {
        expression: 'JSON.stringify(window.__stabRead && window.__stabRead())',
        returnByValue: true, awaitPromise: false,
      });
      const v = r && r.result && r.result.value;
      return v ? JSON.parse(v) : { error: 'no-stats', raw: JSON.stringify(r).slice(0, 300) };
    } catch (e) { return { error: String((e && e.message) || e) }; }
  `);
}

function pct(part, whole) { return whole ? (part / whole * 100) : 0; }
function sm(v) { return v == null ? null : Math.round(v); }
function totalPhys(rec) { return rec && rec.metrics ? rec.metrics.reduce((a, m) => a + (m.physMB || 0), 0) : null; }
function cpuSum(rec) { return rec && rec.metrics ? rec.metrics.reduce((a, m) => a + (m.cpuPct || 0), 0) : null; }
function cpuStats(rows, pred) {
  const vals = rows.filter((r) => pred(r) && r.metrics).map(cpuSum).filter((v) => v != null);
  let run = 0, maxRun = 0;
  for (const v of vals) { if (v > 50) { run++; if (run > maxRun) maxRun = run; } else run = 0; }
  return { n: vals.length, avg: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null,
    max: vals.length ? Math.max(...vals) : null, over50Run: maxRun };
}

// Read page state through the main-process debugger without going through the
// page RPC handlers: those handlers renew the tab's working lease.
function tabEval(ins, tabId, expression) {
  return pmEval(ins, `
    const entry = pm._cdpTabs && pm._cdpTabs.get(${Number(tabId)});
    if (!entry) return { error: 'no-cdp-entry' };
    try {
      const r = await entry.wc.debugger.sendCommand('Runtime.evaluate', {
        expression: ${JSON.stringify(expression)}, returnByValue: true, awaitPromise: true,
      });
      if (r && r.exceptionDetails) return { error: (r.exceptionDetails.exception && r.exceptionDetails.exception.description) || 'exception' };
      return { value: r && r.result && r.result.value };
    } catch (e) { return { error: String((e && e.message) || e) }; }
  `);
}

async function main() {
  for (const f of [SAMPLES, STABILITY, RESULT]) fs.writeFileSync(f, '');
  const web = await startServer();
  const b = new Browser(runtime.port);
  const call = (m, p = {}, t = 30000) => b.call(m, p, t);
  const api = async (m, p = {}, t = 30000) => {
    const r = await call(m, p, t);
    if (r && r.error) throw new Error(m + ': ' + JSON.stringify(r.error));
    return r.result;
  };
  const ins = await attachInspector();
  let samplesStop = false, stabStop = false;
  let monitor = null, stabMonitor = null, lastRec = null, lastStab = null, stabError = null;
  try {
    await b.ready(10000);
    const info = await api('ui.server_info', {}, 10000);
    if (info.pid !== runtime.mainPid || info.pid === 18005) throw new Error('wrong instance ' + JSON.stringify(info));
    const ttlMs = await pmEval(ins, 'return pm._tabWorkTtlMs');
    console.log('instance', info.pid, 'ws', runtime.port, 'inspect', runtime.inspectPort, 'ttl', ttlMs);
    const pidMeta = await appMetrics(ins);
    const known = new Map(pidMeta.map((p) => [p.pid, p]));
    const t0 = Date.now();
    let phase = 'baseline';
    let seq = 0, prev = null, prevElapsedMs = null;
    let audioViolations = 0, activeMutedViolations = 0;

    const sampleOnce = async (tag = '') => {
      const raw = await rawMetrics(ins);
      if (raw.tabs.some((t) => !t.active && !t.muted)) audioViolations++;
      if (raw.tabs.some((t) => t.active && t.muted)) activeMutedViolations++;
      for (const t of raw.tabs) {
        if (!t.pid || known.has(t.pid)) continue;
        known.set(t.pid, { pid: t.pid, type: 'Tab', name: 'Tab', workingSetBytes: 0 });
      }
      const knownList = [...known.values()];
      const ru = rusage(knownList.map((p) => p.pid));
      const elapsedMs = Date.now() - t0;
      const tabByPid = new Map(raw.tabs.filter((t) => t.pid).map((t) => [t.pid, t.id]));
      const metrics = knownList.map((p) => {
        const cur = ru.procs[String(p.pid)] || {};
        const old = prev && prev.procs && prev.procs[String(p.pid)];
        const cpu = old && prevElapsedMs != null && elapsedMs > prevElapsedMs &&
          cur.user != null && cur.system != null && old.user != null && old.system != null
          ? ((cur.user + cur.system - old.user - old.system) / ((elapsedMs - prevElapsedMs) * 1e6) * 100)
          : null;
        return { pid: p.pid, type: p.type, name: p.name, serviceName: p.serviceName,
          tabId: tabByPid.get(p.pid) || null, active: raw.tabs.some((t) => t.pid === p.pid && t.active),
          physMB: cur.phys == null ? null : Math.round(cur.phys / 1048576), cpuPct: cpu == null ? null : Number(cpu.toFixed(1)) };
      });
      seq++;
      const rec = { seq, at: Date.now(), elapsedMs, phase, tag, load: raw.load, ttl: raw.ttl,
        activeTab: raw.activeTab, tabs: raw.tabs, metrics,
        badAudio: raw.tabs.filter((t) => !t.active && !t.muted).length, activeMuted: raw.tabs.some((t) => t.active && t.muted) };
      fs.appendFileSync(SAMPLES, JSON.stringify(rec) + '\n');
      lastRec = rec; prev = ru; prevElapsedMs = elapsedMs;
      return rec;
    };
    const runSampleLoop = async () => {
      while (!samplesStop) {
        try { await sampleOnce(); } catch (e) {
          fs.appendFileSync(SAMPLES, JSON.stringify({ seq: ++seq, at: Date.now(), phase, error: String(e && e.stack || e) }) + '\n');
        }
        await sleep(Math.max(200, 1000 - ((Date.now() - t0) % 1000)));
      }
    };
    const runStabLoop = async (tabId) => {
      while (!stabStop) {
        try {
          const s = await stabStats(ins, tabId);
          if (s && !s.error) {
            lastStab = s;
            fs.appendFileSync(STABILITY, JSON.stringify({ at: Date.now(), elapsedMs: Date.now() - t0, phase, ...s }) + '\n');
          } else { stabError = s; }
        } catch (e) { stabError = { error: String(e && e.stack || e) }; }
        await sleep(5000);
      }
    };

    // Open the stability page first, make it front so autoplay has a real active page.
    const opened = await api('ui.new_tab', { url: web.origin + '/bg', show: false }, 30000);
    const stabTab = opened.tab;
    await api('ui.set_active_tab', { tab: stabTab }, 10000);
    const waitStab = async (wantReady, tries = 40) => {
      let s = null;
      for (let i = 0; i < tries; i++) {
        await sleep(1000);
        const r = await stabStats(ins, stabTab);
        if (r && !r.error && r.runId) s = r;
        if (s && (!wantReady || (s.videoReadyState >= 1 && s.videoDuration > 0 && s.wsConnId != null))) return s;
      }
      return s;
    };
    let st = await waitStab(true, 30);
    if (!st) throw new Error('stability page did not become ready: ' + JSON.stringify(stabError));
    console.log('stability page ready', JSON.stringify({ tab: stabTab, vid: st.videoDuration, paused: st.videoPaused, wsConnId: st.wsConnId, vis: st.visibility, runId: st.runId }));
    // Mark the page working by a normal page RPC. While active this is not needed,
    // but it establishes a clean working lease that we can rely on later.
    await api('ui.evaluate', { tab: stabTab, js: '1+1' }, 10000);
    const initialTabs = await api('ui.list_tabs', {}, 10000);
    const blankId = (initialTabs.tabs.find((t) => t.id !== stabTab) || {}).id;
    if (blankId == null) throw new Error('no blank tab to use as active background substitute');
    stabMonitor = runStabLoop(stabTab);

    if (SMOKE) {
      phase = 'smoke-active';
      await sleep(5000);
      const pre = await stabStats(ins, stabTab);
      await api('ui.set_active_tab', { tab: blankId }, 10000);
      await api('ui.evaluate', { tab: stabTab, js: '1+1' }, 10000);
      phase = 'smoke-bg-working';
      await sleep(ttlMs + 3000);
      phase = 'smoke-bg-idle';
      await sleep(25000);
      const post = await stabStats(ins, stabTab);
      const state = await rawMetrics(ins);
      const stabTabState = state.tabs.find((t) => t.id === stabTab);
      const elapsedSec = (post.now - pre.now) / 1000;
      const tickPerSec = (post.tick - pre.tick) / elapsedSec;
      const wsRate = (post.wsMsgs - pre.wsMsgs) / elapsedSec;
      const videoDelta = post.videoPlayed - pre.videoPlayed;
      const playbackRate = videoDelta / elapsedSec;
      const checks = [
        ['no reload', post.runId === pre.runId],
        ['ws remains open', post.wsCloseCount === 0 && post.wsErrorCount === 0 && post.wsOpenCount === 1],
        ['ws no sequence gap', post.wsGap === 0],
        ['timers still tick', tickPerSec >= 0.5],
        ['video still playing', post.videoPaused === false && post.videoEnded === false && post.videoErrorCount === 0],
        ['video time advances at ~1x', playbackRate > 0.85 && playbackRate < 1.15, 'rate=' + playbackRate.toFixed(2)],
        ['background media is a working exception', stabTabState && stabTabState.bt === false && stabTabState.media === true && post.visibility === 'visible'],
        ['background media view is not the visible view', stabTabState && stabTabState.visible === false],
        ['background page muted', stabTabState && stabTabState.muted === true],
        ['only active unmuted', state.tabs.filter((t) => !t.active && !t.muted).length === 0],
        ['active tab is unmuted', state.tabs.some((t) => t.active && t.muted === false)],
      ];
      for (const c of checks) console.log((c[1] ? 'PASS ' : 'FAIL ') + c[0] + (c[2] ? ' — ' + c[2] : ''));
      console.log(JSON.stringify({ smoke: true, elapsedSec, tickPerSec, wsRate, playbackRate, pre, post, tab: stabTabState }, null, 2));
      const bad = checks.filter((c) => !c[1]);
      let final = null;
      final = await stabStats(ins, stabTab);
      const result = { smoke: true, checks: checks.map((c) => ({ name: c[0], pass: c[1], detail: c[2] || null })), elapsedSec, tickPerSec, wsRate, playbackRate, pre, post: final, tab: stabTabState, pid: info.pid, at: new Date().toISOString() };
      fs.writeFileSync(RESULT, JSON.stringify(result, null, 2) + '\n');
      process.exitCode = bad.length ? 1 : 0;
      return;
    }

    monitor = runSampleLoop();
    phase = 'baseline';
    await sleep(3000);

    const pages = [];
    const waitReady = async (tabId, tries = 30) => {
      let p = null;
      for (let i = 0; i < tries; i++) {
        await sleep(1000);
        const r = await call('ui.evaluate', { tab: tabId, js: PROBE }, 8000);
        if (r && r.result) p = r.result.value;
        else if (r && r.error) p = { error: String(r.error.message || JSON.stringify(r.error)).slice(0, 180) };
        if (p && !p.error && p.ready === 'complete' && p.bodyLen > 40) {
          await sleep(2000);
          const r2 = await call('ui.evaluate', { tab: tabId, js: PROBE }, 8000);
          return r2 && r2.result ? r2.result.value : p;
        }
      }
      return p;
    };
    for (const [name, url] of PAGES) {
      phase = 'load:' + name;
      const started = Date.now();
      let tab = null;
      try {
        const op = await api('ui.new_tab', { url, profile: 'public', show: false }, 30000);
        tab = op.tab;
      } catch (e) { console.log('open failed', name, e.message); }
      const page = tab != null ? await waitReady(tab) : { error: 'open-failed' };
      pages.push({ name, tab, url, elapsedMs: Date.now() - started, page });
      console.log('loaded', name, 'tab', tab, Date.now() - started, 'ms', page && { title: page.title, nodes: page.nodes, aplus: page.aplus, error: page.error });
    }
    const tabsAfter = await api('ui.list_tabs', {}, 10000);
    if (!tabsAfter.tabs.some((t) => t.active && t.id === stabTab)) {
      await api('ui.set_active_tab', { tab: stabTab }, 10000);
      console.log('restored stability tab as active');
    }
    phase = 'stab-active-loaded';
    await sleep(15000);
    await sampleOnce('after-loaded');
    await sleep(45000);
    const memoryBaselineRec = await sampleOnce('memory-baseline');
    const baselinePhysMB = totalPhys(memoryBaselineRec);

    // Move stability page to background, then give it one normal page RPC so it
    // becomes "working in background" for one TTL.
    await api('ui.set_active_tab', { tab: blankId }, 10000);
    await api('ui.evaluate', { tab: stabTab, js: '1+1' }, 10000);
    phase = 'bg-working';
    const preWork = await stabStats(ins, stabTab);
    const bgWorkStart = Date.now();
    await sleep(8000);
    const workMid = await stabStats(ins, stabTab);
    const workState = await rawMetrics(ins);
    await sleep(Math.max(0, ttlMs + 5000 - (Date.now() - bgWorkStart)));
    phase = 'bg-media-warmup';
    const postWork = await stabStats(ins, stabTab);
    const postWorkState = await rawMetrics(ins);
    await sleep(20000);
    phase = 'bg-media';
    const mediaIdleStart = await stabStats(ins, stabTab);
    await sleep(240000);
    const mediaIdleEnd = await stabStats(ins, stabTab);
    const mediaIdleState = await rawMetrics(ins);
    const token = pages.find((p) => p.name === 'token-plan');

    // Pause the mute-only video: the stability tab becomes idle too. The active
    // tab is still the blank page, so all heavy tabs must now be hidden/throttled.
    await tabEval(ins, stabTab, 'document.getElementById("video").pause(), "paused"');
    phase = 'bg-pure-idle-warmup';
    await sleep(12000);
    phase = 'bg-pure-idle';
    const idleStart = await stabStats(ins, stabTab);
    await sleep(60000);
    const idleEnd = await stabStats(ins, stabTab);
    const idleState = await rawMetrics(ins);
    const pureIdleRec = await sampleOnce('idle-end');
    const tokenIdleVis = token ? await tabEval(ins, token.tab, 'document.visibilityState') : null;

    // A muted hidden video must be able to resume from page JS even while BT=true;
    // starting media makes the tab working again.
    await tabEval(ins, stabTab, 'document.getElementById("video").play().then(()=>"play-ok", (e)=>"play-err:"+e)');
    phase = 'bg-media-resume';
    await sleep(5000);
    const resumeStart = await stabStats(ins, stabTab);
    await sleep(5000);
    const resumeEnd = await stabStats(ins, stabTab);
    const resumeState = await rawMetrics(ins);

    if (token) {
      await api('ui.set_active_tab', { tab: token.tab }, 10000);
      phase = 'active-token';
      await sleep(30000);
      const activeState = await rawMetrics(ins);
      const activeStab = await stabStats(ins, stabTab);
      phase = 'final';
      await sleep(3000);
      // Save a compact assertion bundle into result later.
      var lastActiveSnapshot = { state: activeState, stab: activeStab };
    } else {
      phase = 'final';
      await sleep(3000);
      var lastActiveSnapshot = null;
    }
    await sampleOnce('final');
    samplesStop = true; stabStop = true;
    await monitor; await stabMonitor;
    const finalStab = await stabStats(ins, stabTab);
    const finalMeta = await appMetrics(ins);

    const checks = [];
    const push = (name, pass, detail) => { checks.push({ name, pass: !!pass, detail: detail == null ? null : String(detail) }); };
    push('all 10 real pages opened & loaded', pages.length === 10 && pages.every((p) => p.page && !p.page.error && p.page.bodyLen > 40), JSON.stringify(pages.map((p) => [p.name, p.tab, p.page && p.page.title && p.page.title.slice(0, 30), p.page && !!p.page.error])));
    push('stability page never reloaded', finalStab && finalStab.runId === st.runId, finalStab && finalStab.runId);
    push('stability WS never closed/errored/reconnected', finalStab && finalStab.wsCloseCount === 0 && finalStab.wsErrorCount === 0 && finalStab.wsOpenCount === 1, JSON.stringify({ open: finalStab.wsOpenCount, close: finalStab.wsCloseCount, err: finalStab.wsErrorCount }));
    push('stability WS sequence never gapped', finalStab && finalStab.wsGap === 0, finalStab && finalStab.wsGap);
    push('stability video never ended/errored (paused briefly for pure-idle test)', finalStab && finalStab.videoErrorCount === 0 && finalStab.videoEnded === false, JSON.stringify({ paused: finalStab.videoPaused, ended: finalStab.videoEnded, err: finalStab.videoErrorCount, videoError: finalStab.videoError }));
    const idleElapsed = (idleEnd.now - idleStart.now) / 1000;
    const idleTickRate = (idleEnd.tick - idleStart.tick) / idleElapsed;
    const idleWsRate = (idleEnd.wsMsgs - idleStart.wsMsgs) / idleElapsed;
    const idleRafDelta = idleEnd.raf - idleStart.raf;

    const mediaElapsed = (mediaIdleEnd.now - mediaIdleStart.now) / 1000;
    const mediaTickRate = (mediaIdleEnd.tick - mediaIdleStart.tick) / mediaElapsed;
    const mediaWsRate = (mediaIdleEnd.wsMsgs - mediaIdleStart.wsMsgs) / mediaElapsed;
    const mediaVideoRate = (mediaIdleEnd.videoPlayed - mediaIdleStart.videoPlayed) / mediaElapsed;

    const workElapsed = (workMid.now - preWork.now) / 1000;
    const workVideoRate = (workMid.videoPlayed - preWork.videoPlayed) / workElapsed;
    const resumeElapsed = (resumeEnd.now - resumeStart.now) / 1000;
    const resumeVideoRate = (resumeEnd.videoPlayed - resumeStart.videoPlayed) / resumeElapsed;

    const idleStabTab = idleState.tabs.find((t) => t.id === stabTab);
    const mediaIdleStabTab = mediaIdleState.tabs.find((t) => t.id === stabTab);
    const workStabTab = workState.tabs.find((t) => t.id === stabTab);
    const postWorkStab = postWorkState.tabs.find((t) => t.id === stabTab);
    const resumeStab = resumeState.tabs.find((t) => t.id === stabTab);

    push('background media timer >= 0.5Hz', mediaTickRate >= 0.5, mediaTickRate.toFixed(2) + ' Hz');
    push('background media WS messages continue', mediaWsRate >= 5, mediaWsRate.toFixed(1) + ' msg/s');
    push('background media video plays at ~1x', mediaVideoRate > 0.85 && mediaVideoRate < 1.15, mediaVideoRate.toFixed(2) + ' x');
    push('background media page is a working exception', !!(mediaIdleStabTab && mediaIdleStabTab.bt === false && mediaIdleStabTab.media === true && mediaIdleStabTab.active === false && mediaIdleStabTab.muted === true), JSON.stringify({ bt: mediaIdleStabTab && mediaIdleStabTab.bt, media: mediaIdleStabTab && mediaIdleStabTab.media, active: mediaIdleStabTab && mediaIdleStabTab.active, muted: mediaIdleStabTab && mediaIdleStabTab.muted }));
    push('background media visibility follows BT=false', mediaIdleEnd.visibility === 'visible', mediaIdleEnd.visibility);
    push('background media rAF continues', mediaIdleEnd.raf > mediaIdleStart.raf, 'rafDelta=' + (mediaIdleEnd.raf - mediaIdleStart.raf));

    push('background idle timer >= 0.5Hz', idleTickRate >= 0.5, idleTickRate.toFixed(2) + ' Hz');
    push('background idle WS messages continue', idleWsRate >= 5, idleWsRate.toFixed(1) + ' msg/s');
    push('background idle rAF stopped', idleRafDelta <= 1, 'rafDelta=' + idleRafDelta);
    push('background idle page is hidden', idleEnd.visibility === 'hidden', idleEnd.visibility);
    push('background idle page is throttled', !!(idleStabTab && idleStabTab.bt === true), JSON.stringify({ bt: idleStabTab && idleStabTab.bt, visible: idleStabTab && idleStabTab.visible }));
    push('background idle media state is cleared', !!(idleStabTab && idleStabTab.media === false), JSON.stringify({ media: idleStabTab && idleStabTab.media }));
    push('background idle page is muted', !!(idleStabTab && idleStabTab.muted === true), idleStabTab && idleStabTab.muted);
    push('background idle real page hidden', !!(tokenIdleVis && tokenIdleVis.value === 'hidden'), JSON.stringify(tokenIdleVis));
    push('only active tab is unmuted (idle)', idleState.tabs.filter((t) => !t.active && !t.muted).length === 0, JSON.stringify(idleState.tabs.filter((t) => !t.muted).map((t) => ({ id: t.id, active: t.active }))));

    push('background working page full-speed after RPC', !!(workStabTab && workStabTab.bt === false && workStabTab.workRemainingMs > 0), JSON.stringify({ bt: workStabTab && workStabTab.bt, lease: workStabTab && workStabTab.workRemainingMs }));
    push('background working video plays at ~1x', workVideoRate > 0.85 && workVideoRate < 1.15, workVideoRate.toFixed(2) + ' x');
    push('after bg-working lease, media keeps page running', !!(postWorkStab && postWorkStab.bt === false && postWorkStab.media === true && postWork.videoPaused === false && postWork.visibility === 'visible'), JSON.stringify({ bt: postWorkStab && postWorkStab.bt, media: postWorkStab && postWorkStab.media, paused: postWork.videoPaused, vis: postWork.visibility }));

    push('hidden muted video resumes after pause at ~1x', !!(resumeVideoRate > 0.85 && resumeVideoRate < 1.15 && resumeStart.videoPaused === false && resumeEnd.videoPaused === false), 'rate=' + resumeVideoRate.toFixed(2));
    push('resumed background media stays working and muted', !!(resumeStab && resumeStab.bt === false && resumeStab.media === true && resumeStab.active === false && resumeStab.muted === true), JSON.stringify({ bt: resumeStab && resumeStab.bt, media: resumeStab && resumeStab.media }));

    if (lastActiveSnapshot) {
      const activeId = lastActiveSnapshot.state.activeTab;
      const nonMuted = lastActiveSnapshot.state.tabs.filter((t) => !t.muted).map((t) => t.id);
      push('active-token: only active tab unmuted', nonMuted.length === 1 && nonMuted[0] === activeId, JSON.stringify({ activeId, nonMuted }));
      push('active-token: active tab full-speed (bt=false)', lastActiveSnapshot.state.tabs.find((t) => t.id === activeId)?.bt === false);
      push('active-token: stability still playing in background', !!(lastActiveSnapshot.stab && lastActiveSnapshot.stab.videoPaused === false && lastActiveSnapshot.stab.videoErrorCount === 0));
      push('active-token: stability stays muted', lastActiveSnapshot.state.tabs.find((t) => t.id === stabTab)?.muted === true);
    } else push('active-token phase present', false, 'token-plan missing');

    push('no background tab was ever unmuted during run', audioViolations === 0, 'violations=' + audioViolations);
    push('active tab was never muted during run', activeMutedViolations === 0, 'violations=' + activeMutedViolations);

    // no tabs lost
    push('all tabs still alive at end', idleState.tabs.length >= 11 && pages.every((p) => idleState.tabs.some((t) => t.id === p.tab)), 'tabs=' + idleState.tabs.length);

    const pureIdlePhysMB = totalPhys(pureIdleRec);
    const physGrowthPct = baselinePhysMB && pureIdlePhysMB != null ? (pureIdlePhysMB / baselinePhysMB - 1) * 100 : null;
    push('footprint growth baseline→pure idle <= 5%', physGrowthPct != null && physGrowthPct <= 5, `baseline=${baselinePhysMB}MB idle=${pureIdlePhysMB}MB growth=${physGrowthPct == null ? 'n/a' : physGrowthPct.toFixed(2) + '%'}`);

    const sampleRows = fs.readFileSync(SAMPLES, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
    const pureIdleCpu = cpuStats(sampleRows, (r) => r.phase === 'bg-pure-idle');
    const mediaCpu = cpuStats(sampleRows, (r) => r.phase === 'bg-media');
    const activeCpu = cpuStats(sampleRows, (r) => r.phase === 'active-token');
    const loadCpu = cpuStats(sampleRows, (r) => typeof r.phase === 'string' && r.phase.startsWith('load:'));
    const fmtCpu = (x) => x.n ? `avg=${x.avg.toFixed(1)}% max=${x.max.toFixed(1)}% n=${x.n} over50Run=${x.over50Run}` : 'n=0';
    push('pure idle CPU avg <= 5%', pureIdleCpu.n >= 20 && pureIdleCpu.avg != null && pureIdleCpu.avg <= 5, fmtCpu(pureIdleCpu));
    push('pure idle CPU 1s max <= 25%', pureIdleCpu.n >= 20 && pureIdleCpu.max != null && pureIdleCpu.max <= 25, fmtCpu(pureIdleCpu));
    push('pure idle CPU never >50% for >3s', pureIdleCpu.n >= 20 && pureIdleCpu.over50Run <= 3, fmtCpu(pureIdleCpu));
    push('active-token CPU avg <= 50%', activeCpu.n >= 5 && activeCpu.avg != null && activeCpu.avg <= 50, fmtCpu(activeCpu));
    push('active-token CPU peak <= 150%', activeCpu.n >= 5 && activeCpu.max != null && activeCpu.max <= 150, fmtCpu(activeCpu));
    push('load-phase CPU peak <= 300%', loadCpu.n > 0 && loadCpu.max != null && loadCpu.max <= 300, fmtCpu(loadCpu));

    for (const c of checks) console.log((c.pass ? 'PASS ' : 'FAIL ') + c.name + (c.detail ? ' — ' + c.detail : ''));

    const finalPhys = lastRec ? lastRec.metrics.reduce((a, m) => a + (m.physMB || 0), 0) : null;
    const finalPhysByType = {};
    for (const m of (lastRec && lastRec.metrics) || []) if (m.physMB != null) finalPhysByType[m.type] = (finalPhysByType[m.type] || 0) + m.physMB;
    const result = {
      at: new Date().toISOString(), pid: info.pid, head: runtime.sourceHead, ttl: ttlMs,
      samples: seq, phases: [...new Set(fs.readFileSync(SAMPLES, 'utf8').trim().split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l).phase; } catch { return null; } }).filter(Boolean))],
      pages: pages.map((p) => ({ name: p.name, tab: p.tab, elapsedMs: p.elapsedMs, page: p.page })),
      stability: { runId: finalStab && finalStab.runId, idleElapsed, idleTickRate, idleWsRate, idleRafDelta,
        mediaElapsed, mediaTickRate, mediaWsRate, mediaVideoRate, workVideoRate, resumeVideoRate,
        final: finalStab, preWork, workMid, postWork, idleStart, idleEnd, mediaIdleStart, mediaIdleEnd, resumeStart, resumeEnd,
        workState: workStabTab, postWorkState: postWorkStab, idleState: idleStabTab, mediaIdleState: mediaIdleStabTab, resumeState: resumeStab },
      baselinePhysMB, pureIdlePhysMB, physGrowthPct,
      cpu: { pureIdle: pureIdleCpu, media: mediaCpu, active: activeCpu, load: loadCpu },
      audio: { audioViolations, activeMutedViolations },
      finalPhysMB: finalPhys, finalPhysByType,
      finalWorkingSetMB: finalMeta.reduce((a, p) => a + Math.round((p.workingSetBytes || 0) / 1024), 0),
      checks,
    };
    fs.writeFileSync(RESULT, JSON.stringify(result, null, 2) + '\n');
    console.log('RESULT', JSON.stringify({ pid: result.pid, ttl: result.ttl, samples: result.samples, finalPhysMB: result.finalPhysMB, finalWorkingSetMB: result.finalWorkingSetMB, checks: checks.length, failed: checks.filter((c) => !c.pass).map((c) => c.name) }));
    process.exitCode = checks.some((c) => !c.pass) ? 1 : 0;
  } finally {
    samplesStop = true; stabStop = true;
    try { if (monitor) await monitor; if (stabMonitor) await stabMonitor; } catch (_) {}
    try { ins.close(); } catch (_) {}
    try { b.close(); } catch (_) {}
    try { web.wss.close(); web.server.close(); } catch (_) {}
  }
}
main().then(() => {
  const code = process.exitCode || 0;
  setTimeout(() => process.exit(code), 500);
}, (e) => {
  console.error('FATAL', e && e.stack || e);
  setTimeout(() => process.exit(1), 500);
});
