'use strict';
const { app, BrowserWindow, WebContentsView } = require('electron');
const http = require('node:http');
const WebSocket = require('ws');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const MODE = process.env.A_ADAPTIVE_MODE || 'hidden'; // hidden | throttled | underlay
const ROUNDS = Number(process.env.A_ADAPTIVE_ROUNDS || 3);
const DURATION = Number(process.env.A_ADAPTIVE_DURATION_MS || 120000);
const SAMPLE_MS = Number(process.env.A_ADAPTIVE_SAMPLE_MS || 10000);
const PAGE_COUNT = 6;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const log = (type, data = {}) => console.log('A_ADAPTIVE ' + type + ' ' + JSON.stringify(data));
let server, wss, win, backdrop, pages = [], profile, previousFrontmostPid = null;

function fixtureServer() {
  server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    if (u.pathname === '/ping') { res.writeHead(204, { 'cache-control': 'no-store' }); return res.end(); }
    const id = Number(u.searchParams.get('id') || 0);
    const animated = u.pathname === '/canvas' || u.pathname === '/game';
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(`<!doctype html><meta charset="utf-8"><title>A adaptive ${id}</title>
      <style>html,body{margin:0;width:100%;height:100%;background:rgb(${50 + id * 30},${80 + id * 15},${120 + id * 10});color:white;font:20px sans-serif}canvas{width:100%;height:80%}</style>
      <div id="label">PAGE ${id}</div><input id="agent-input">${animated ? '<canvas id=c width=640 height=360></canvas>' : ''}
      <script>
      window.__m={id:${id},ticks50:0,ticks250:0,fetchOk:0,fetchErr:0,wsMessages:0,raf:0,keys:[],clicks:0,visibility:document.visibilityState};
      setInterval(()=>window.__m.ticks50++,50);setInterval(()=>window.__m.ticks250++,250);
      setInterval(()=>fetch('/ping?id=${id}&n='+window.__m.fetchOk,{cache:'no-store'}).then(r=>{if(r.ok)window.__m.fetchOk++}).catch(()=>window.__m.fetchErr++),500);
      const ws=new WebSocket('ws://'+location.host+'/ws?id=${id}');ws.onmessage=()=>window.__m.wsMessages++;
      document.addEventListener('keydown',e=>window.__m.keys.push(e.key));
      document.addEventListener('click',()=>window.__m.clicks++);
      ${animated ? `const c=document.querySelector('canvas'),x=c.getContext('2d');function frame(t){window.__m.raf++;x.fillStyle='#17314a';x.fillRect(0,0,640,360);x.fillStyle='hsl('+((t/10+${id}*53)%360)+',80%,60%)';x.fillRect((t/5+${id}*70)%600,140,40,40);requestAnimationFrame(frame)}requestAnimationFrame(frame);` : ''}
      </script>`);
  });
  wss = new WebSocket.Server({ noServer: true });
  server.on('upgrade', (req, socket, head) => wss.handleUpgrade(req, socket, head, ws => {
    wss.emit('connection', ws, req); let n = 0;
    const timer = setInterval(() => { if (ws.readyState === WebSocket.OPEN) ws.send(String(++n)); }, 300);
    ws.on('close', () => clearInterval(timer));
  }));
  return new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
}

function captureFrontmostPid() {
  try { return Number(execFileSync('osascript', ['-e', 'tell application \"System Events\" to get unix id of first process whose frontmost is true'], { encoding: 'utf8' }).trim()) || null; } catch { return null; }
}
function restoreFrontmostApp() {
  if (!previousFrontmostPid) return;
  try { execFileSync('osascript', ['-e', `tell application \"System Events\" to set frontmost of (first process whose unix id is ${previousFrontmostPid}) to true`], { stdio: 'ignore' }); } catch {}
}

function processSample() {
  let rows = [];
  try {
    rows = execFileSync('ps', ['-axo', 'pid=, %cpu=, rss=, command='], { encoding: 'utf8' }).trim().split('\n').map(line => {
      const m = line.trim().match(/^(\d+)\s+([\d.]+)\s+(\d+)\s+(.+)$/);
      return m ? { pid: +m[1], cpu: +m[2], rss: +m[3], command: m[4] } : null;
    }).filter(x => x && x.command.includes(profile));
  } catch {}
  return { processCount: rows.length, rendererCount: rows.filter(x => /--type=renderer/.test(x.command)).length,
    gpuCount: rows.filter(x => /--type=gpu-process/.test(x.command)).length,
    cpuPercent: +rows.reduce((s, x) => s + x.cpu, 0).toFixed(1), rssMB: +(rows.reduce((s, x) => s + x.rss, 0) / 1024).toFixed(1) };
}

async function state(p) {
  return p.wc.executeJavaScript('({ ...window.__m, visibility:document.visibilityState, ready:document.readyState, href:location.href })');
}
async function snapshotAll() { return Promise.all(pages.map(state)); }
function fpsStats(values) {
  const a = values.filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return {};
  const at = q => a[Math.min(a.length - 1, Math.floor((a.length - 1) * q))];
  return { mean: +(a.reduce((s, x) => s + x, 0) / a.length).toFixed(2), median: at(.5), p10: at(.1), p90: at(.9), min: a[0], max: a[a.length - 1] };
}
function applyMode(activeIndex) {
  const active = pages[activeIndex];
  // Match PageManager._raiseView: background pages remain attached, an opaque backdrop
  // sits above them, and the active page is raised above the backdrop.
  for (const p of pages) p.view.setVisible(MODE === 'underlay' || p === active);
  win.contentView.addChildView(backdrop);
  win.contentView.addChildView(active.view);
  return active;
}
async function activateAgentTarget(targetIndex, restoreIndex) {
  const target = pages[targetIndex], previous = pages[restoreIndex];
  const focusBefore = BrowserWindow.getFocusedWindow() === win;
  const before = await state(target);
  const start = Date.now();
  applyMode(targetIndex);
  const frameStart = before.raf;
  let shotBytes = 0, inputOk = false, activeState;
  const deadline = Date.now() + 500;
  while (Date.now() < deadline) {
    const image = await target.wc.capturePage();
    shotBytes = image.toPNG().length;
    activeState = await state(target);
    if (shotBytes > 100 && activeState.raf > frameStart) break;
    await sleep(15);
  }
  const inputStart = Date.now();
  await target.wc.executeJavaScript("document.getElementById('agent-input').focus()");
  target.wc.sendInputEvent({ type: 'keyDown', keyCode: 'x' });
  target.wc.sendInputEvent({ type: 'char', keyCode: 'x' });
  target.wc.sendInputEvent({ type: 'keyUp', keyCode: 'x' });
  const inputState = await target.wc.executeJavaScript('window.__m.keys.slice(-1)[0]');
  inputOk = inputState === 'x';
  const inputMs = Date.now() - inputStart;
  const screenshotMs = Date.now() - start;
  applyMode(restoreIndex);
  await sleep(250);
  const restored = await state(previous);
  return { targetIndex, screenshotMs, inputMs, shotBytes, inputOk, targetRafAdvanced: !!(activeState && activeState.raf > frameStart),
    restoredPage: restored.id, restoredStateAlive: restored.ready === 'complete', focusBefore, focusAfter: BrowserWindow.getFocusedWindow() === win, focusUnchanged: (BrowserWindow.getFocusedWindow() === win) === focusBefore };
}

async function runRound(round) {
  const roundStart = Date.now();
  const activeStatic = 0, activeCanvas = 1;
  applyMode(activeStatic);
  const startStates = await snapshotAll();
  const samples = [], intervalFps = Array.from({ length: PAGE_COUNT }, () => []);
  let next = Date.now();
  const phaseSwitchAt = roundStart + Math.floor(DURATION / 2);
  let activeIndex = activeStatic, switched = false;
  while (Date.now() - roundStart < DURATION) {
    if (!switched && Date.now() >= phaseSwitchAt) { applyMode(activeCanvas); activeIndex = activeCanvas; switched = true; }
    if (Date.now() >= next) {
      const states = await snapshotAll();
      const row = { elapsedMs: Date.now() - roundStart, activeIndex, windowFocused: win.isFocused(),
        stack: win.contentView.children.map(v => v === backdrop ? 'backdrop' : pages.find(p => p.view === v)?.id ?? 'other'),
        views: pages.map(p => ({ id: p.id, visible: p.view.getVisible(), bounds: p.view.getBounds() })),
        pages: states.map((s, i) => ({ id: s.id, visibility: s.visibility, raf: s.raf, ticks50: s.ticks50, ticks250: s.ticks250,
          fetchOk: s.fetchOk, fetchErr: s.fetchErr, wsMessages: s.wsMessages })), ...processSample() };
      samples.push(row); log('SAMPLE', { mode: MODE, round, ...row });
      if (samples.length > 1) {
        const prev = samples[samples.length - 2], seconds = (row.elapsedMs - prev.elapsedMs) / 1000;
        if (seconds > 0) for (let i = 0; i < PAGE_COUNT; i++) intervalFps[i].push((row.pages[i].raf - prev.pages[i].raf) / seconds);
      }
      next = Date.now() + SAMPLE_MS;
    }
    await sleep(100);
    if (Date.now() - roundStart >= DURATION) break;
  }
  const endStates = await snapshotAll();
  const agent = await activateAgentTarget(2, activeIndex);
  const finalStates = await snapshotAll();
  const perPage = pages.map((p, i) => ({ id: i, visibility: endStates[i].visibility,
    rafDelta: endStates[i].raf - startStates[i].raf,
    rafFps: +((endStates[i].raf - startStates[i].raf) / (DURATION / 1000)).toFixed(2),
    intervalFps: fpsStats(intervalFps[i]),
    ticks50Delta: endStates[i].ticks50 - startStates[i].ticks50,
    ticks250Delta: endStates[i].ticks250 - startStates[i].ticks250,
    fetchOkDelta: endStates[i].fetchOk - startStates[i].fetchOk,
    fetchErrDelta: endStates[i].fetchErr - startStates[i].fetchErr,
    wsMessagesDelta: endStates[i].wsMessages - startStates[i].wsMessages,
    statePreserved: endStates[i].id === finalStates[i].id && endStates[i].ready === 'complete' }));
  const phaseRates = { gameWithStaticForeground: [], gameWithCanvasForeground: [], activeCanvas: [] };
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1], b = samples[i], seconds = (b.elapsedMs - a.elapsedMs) / 1000;
    if (seconds > 0 && a.activeIndex === b.activeIndex) {
      const gameFps = (b.pages[2].raf - a.pages[2].raf) / seconds;
      (b.activeIndex === 0 ? phaseRates.gameWithStaticForeground : phaseRates.gameWithCanvasForeground).push(gameFps);
      if (b.activeIndex === 1) phaseRates.activeCanvas.push((b.pages[1].raf - a.pages[1].raf) / seconds);
    }
  }
  const result = { mode: MODE, round, durationMs: DURATION, phaseRates: { gameWithStaticForeground: fpsStats(phaseRates.gameWithStaticForeground), gameWithCanvasForeground: fpsStats(phaseRates.gameWithCanvasForeground), activeCanvas: fpsStats(phaseRates.activeCanvas) }, startAt: new Date(roundStart).toISOString(),
    samples, perPage, agent, cpuRss: { min: Math.min(...samples.map(s => s.cpuPercent)), max: Math.max(...samples.map(s => s.cpuPercent)),
      avg: +(samples.reduce((s, x) => s + x.cpuPercent, 0) / samples.length).toFixed(1),
      rssAvgMB: +(samples.reduce((s, x) => s + x.rssMB, 0) / samples.length).toFixed(1),
      processAvg: +(samples.reduce((s, x) => s + x.processCount, 0) / samples.length).toFixed(1) } };
  log('ROUND_RESULT', result);
  return result;
}

async function cleanup() {
  for (const p of pages) { try { if (!p.wc.isDestroyed()) p.wc.close(); } catch {} }
  try { if (backdrop && !backdrop.webContents.isDestroyed()) backdrop.webContents.close(); } catch {}
  try { win?.destroy(); } catch {}
  try { wss?.close(); } catch {}
  try { server?.close(); } catch {}
  restoreFrontmostApp();
}

app.whenReady().then(async () => {
  try {
    await fixtureServer();
    profile = process.env.A_ADAPTIVE_PROFILE || path.join(os.tmpdir(), `bface-a-adaptive-${MODE}-${process.pid}`);
    previousFrontmostPid = captureFrontmostPid();
    win = new BrowserWindow({ width: 1000, height: 760, show: false, webPreferences: { backgroundThrottling: false } });
    win.on('closed', () => { win = null; });
    // A real foreground compositor is required for meaningful rAF and pixel tests. Restore the prior app on exit.
    win.show(); win.focus();
    try { execFileSync('osascript', ['-e', `tell application \"System Events\" to set frontmost of (first process whose unix id is ${process.pid}) to true`], { stdio: 'ignore' }); } catch (e) { log('FOCUS_WARNING', { error: e.message }); }
    log('WINDOW_READY', { visible: win.isVisible(), focused: win.isFocused(), previousFrontmostPid, bounds: win.getBounds() });
    const port = server.address().port;
    for (let i = 0; i < PAGE_COUNT; i++) {
      const view = new WebContentsView({ webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
      view.setBounds({ x: 0, y: 0, width: 1000, height: 760 });
      win.contentView.addChildView(view);
      view.webContents.setBackgroundThrottling(MODE === 'throttled');
      const route = i === 0 ? 'static' : i === 1 ? 'canvas' : i === 2 ? 'game' : 'js';
      await view.webContents.loadURL(`http://127.0.0.1:${port}/${route}?id=${i}`);
      await view.webContents.executeJavaScript('new Promise(resolve=>{const w=setInterval(()=>{if(window.__m&&window.__m.wsMessages>0){clearInterval(w);resolve(true)}},25)})');
      pages.push({ id: i, view, wc: view.webContents });
      log('PAGE_READY', { id: i, wcId: view.webContents.id, url: view.webContents.getURL() });
    }
    backdrop = new WebContentsView({ webPreferences: { contextIsolation: true, nodeIntegration: false } });
    backdrop.setBounds({ x: 0, y: 0, width: 1000, height: 760 });
    backdrop.setBackgroundColor('#ffffff');
    await backdrop.webContents.loadURL('data:text/html,<body style=margin:0;background:white>');
    win.contentView.addChildView(backdrop);
    const firstShot = await pages[0].wc.capturePage();
    let windowShot = null;
    try { const image = await win.capturePage(); const size = image.getSize(), bitmap = image.toBitmap(); const offset = (Math.min(size.height - 1, 700) * size.width + Math.min(size.width - 1, 950)) * 4; windowShot = { bytes: image.toPNG().length, size, sampleBGRA: [...bitmap.slice(offset, offset + 4)] }; } catch (error) { windowShot = { error: error.message }; }
    log('WINDOW_COMPOSITE_CAPTURE', { available: typeof win.capturePage === 'function', windowShot, stack: win.contentView.children.map(v => v === backdrop ? 'backdrop' : pages.find(p => p.view === v)?.id ?? 'other') });
    log('INITIAL_RENDER', { windowVisible: win.isVisible(), windowFocused: win.isFocused(), shotBytes: firstShot.toPNG().length, page0: await state(pages[0]), page1: await state(pages[1]) });
    // Save to a deterministic artifact location, not into user data or production files.
    const outDir = path.resolve(__dirname, '../.planning/2026-12-22-background-page-host-evaluation/evidence/A-adaptive');
    fs.mkdirSync(outDir, { recursive: true });
    const results = [];
    for (let round = 1; round <= ROUNDS; round++) results.push(await runRound(round));
    const report = { mode: MODE, rounds: ROUNDS, durationMs: DURATION, results, completedAt: new Date().toISOString() };
    const out = path.join(outDir, `${MODE}-${Date.now()}.json`);
    fs.writeFileSync(out, JSON.stringify(report, null, 2));
    log('REPORT_PATH', { out });
    log('SUMMARY', { mode: MODE, rounds: ROUNDS, results: results.map(r => ({ round: r.round, cpuRss: r.cpuRss, phaseRates: r.phaseRates, agent: r.agent })) });
    await cleanup(); app.quit();
  } catch (error) { log('FATAL', { error: error.stack || String(error) }); await cleanup(); app.exit(1); }
});
