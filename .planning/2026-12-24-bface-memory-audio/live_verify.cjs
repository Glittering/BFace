'use strict';
// 隔离的真实 Electron 验证（绝不动用户正在用的 BFace / profile / 9223）：
// 1) 只允许 active tab 出声：后台 tab 必须 muted，切走后原 active 必须静音；
// 2) CDP Network 代次轮换真的发生：1000 请求后旧的 lazy body 变 unavailable，
//    新请求仍能正常抓到 body；随后多轮请求下 renderer footprint 不线性增长。
const { spawn, execFileSync } = require('node:child_process');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..', '..');
const { Browser } = require(path.join(ROOT, 'tools/browser.cjs'));
const PORT = 9351;
const USER_DATA = path.join(os.tmpdir(), `bface-live-verify-${process.pid}-${Date.now()}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`);
}
function tryConnect() {
  return new Promise((resolve) => {
    const s = net.connect(PORT, '127.0.0.1');
    s.once('connect', () => { s.destroy(); resolve(true); });
    s.once('error', () => { s.destroy(); resolve(false); });
  });
}
async function waitPort(timeoutMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) { if (await tryConnect()) return true; await sleep(200); }
  return false;
}
function footprintMB(pid) {
  const out = execFileSync('footprint', ['-p', String(pid)], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  const m = out.match(/Footprint:\s+([\d.]+)\s*(KB|MB|GB)/);
  if (!m) throw new Error('footprint parse failed: ' + out.slice(0, 300));
  const n = Number(m[1]);
  return m[2] === 'GB' ? n * 1024 : m[2] === 'KB' ? n / 1024 : n;
}
function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://x');
      if (u.pathname === '/page') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        return res.end('<!doctype html><meta charset="utf-8"><title>BFace verify</title><p>verify</p>');
      }
      if (u.pathname === '/audio') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        return res.end(`<!doctype html><meta charset="utf-8"><title>tone</title><script>
          window.__tone = (function(){ try {
            var c = new (window.AudioContext || window.webkitAudioContext)();
            var o = c.createOscillator(), g = c.createGain();
            g.gain.value = 0.05; o.frequency.value = ${Number(u.searchParams.get('f')) || 440}; o.type = 'sine';
            o.connect(g); g.connect(c.destination); o.start(); c.resume();
            return c.state;
          } catch (e) { return 'ERR:' + e.message; } })();
        </script>`);
      }
      if (u.pathname === '/x') {
        res.writeHead(200, { 'content-type': 'application/javascript', 'cache-control': 'no-store' });
        return res.end('void 0;/*' + 'x'.repeat(32) + '*/');
      }
      if (u.pathname === '/marker' || u.pathname === '/after') {
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        return res.end(JSON.stringify({ who: u.pathname }));
      }
      res.writeHead(404); res.end('no');
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}
let child = null;
let browser = null;
let server = null;
async function main() {
  server = await startServer();
  const HOST = `http://127.0.0.1:${server.address().port}`;
  if (await tryConnect()) throw new Error(`port ${PORT} already in use; refuse to touch it`);
  const electronPath = require(path.join(ROOT, 'node_modules/electron'));
  const env = { ...process.env, AI_BROWSER_PORT: String(PORT), AI_BROWSER_USER_DATA: USER_DATA,
    AI_BROWSER_VIEW_PARTITION: 'persist:bface-live-verify-' + process.pid,
    AI_BROWSER_START_HIDDEN: '1', AI_BROWSER_LAUNCHED_BY_AGENT: '1',
    AI_BROWSER_START_URL: '', AI_BROWSER_NETWORK_MAX_RECORDS: '6000',
    AI_BROWSER_NETWORK_MAX_BODY_BYTES: '33554432', AI_BROWSER_NETWORK_MAX_POST_DATA: '1048576' };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.AI_BROWSER_BG_MUTE;
  child = spawn(electronPath, ['.'], { cwd: ROOT, stdio: 'ignore', detached: true, env });
  console.log('spawned isolated Electron main pid', child.pid, 'port', PORT, 'userData', USER_DATA);
  if (!(await waitPort(30000))) throw new Error('WS port did not open');
  browser = new Browser(PORT);
  await browser.ready();
  const info = (await browser.call('ui.server_info', {})).result;
  check('isolated instance identity matches spawned pid', info && info.pid === child.pid, { pid: info && info.pid, expected: child.pid });
  check('audited instance is not the user BFace (9223)', info && info.pid !== 18005, info && info.pid);
  const call = (method, params = {}) => browser.call(method, params);
  const ev = async (js, tab) => (await call('ui.evaluate', { js, tab }))?.result?.value;
  const list = async () => (await call('ui.list_tabs', {})).result.tabs;
  const netList = async (params) => (await call('ui.network_list', params)).result;

  // 1) 声音：两个都在发声的 tab，只有一个 active 可出声
  const a = (await call('ui.new_tab', { url: HOST + '/audio?f=440' })).result.tab;
  await sleep(1200);
  const b = (await call('ui.new_tab', { url: HOST + '/audio?f=880' })).result.tab;
  await sleep(1200);
  await call('ui.set_active_tab', { tab: a });
  await sleep(400);
  const toneA = await ev('window.__tone', a);
  const toneB = await ev('window.__tone', b);
  let tabs = await list();
  const rowA = tabs.find((t) => t.id === a), rowB = tabs.find((t) => t.id === b);
  console.log('audio contexts:', { a: toneA, b: toneB }, 'rows:', { a: { active: rowA.active, muted: rowA.muted, audible: rowA.audible }, b: { active: rowB.active, muted: rowB.muted, audible: rowB.audible } });
  check('active tab is not muted', rowA.active === true && rowA.muted !== true, { muted: rowA.muted, audible: rowA.audible });
  check('background tab is muted', rowB.active === false && rowB.muted === true, { muted: rowB.muted, audible: rowB.audible });
  check('every non-active tab is muted', tabs.filter((t) => t.id !== a).every((t) => t.muted === true), tabs.map((t) => ({ id: t.id, active: t.active, muted: t.muted })));
  await call('ui.set_active_tab', { tab: b });
  await sleep(400);
  tabs = await list();
  check('after switch: old active muted, new active unmuted', tabs.find((t) => t.id === a).muted === true && tabs.find((t) => t.id === b).muted !== true,
    { a: { active: tabs.find((t) => t.id === a).active, muted: tabs.find((t) => t.id === a).muted }, b: { active: tabs.find((t) => t.id === b).active, muted: tabs.find((t) => t.id === b).muted } });
  await call('ui.close_tab', { tab: a });
  await call('ui.close_tab', { tab: b });

  // 2) CDP 代次轮换：先放一条 lazy quote，再灌 1100 条 fetch
  const tab = (await call('ui.new_tab', { url: HOST + '/page' })).result.tab;
  for (let i = 0; i < 50; i++) { if (String(await ev('location.href', tab)).includes('/page')) break; await sleep(200); }
  await sleep(500);
  await call('ui.network_configure', { tab, capture_bodies: 'none' });
  await ev("fetch('/marker?m=' + Date.now()).then(r => r.text())", tab);
  await sleep(500);
  const markerList = await netList({ tab, url_contains: '/marker', limit: 20 });
  const marker = (markerList.requests || []).find((r) => r.url.includes('/marker'));
  check('lazy marker captured before rotation', !!marker && marker.response_body_state === 'lazy', marker && { id: marker.network_id, state: marker.response_body_state, phase: marker.request_phase });
  if (!marker) throw new Error('marker not captured');
  const m = /^\d+:(\d+)\./.exec(marker.network_id || '');
  const rendererPid = m && Number(m[1]);
  check('renderer pid recoverable from CDP requestId', Number.isInteger(rendererPid) && rendererPid > 0, { network_id: marker.network_id, rendererPid });
  const fpBefore = footprintMB(rendererPid);
  console.log('renderer footprint before flood:', fpBefore.toFixed(1), 'MB');
  const t0 = Date.now();
  const FLOOD = 5200;
  await ev(`window.__flood={done:0,finished:false};(async()=>{ for(let i=0;i<${FLOOD};i++){ const r=await fetch('/x?i='+i,{cache:'no-store'}); await r.arrayBuffer(); window.__flood.done=i+1; if(i%200===0) await new Promise(r=>setTimeout(r,0)); } window.__flood.finished=true; })(), 'started'`, tab);
  let flood = null;
  for (let i = 0; i < 600; i++) {
    flood = await ev('window.__flood', tab);
    if (flood && flood.finished) break;
    await sleep(200);
  }
  console.log('flood', flood, 'in', ((Date.now() - t0) / 1000).toFixed(1), 's');
  if (!flood || !flood.finished || flood.done !== FLOOD) throw new Error('flood did not finish: ' + JSON.stringify(flood));
  await sleep(1500);
  const fpAfter = footprintMB(rendererPid);
  console.log('renderer footprint after flood:', fpAfter.toFixed(1), 'MB');
  const markerAfter = await netList({ tab, url_contains: '/marker', limit: 20 });
  const mrow = (markerAfter.requests || []).find((r) => r.network_id === marker.network_id);
  check('old lazy body was invalidated by real CDP rotation', !!mrow && mrow.response_body_state === 'unavailable',
    mrow && { state: mrow.response_body_state, request_phase: mrow.request_phase, dropped: markerAfter.dropped_records });
  const oldRead = await call('ui.network_get', { network_id: marker.network_id, include_response_body: true });
  const err = oldRead.error || null;
  const bodyCode = (err && (err.code ?? (err.data && err.data.code))) ?? null;
  const bodyMsg = String((err && err.message) || '');
  check('old body read fails with stable unavailable reason, not stale success', (bodyCode === -32022 || /NETWORK_BODY_UNAVAILABLE/.test(bodyMsg)) && /CDP Network storage was cleared/.test(bodyMsg), { bodyCode, bodyMsg: bodyMsg.slice(0, 180), keys: err ? Object.keys(err) : null });

  await call('ui.network_configure', { tab, capture_bodies: 'all' });
  await ev("fetch('/after?a=' + Date.now()).then(r => r.text())", tab);
  await sleep(800);
  const afterList = await netList({ tab, url_contains: '/after', limit: 20 });
  const afterRec = (afterList.requests || [])[0];
  let afterBody = null, afterState = null;
  if (afterRec) {
    try { const g = (await call('ui.network_get', { network_id: afterRec.network_id, include_response_body: true })).result; afterBody = g.response && g.response.body; afterState = afterBody && afterBody.state; }
    catch (e) { afterState = 'ERR:' + String(e.message || e).slice(0, 120); }
  }
  check('after rotation capture keeps working (new body captured)', afterRec && afterState === 'captured' && (!afterBody || String(afterBody.raw && afterBody.raw.data || '').includes('/after')),
    { state: afterState, phase: afterRec && afterRec.request_phase });
  check('renderer footprint stays bounded over 5+ rotations (not linear CDP leak)', fpAfter - fpBefore < 180, { beforeMB: Number(fpBefore.toFixed(1)), afterMB: Number(fpAfter.toFixed(1)), deltaMB: Number((fpAfter - fpBefore).toFixed(1)), rotations: Math.floor(FLOOD / 1000) });

  const failed = results.filter((r) => !r.ok);
  console.log(`\n=== live verify ${results.length - failed.length}/${results.length} PASS ===`);
  if (failed.length) process.exitCode = 1;
}
main().catch((e) => { console.error('FATAL', e); process.exitCode = 1; }).finally(async () => {
  try { if (browser) await browser.close?.(); } catch {}
  try { if (child) process.kill(-child.pid, 'SIGKILL'); } catch {}
  try { if (server) server.close(); } catch {}
});
