'use strict';
// 隔离的真实 Electron 压力验证（绝不动用户正在用的 BFace / profile / 9223 / 9361 / 9362）：
// 1) 反复开/关 tab，且强制 CDP 轮换、开 canvas hook，核对关掉的 tab 在所有 per-tab 容器中无残留；
// 2) 一个页面制造 8000 个唯一 canvas，核对 canvas 元数据随有界 calls 淘汰，不再无界累积；
// 3) 512KB POST × 24（请求数远未到 1000）触发字节预算轮换，旧 body 失效、新 body 仍能抓到；
// 4) 全程检查用户 BFace (pid 18005) 存活。
const { spawn } = require('node:child_process');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..', '..');
const { Browser } = require(path.join(ROOT, 'tools/browser.cjs'));
const WebSocket = require(path.join(ROOT, 'node_modules/ws'));
const PORT = 9361;
const INSPECT_PORT = 9362;
const USER_BFACE_PID = 18005;
const USER_DATA = path.join(os.tmpdir(), `bface-chaos-verify-${process.pid}-${Date.now()}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`);
}
function isAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e && e.code === 'EPERM'; }
}
function tryConnect(port) {
  return new Promise((resolve) => {
    const s = net.connect(port, '127.0.0.1');
    s.once('connect', () => { s.destroy(); resolve(true); });
    s.once('error', () => { s.destroy(); resolve(false); });
  });
}
async function waitPort(port, timeoutMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) { if (await tryConnect(port)) return true; await sleep(200); }
  return false;
}
function getJson(url, timeoutMs = 1000) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      let s = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { s += c; });
      res.on('end', () => { try { resolve(JSON.parse(s)); } catch (e) { reject(e); } });
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}
function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://x');
      if (u.pathname === '/page' || u.pathname === '/flood' || u.pathname === '/post') {
        if (u.pathname === '/post') {
          let n = 0;
          req.on('data', (c) => { n += c.length; });
          req.on('end', () => {
            res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
            res.end(JSON.stringify({ got: n }));
          });
          return;
        }
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        return res.end('<!doctype html><meta charset="utf-8"><title>chaos</title><p>chaos</p>');
      }
      if (u.pathname === '/tiny') {
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
        return res.end('{"ok":true}');
      }
      if (u.pathname === '/marker' || u.pathname === '/after') {
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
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
let inspector = null;

async function attachInspector() {
  let target = null;
  const t0 = Date.now();
  while (Date.now() - t0 < 15000 && !target) {
    try {
      const list = await getJson(`http://127.0.0.1:${INSPECT_PORT}/json/list`);
      target = Array.isArray(list) ? list.find((x) => x && x.webSocketDebuggerUrl) : null;
    } catch {}
    if (!target) await sleep(200);
  }
  if (!target) throw new Error('Node inspector did not become available');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let seq = 0;
  const pending = new Map();
  await new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });
  ws.on('message', (buf) => {
    let msg;
    try { msg = JSON.parse(buf.toString()); } catch { return; }
    if (!msg.id || !pending.has(msg.id)) return;
    const p = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) return p.reject(new Error(JSON.stringify(msg.error)));
    const ex = msg.result && msg.result.exceptionDetails;
    if (ex) return p.reject(new Error((ex.exception && ex.exception.description) || ex.text || 'Runtime.evaluate exception'));
    p.resolve(msg.result && msg.result.result ? msg.result.result.value : undefined);
  });
  ws.on('close', () => {
    for (const p of pending.values()) p.reject(new Error('inspector closed'));
    pending.clear();
  });
  return {
    evaluate(expression) {
      return new Promise((resolve, reject) => {
        const id = ++seq;
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: {
          expression, awaitPromise: true, returnByValue: true, includeCommandLineAPI: false,
        } }));
      });
    },
    close() { try { ws.close(); } catch {} },
  };
}

function pmEval(body) {
  return inspector.evaluate(
    `(async () => { const req = process.getBuiltinModule('module').createRequire(${JSON.stringify(path.join(ROOT, 'package.json'))}); ` +
    `const mod = req(${JSON.stringify(path.join(ROOT, 'src/main/page_manager.js'))}); ` +
    `const pm = mod.PageManager._instance; if (!pm) throw new Error('PageManager._instance missing'); ` +
    body + ' })()'
  );
}

function inspectState(closedIds) {
  return pmEval(`
    const ts = req(${JSON.stringify(path.join(ROOT, 'src/shared/tab_state.cjs'))});
    const closed = new Set(${JSON.stringify(closedIds)});
    const has = (map, id) => !!(map && typeof map.has === 'function' && map.has(id));
    const perTabLeaks = [];
    for (const row of (ts.PER_TAB || [])) {
      const c = pm[row.field];
      if (!c || !closed.size) continue;
      if (row.byValue) {
        if (typeof c.entries === 'function') {
          for (const [, v] of c.entries()) if (closed.has(v)) { perTabLeaks.push(row.field); break; }
        }
      } else if (typeof c.has === 'function') {
        for (const id of closed) if (c.has(id)) { perTabLeaks.push(row.field); break; }
      }
    }
    const explicitLeaks = [];
    const n = pm.networkMonitor, cv = pm.canvasMonitor;
    for (const field of ['_networkRequestMap', '_cdpTabs', '_snapshots', '_captureGates']) {
      const c = pm[field];
      if (!c || !closed.size) continue;
      if (typeof c.has === 'function') {
        for (const id of closed) if (c.has(id)) { explicitLeaks.push(field); break; }
      }
    }
    if (closed.size) {
      if (cv && cv.tabs && typeof cv.tabs.has === 'function') {
        for (const id of closed) if (cv.tabs.has(id)) { explicitLeaks.push('canvasMonitor.tabs'); break; }
      }
      for (const [label, map] of [
        ['networkMonitor._tabConfig', n._tabConfig],
        ['networkMonitor._captureEpochs', n._captureEpochs],
        ['networkMonitor._fetchers', n._fetchers],
      ]) {
        for (const id of closed) if (has(map, id)) { explicitLeaks.push(label); break; }
      }
      const recs = n._records;
      if (recs && typeof recs.values === 'function') {
        for (const rec of recs.values()) {
          if (rec && closed.has(rec.tab_id)) { explicitLeaks.push('networkMonitor._records'); break; }
        }
      }
    }
    return {
      totalTabs: pm.tabs.size,
      sizes: {
        tabs: pm.tabs.size,
        cdpTabs: pm._cdpTabs.size,
        requestMap: pm._networkRequestMap.size,
        snapshots: pm._snapshots.size,
        canvasTabs: cv.tabs.size,
        netConfig: n._tabConfig.size,
        netEpoch: n._captureEpochs.size,
        netFetchers: n._fetchers.size,
        netRecords: n._records.size,
      },
      perTabLeaks,
      explicitLeaks,
    };
  `);
}

async function main() {
  server = await startServer();
  const HOST = `http://127.0.0.1:${server.address().port}`;
  for (const p of [PORT, INSPECT_PORT]) {
    if (await tryConnect(p)) throw new Error(`port ${p} already in use; refuse to touch it`);
  }
  check('user BFace pid 18005 alive before chaos', isAlive(USER_BFACE_PID));
  const electronPath = require(path.join(ROOT, 'node_modules/electron'));
  const env = {
    ...process.env,
    AI_BROWSER_PORT: String(PORT),
    AI_BROWSER_USER_DATA: USER_DATA,
    AI_BROWSER_VIEW_PARTITION: 'persist:bface-chaos-verify-' + process.pid,
    AI_BROWSER_START_HIDDEN: '1',
    AI_BROWSER_LAUNCHED_BY_AGENT: '1',
    AI_BROWSER_START_URL: '',
    AI_BROWSER_CANVAS_HOOK: '1',
  };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.AI_BROWSER_BG_MUTE;
  child = spawn(electronPath, [`--inspect=127.0.0.1:${INSPECT_PORT}`, '.'], {
    cwd: ROOT, stdio: 'ignore', detached: true, env,
  });
  console.log('spawned isolated Electron main pid', child.pid, 'port', PORT, 'inspect', INSPECT_PORT, 'userData', USER_DATA);
  if (!(await waitPort(PORT, 30000))) throw new Error('WS port did not open');
  browser = new Browser(PORT);
  await browser.ready();
  const call = (method, params = {}) => browser.call(method, params);
  const api = async (method, params = {}) => {
    const r = await call(method, params);
    if (r && r.error) throw new Error(`${method}: ${JSON.stringify(r.error)}`);
    return r ? r.result : undefined;
  };
  const ev = async (js, tab, timeoutMs = 30000) => {
    const out = await Promise.race([
      call('ui.evaluate', { js, tab }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('evaluate timeout')), timeoutMs)),
    ]);
    if (out && out.error) throw new Error(`evaluate: ${JSON.stringify(out.error)}`);
    return out && out.result ? out.result.value : undefined;
  };
  const tabs = async () => (await api('ui.list_tabs', {})).tabs;
  const netList = async (params) => api('ui.network_list', params);

  const info = await api('ui.server_info', {});
  check('isolated instance identity matches spawned pid', info && info.pid === child.pid, { pid: info && info.pid, expected: child.pid });
  check('audited instance is not user BFace', info && info.pid !== USER_BFACE_PID, info && info.pid);
  inspector = await attachInspector();
  console.log('Node inspector attached');

  const baselineTabs = await tabs();
  const baseState = await inspectState([]);
  console.log('baseline', JSON.stringify(baseState));
  const closedIds = [];
  const oldBudgets = await pmEval('return { count: pm._networkCaptureBudget, bytes: pm._networkCaptureByteBudget };');
  await pmEval('pm._networkCaptureBudget = 2; pm._networkCaptureByteBudget = 256; return true;');
  console.log('forced tiny capture budgets for churn:', JSON.stringify(oldBudgets));

  // ---- 1) tab churn: open + configure network/canvas + request + close ----
  const ROUNDS = 4, PER_ROUND = 15;
  let churnOk = true, totalOpened = 0, totalClosed = 0, rotateSeen = 0;
  for (let round = 0; round < ROUNDS; round++) {
    const roundTabs = [];
    for (let i = 0; i < PER_ROUND; i++) {
      const r = await api('ui.new_tab', { url: `${HOST}/page?round=${round}&i=${i}`, show: false });
      if (!r || !r.tab) throw new Error('new_tab returned no tab: ' + JSON.stringify(r));
      roundTabs.push(r.tab);
    }
    totalOpened += roundTabs.length;
    const deadline = Date.now() + 20000;
    let loaded = false;
    while (Date.now() < deadline) {
      const flags = await Promise.all(roundTabs.map((t) =>
        ev("document.readyState === 'complete' && location.pathname === '/page'", t).catch(() => false)));
      if (flags.every(Boolean)) { loaded = true; break; }
      await sleep(100);
    }
    if (!loaded) throw new Error('round tabs did not load');
    for (const t of roundTabs) {
      await api('ui.network_configure', { tab: t, capture_bodies: 'all' });
      await api('ui.canvas_configure', { tab: t, mode: 'semantic' });
      await ev("fetch('/tiny?x=' + Date.now()).then(r => r.text()).then(x => x.includes('ok'))", t);
    }
    // half close immediately (racing in-flight CDP rotation), half after rotation has had time to finish
    for (let i = 0; i < roundTabs.length; i += 2) {
      await api('ui.close_tab', { tab: roundTabs[i] });
      closedIds.push(roundTabs[i]);
      totalClosed += 1;
    }
    await sleep(350);
    for (let i = 1; i < roundTabs.length; i += 2) {
      await api('ui.close_tab', { tab: roundTabs[i] });
      closedIds.push(roundTabs[i]);
      totalClosed += 1;
    }
    console.log('churn round', round + 1, 'done; opened', totalOpened, 'closed', totalClosed);
  }
  await sleep(1200);
  await pmEval(`pm._networkCaptureBudget = ${JSON.stringify(oldBudgets.count)}; pm._networkCaptureByteBudget = ${JSON.stringify(oldBudgets.bytes)}; return true;`);
  const afterChurn = await inspectState(closedIds);
  console.log('after churn state', JSON.stringify(afterChurn));
  check('tab churn: every opened tab closed', churnOk && totalOpened === totalClosed && totalOpened === ROUNDS * PER_ROUND, { totalOpened, totalClosed });
  check('tab churn: no per-tab state leaked after close', afterChurn.perTabLeaks.length === 0 && afterChurn.explicitLeaks.length === 0,
    { perTabLeaks: afterChurn.perTabLeaks, explicitLeaks: afterChurn.explicitLeaks, sizes: afterChurn.sizes });
  check('tab churn: tab count returns to baseline', afterChurn.totalTabs === baselineTabs.length, { after: afterChurn.totalTabs, baseline: baselineTabs.length });

  // ---- 2) 8000 unique canvases on one page ----
  const floodTab = (await api('ui.new_tab', { url: `${HOST}/flood`, show: false })).tab;
  {
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      if (await ev("document.readyState === 'complete' && location.pathname === '/flood'", floodTab).catch(() => false)) break;
      await sleep(100);
    }
    await api('ui.canvas_configure', { tab: floodTab, mode: 'semantic' });
    const FLOOD = 8000;
    const t0 = Date.now();
    const loop = await ev(
      `(function(){ var t0 = performance.now(); for (var i = 0; i < ${FLOOD}; i++) { ` +
      `var c = document.createElement('canvas'); c.width = 1; c.height = 1; ` +
      `var x = c.getContext('2d'); x.fillRect(0, 0, 1, 1); } return { ms: performance.now() - t0 }; })()`,
      floodTab, 60000);
    console.log('canvas flood created', FLOOD, 'canvases in', Date.now() - t0, 'ms; page loop', JSON.stringify(loop));
    let cl = null;
    for (let i = 0; i < 60; i++) {
      cl = await api('ui.canvas_list', { tab: floodTab });
      if (cl && cl.retention && cl.retention.calls >= cl.retention.max_calls && cl.retention.dropped_calls > 0) break;
      await sleep(200);
    }
    await sleep(500);
    cl = await api('ui.canvas_list', { tab: floodTab });
    const canvases = cl.canvases || [];
    const ids = new Set(canvases.map((c) => c.canvas_id));
    const retainedSum = canvases.reduce((n, c) => n + c.calls_retained, 0);
    const hasFirst = [...ids].some((id) => /:1$/.test(id));
    const hasLast = [...ids].some((id) => new RegExp(':' + FLOOD + '$').test(id));
    console.log('canvas list after flood:', JSON.stringify({ canvases: canvases.length, retention: cl.retention, hasFirst, hasLast, firstId: ids.values().next().value }));
    check('canvas flood: call retention bounded by count/bytes', cl.retention.calls <= cl.retention.max_calls && cl.retention.bytes <= cl.retention.max_bytes && cl.retention.dropped_calls > 0,
      cl.retention);
    check('canvas flood: canvas list no longer grows with every unique canvas', canvases.length > 0 && canvases.length < FLOOD && canvases.length * 2 <= cl.retention.calls + 10,
      { canvases: canvases.length, calls: cl.retention.calls, flood: FLOOD });
    check('canvas flood: metadata derives from retained calls only', retainedSum === cl.retention.calls && hasLast && !hasFirst,
      { retainedSum, calls: cl.retention.calls, hasLast, hasFirst });
    await api('ui.close_tab', { tab: floodTab });
    closedIds.push(floodTab);
  }

  // ---- 3) byte budget rotation: 24 × 512KB POST (<1000 requests) ----
  const postTab = (await api('ui.new_tab', { url: `${HOST}/post`, show: false })).tab;
  {
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      if (await ev("document.readyState === 'complete' && location.pathname === '/post'", postTab).catch(() => false)) break;
      await sleep(100);
    }
    // 'none' 只让 body 保持 lazy（不提前抓进内存），请求元数据仍会记录；
    // 这样旧记录的 lazy body 在 CDP 代次轮换后会正确地变成 unavailable。
    await api('ui.network_configure', { tab: postTab, capture_bodies: 'none' });
    await ev("fetch('/marker?m=byte').then(r => r.text())", postTab);
    await sleep(600);
    const ml = await netList({ tab: postTab, url_contains: '/marker', limit: 10 });
    const marker = (ml.requests || []).find((r) => String(r.url || '').includes('/marker'));
    check('byte rotation setup: marker request observed and body pending', !!marker && marker.response_body_state === 'lazy',
      marker && { id: marker.network_id, state: marker.response_body_state, phase: marker.request_phase });
    const epochBefore = await pmEval(`return pm.networkMonitor.captureEpoch(${Number(postTab)});`);
    const sent = await ev(
      `(function(){ window.__post = { i: 0, ok: 0, finished: false }; ` +
      `(async function(){ var body = 'x'.repeat(524288); ` +
      `for (var i = 1; i <= 24; i++) { try { var r = await fetch('/post?i=' + i, { method: 'POST', body: body, ` +
      `headers: { 'content-type': 'text/plain' }, cache: 'no-store' }); await r.text(); window.__post.ok++; } catch (e) {} ` +
      `window.__post.i = i; } window.__post.finished = true; })(); return true; })()`, postTab, 10000);
    let postState = null;
    for (let i = 0; i < 300; i++) {
      postState = await ev('window.__post', postTab);
      if (postState && postState.finished) break;
      await sleep(200);
    }
    console.log('POST flood result', JSON.stringify(postState), 'sent=', sent);
    await sleep(1200);
    const epochAfter = await pmEval(`return pm.networkMonitor.captureEpoch(${Number(postTab)});`);
    const ml2 = await netList({ tab: postTab, url_contains: '/marker', limit: 10 });
    const marker2 = (ml2.requests || []).find((r) => marker && r.network_id === marker.network_id);
    check('byte rotation: 24 POSTs (well under request budget) rotated CDP capture', epochAfter > epochBefore && postState && postState.finished && postState.ok === 24,
      { epochBefore, epochAfter, postState, dropped: ml2.dropped_records });
    check('byte rotation: old lazy body invalidated to unavailable', !!marker2 && marker2.response_body_state === 'unavailable',
      marker2 && { state: marker2.response_body_state, phase: marker2.request_phase });
    await api('ui.network_configure', { tab: postTab, capture_bodies: 'all' });
    await ev("fetch('/after?byte=1').then(r => r.text())", postTab);
    await sleep(800);
    const al = await netList({ tab: postTab, url_contains: '/after', limit: 10 });
    const afterRec = (al.requests || [])[0];
    let afterState = null;
    if (afterRec) {
      try {
        const g = await api('ui.network_get', { network_id: afterRec.network_id, include_response_body: true });
        afterState = g.response && g.response.body && g.response.body.state;
      } catch (e) { afterState = 'ERR:' + String(e.message || e).slice(0, 120); }
    }
    check('byte rotation: capture still works after rotation', !!afterRec && afterState === 'captured', { state: afterState });
    await api('ui.close_tab', { tab: postTab });
    closedIds.push(postTab);
  }

  await sleep(800);
  const finalState = await inspectState(closedIds);
  const endTabs = await tabs();
  console.log('final state', JSON.stringify(finalState), 'api tabs', endTabs.length);
  check('final: all stress tabs cleaned up without leaks', finalState.perTabLeaks.length === 0 && finalState.explicitLeaks.length === 0,
    { perTabLeaks: finalState.perTabLeaks, explicitLeaks: finalState.explicitLeaks, sizes: finalState.sizes });
  check('final: tab count equals baseline', endTabs.length === baselineTabs.length && finalState.totalTabs === baselineTabs.length,
    { api: endTabs.length, pm: finalState.totalTabs, baseline: baselineTabs.length });
  check('user BFace pid 18005 still alive after chaos', isAlive(USER_BFACE_PID));

  const failed = results.filter((r) => !r.ok);
  console.log(`\n=== chaos verify ${results.length - failed.length}/${results.length} PASS ===`);
  if (failed.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error('FATAL', e);
  process.exitCode = 1;
}).finally(async () => {
  try { if (inspector) inspector.close(); } catch {}
  try { if (browser) await browser.close?.(); } catch {}
  try { if (child) process.kill(-child.pid, 'SIGKILL'); } catch {}
  try { if (server) server.close(); } catch {}
});
