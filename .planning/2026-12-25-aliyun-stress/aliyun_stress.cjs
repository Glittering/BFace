#!/usr/bin/env node
'use strict';
// Real-page stress test on the isolated fixed BFace (WS 9371).
// It NEVER touches the user's BFace (18005 / 9223 / ~/.ai-browser).
// The cloned public profile is logged in; aliyun-tx8 was redirected to login
// and is closed after recording that fact.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const ROOT = path.resolve(__dirname, '..', '..');
const { Browser } = require(path.join(ROOT, 'tools/browser.cjs'));
const { runtime, sleep, attachInspector, pmEval, sanitizeUrl, summarizeMetrics, getJson } = require('./stress_helpers.cjs');
const LOG = path.join(__dirname, 'stress_run.log');
const SAMPLES = path.join(__dirname, 'stress_samples.jsonl');
const RESULT = path.join(__dirname, 'stress_result.json');
const USER_BFACE_PID = 18005;
const TOKEN_URL = 'https://platform.qianwenai.com/home/analytics/token-plan/individual';
const MAX_TEST_WS_MB = Number(process.env.MAX_TEST_WS_MB || 7200);
const TEST_WAIT_SCALE = Number(process.env.TEST_WAIT_SCALE || 1);
const b = new Browser(runtime.port);
let inspector = null;
let seq = 0;
let activeTab = 2;
let baselineSample = null;
let peakSample = null;
let lastCollected = null;
const allCrashed = new Set();
const events = [];
const pages = [];
const perfRuns = [];
const checks = {};
let closedIds = [];
fs.writeFileSync(LOG, '');
fs.writeFileSync(SAMPLES, '');

function log(...args) {
  const line = `[${new Date().toISOString()}] ` + args.map((x) => typeof x === 'string' ? x : JSON.stringify(x)).join(' ');
  console.log(line);
  fs.appendFileSync(LOG, line + '\n');
}
function alive(pid) { try { process.kill(pid, 0); return true; } catch { return false; } }
async function api(m, p = {}, t = 30000) {
  const r = await b.call(m, p, t);
  if (r && r.error) throw new Error(`${m}: ${JSON.stringify(r.error)}`);
  return r && r.result;
}
async function rawCall(m, p = {}, t = 30000) {
  try { return await b.call(m, p, t); } catch (e) { return { transportError: String(e && e.message || e) }; }
}
const PROBE_JS = `(() => {
  const u = new URL(location.href);
  const text = (document.body && document.body.innerText) || '';
  return {
    url: u.origin + u.pathname, ready: document.readyState, title: document.title,
    bodyLen: text.length, inputs: document.querySelectorAll('input').length,
    passwordInputs: document.querySelectorAll('input[type=password]').length,
    frames: document.querySelectorAll('iframe').length,
    hasLoginText: /登录|sign in|log in/i.test(text.slice(0, 3000)),
  };
})()`;
async function pageProbe(tabId, timeout = 6000) {
  const t0 = Date.now();
  const r = await rawCall('ui.evaluate', { tab: Number(tabId), js: PROBE_JS }, timeout);
  const ms = Date.now() - t0;
  if (r.error) return { error: String(r.error.message || JSON.stringify(r.error)).slice(0, 220), ms };
  if (r.transportError) return { error: r.transportError, ms };
  const value = r.result && r.result.value;
  return value ? { ...value, ms } : { error: 'empty evaluate result', ms };
}
async function waitReady(tabId, tries = 18, gapMs = 1000) {
  let p = null;
  for (let i = 0; i < tries; i++) {
    await sleep(gapMs);
    p = await pageProbe(tabId, 6000);
    if (p && !p.error && p.ready === 'complete' && p.bodyLen > 40) {
      await sleep(1500);
      const p2 = await pageProbe(tabId, 6000);
      return p2 && !p2.error ? p2 : p;
    }
  }
  return p;
}
async function collect(label) {
  seq += 1;
  const at = new Date().toISOString();
  let tabs = [];
  let tabsError = null;
  try { tabs = (await api('ui.list_tabs', {}, 20000)).tabs; }
  catch (e) { tabsError = String(e.message || e); }
  let m = null, mError = null;
  try {
    m = await pmEval(inspector, `
      const app = req('electron').app;
      const out = {
        appMetrics: app.getAppMetrics(),
        tabs: pm.tabs.size,
        cdpTabs: pm._cdpTabs.size,
        requestMap: pm._networkRequestMap.size,
        snapshots: pm._snapshots.size,
        netRecords: pm.networkMonitor._records.size,
        netEpochs: [...pm.networkMonitor._captureEpochs],
        canvasTabs: pm.canvasMonitor && pm.canvasMonitor.tabs ? pm.canvasMonitor.tabs.size : null,
        netConfig: pm.networkMonitor._tabConfig ? pm.networkMonitor._tabConfig.size : null,
        netFetchers: pm.networkMonitor._fetchers ? pm.networkMonitor._fetchers.size : null,
        cdp: [],
      };
      for (const [id, e] of pm._cdpTabs) {
        let pid = null, crashed = false, muted = null, audible = false;
        try { pid = e.wc.getOSProcessId(); } catch {}
        try { crashed = !!e.wc.isCrashed(); muted = e.wc.isAudioMuted(); audible = e.wc.isCurrentlyAudible(); } catch {}
        const ns = e.network;
        out.cdp.push({
          id, pid, crashed, muted, audible, domains: [...(e.domains || [])],
          network: ns ? { requests: ns.requests, bytes: ns.bytes, resetting: ns.resetting, hasParams: !!ns.params } : null,
        });
      }
      out.window = { visible: !!(pm.window && pm.window.isVisible && pm.window.isVisible()), focused: !!(pm.window && pm.window.isFocused && pm.window.isFocused()) };
      return out;
    `);
  } catch (e) { mError = String(e.message || e); }
  const appMetrics = m ? summarizeMetrics(m.appMetrics) : [];
  const byPid = new Map(appMetrics.map((p) => [p.pid, p]));
  const cdp = m ? m.cdp.map((x) => ({ ...x, rendererMB: x.pid ? (byPid.get(x.pid) || {}).workingSetMB : null })).map((x) => {
    const p = byPid.get(x.pid);
    return { ...x, cpu: p ? p.cpu : null, peakRendererMB: p ? p.peakWorkingSetMB : null };
  }) : [];
  const tabProcs = appMetrics.filter((p) => p.type === 'Tab');
  const tabSumMB = tabProcs.reduce((a, p) => a + (p.workingSetMB || 0), 0);
  const totalMB = appMetrics.reduce((a, p) => a + (p.workingSetMB || 0), 0);
  const networkProc = appMetrics.find((p) => p.name === 'Network Service' || p.serviceName === 'network.mojom.NetworkService');
  const gpuProc = appMetrics.find((p) => p.type === 'GPU');
  const mainProc = appMetrics.find((p) => p.type === 'Browser');
  const epochs = m ? Object.fromEntries(m.netEpochs) : {};
  const epochVals = Object.values(epochs).map(Number);
  const top = [...cdp].filter((x) => x.rendererMB != null).sort((a, b) => b.rendererMB - a.rendererMB).slice(0, 3)
    .map((x) => `${x.id}:${x.rendererMB}MB`).join(',');
  const unmuted = cdp.filter((x) => x.muted === false).map((x) => x.id);
  const crashed = cdp.filter((x) => x.crashed).map((x) => x.id);
  const sample = {
    seq, at, label, tabsError, mError,
    tabs: tabs.map((t) => ({
      id: t.id, active: !!t.active, muted: !!t.muted, group: t.group, profile: t.profile,
      url: sanitizeUrl(t.url), pid: (m && m.cdp.find((x) => x.id === t.id) || {}).pid ?? null,
    })),
    appMetrics, cdp,
    state: m ? {
      tabs: m.tabs, cdpTabs: m.cdpTabs, requestMap: m.requestMap, snapshots: m.snapshots,
      netRecords: m.netRecords, netEpochs: epochs, canvasTabs: m.canvasTabs,
      netConfig: m.netConfig, netFetchers: m.netFetchers, window: m.window,
    } : null,
    totals: {
      totalMB, tabSumMB, maxRendererMB: cdp.reduce((a, x) => Math.max(a, x.rendererMB || 0), 0),
      mainMB: mainProc && mainProc.workingSetMB, gpuMB: gpuProc && gpuProc.workingSetMB,
      networkMB: networkProc && networkProc.workingSetMB, epochMin: epochVals.length ? Math.min(...epochVals) : null,
      epochMax: epochVals.length ? Math.max(...epochVals) : null, unmuted, crashed,
      osFreeGB: Number((os.freemem() / 2 ** 30).toFixed(2)),
    },
  };
  if (!baselineSample && label === 'baseline') baselineSample = sample;
  if (!peakSample || totalMB > peakSample.totals.totalMB) peakSample = sample;
  lastCollected = sample;
  for (const id of sample.totals.crashed) allCrashed.add(id);
  fs.appendFileSync(SAMPLES, JSON.stringify(sample) + '\n');
  if (mError || tabsError) log(`S${String(seq).padStart(2, '0')} ${label} ERROR`, { tabsError, mError });
  else {
    log(`S${String(seq).padStart(2, '0')} ${label} tabs=${tabs.length} total=${Math.round(totalMB)}MB tabSum=${tabSumMB}MB main=${sample.totals.mainMB} gpu=${sample.totals.gpuMB} net=${sample.totals.networkMB} maxRend=${sample.totals.maxRendererMB}MB epochs=${sample.totals.epochMin}..${sample.totals.epochMax} unmuted=[${unmuted.join(',')}] free=${sample.totals.osFreeGB}GB top={${top}}`);
  }
  return sample;
}
async function checkNetwork(tabId, label) {
  const r = await rawCall('ui.network_list', { tab: Number(tabId), limit: 2 }, 20000);
  if (r.error || r.transportError) { log('NETWORK-LIST-FAIL', label, { error: r.error || r.transportError }); return null; }
  const res = r.result;
  const out = {
    label, tab: Number(tabId), requestCount: res.requests ? res.requests.length : 0,
    firstUrl: res.requests && res.requests[0] ? sanitizeUrl(res.requests[0].url) : null,
    firstState: res.requests && res.requests[0] ? res.requests[0].state : null,
    pagination: res.pagination, retention: res.retention,
    capture: res.capture && {
      enabled: res.capture.enabled, capture_bodies: res.capture.capture_bodies,
      body_bytes: res.capture.body_bytes, max_body_bytes: res.capture.max_body_bytes,
      active_tab: res.capture.active_tab, limits: res.capture.limits,
    },
  };
  log('NETWORK-LIST', JSON.stringify(out));
  return out;
}
async function checkRegistry(ids, label) {
  const r = await pmEval(inspector, `
    const closed = new Set(${JSON.stringify(ids)});
    const leaks = [];
    for (const id of closed) {
      for (const [name, map] of [
        ['_cdpTabs', pm._cdpTabs], ['_networkRequestMap', pm._networkRequestMap],
        ['_snapshots', pm._snapshots], ['_captureGates', pm._captureGates],
      ]) if (map && typeof map.has === 'function' && map.has(id)) leaks.push(name + ':' + id);
      for (const [name, map] of [
        ['networkMonitor._tabConfig', pm.networkMonitor._tabConfig],
        ['networkMonitor._captureEpochs', pm.networkMonitor._captureEpochs],
        ['networkMonitor._fetchers', pm.networkMonitor._fetchers],
        ['canvasMonitor.tabs', pm.canvasMonitor && pm.canvasMonitor.tabs],
      ]) if (map && typeof map.has === 'function' && map.has(id)) leaks.push(name + ':' + id);
    }
    for (const rec of pm.networkMonitor._records.values()) {
      if (rec && closed.has(rec.tab_id)) { leaks.push('networkMonitor._records:' + rec.tab_id); break; }
    }
    return { totalTabs: pm.tabs.size, leaks };
  `);
  log('REGISTRY-CHECK', label, JSON.stringify({ ids, ...r }));
  return r;
}
async function perfProbe(label, tabIds) {
  const js = `(() => {
    const m = performance.memory;
    const scripts = [...document.scripts];
    const aplusScripts = scripts.filter((s) => /aplus\\.qianwenai\\.com/.test(s.src || '')).length;
    return { heapMB: m ? +(m.usedJSHeapSize / 1048576).toFixed(1) : null,
      limitMB: m ? +(m.jsHeapSizeLimit / 1048576).toFixed(1) : null,
      domNodes: document.getElementsByTagName('*').length, ready: document.readyState,
      scriptNodes: scripts.length, aplusScripts,
      title: (document.title || '').slice(0, 80) };
  })()`;
  const rows = [];
  for (const id of tabIds) {
    const t0 = Date.now();
    const r = await rawCall('ui.evaluate', { tab: id, js }, 5000);
    const ms = Date.now() - t0;
    if (r.error || r.transportError) rows.push({ id, ms, error: r.error || r.transportError });
    else rows.push({ id, ms, ...(r.result && r.result.value || {}) });
  }
  log('PERF', label, JSON.stringify(rows));
  perfRuns.push({ label, at: new Date().toISOString(), rows });
  return rows;
}
async function openPage(key, url) {
  let res;
  try { res = await api('ui.new_tab', { url, profile: 'public', show: false }, 30000); }
  catch (e) { log('OPEN-FAIL', key, String(e.message || e)); return null; }
  const id = res.tab;
  const p = await waitReady(id);
  const page = { key, tab: id, url: p && p.url, title: p && p.title, ready: p && p.ready, bodyLen: p && p.bodyLen, passwordInputs: p && p.passwordInputs, frames: p && p.frames, error: p && p.error };
  pages.push(page);
  log('OPENED', JSON.stringify(page));
  return page;
}
async function closeTab(id) {
  try { await api('ui.close_tab', { tab: id }, 15000); }
  catch (e) { log('CLOSE-FAIL', id, String(e.message || e)); return false; }
  return true;
}
function assert(name, cond, detail) {
  checks[name] = { pass: !!cond, ...(detail !== undefined ? { detail } : {}) };
  log((cond ? 'PASS ' : 'FAIL ') + name, detail !== undefined ? JSON.stringify(detail) : '');
}

(async () => {
  await b.ready(10000);
  const info = await api('ui.server_info', {}, 10000);
  if (!info || info.pid !== runtime.mainPid) throw new Error('wrong instance pid=' + (info && info.pid));
  log('instance-ok', { pid: info.pid, version: info.version, userBFace: USER_BFACE_PID, userAlive: alive(USER_BFACE_PID) });
  assert('isolated test instance identity', info.pid === runtime.mainPid && info.pid !== USER_BFACE_PID);
  assert('user BFace alive at start', alive(USER_BFACE_PID));
  inspector = await attachInspector();
  let tabsNow = (await api('ui.list_tabs', {}, 15000)).tabs;
  assert('token-plan page is loaded under cloned public login', tabsNow.some((t) => t.id === 2 && /token-plan/.test(t.url || '') && !/login/.test(t.url || '')), tabsNow.filter((t) => t.id === 2).map((t) => ({ id: t.id, url: sanitizeUrl(t.url) })));
  assert('token-plan is not a login page', !tabsNow.some((t) => t.id === 2 && /login/i.test(t.url || '')));
  const initialLoginTabs = tabsNow.filter((t) => t.id === 8 || t.id === 9).map((t) => ({ id: t.id, url: sanitizeUrl(t.url), profile: t.profile }));
  log('aliyun-tx8-clone-login-redirected', initialLoginTabs);
  await api('ui.set_active_tab', { tab: activeTab });
  await sleep(800);
  await collect('baseline');
  assert('baseline active-only audio gate', baselineSample.totals.unmuted.length === 1 && baselineSample.totals.unmuted[0] === activeTab && baselineSample.cdp.filter((x) => x.id !== activeTab).every((x) => x.muted === true), { unmuted: baselineSample.totals.unmuted });
  for (const id of [8, 9]) if (tabsNow.some((t) => t.id === id)) await closeTab(id);
  await sleep(1500);
  closedIds = [8, 9].filter((id) => tabsNow.some((t) => t.id === id));
  await collect('after-close-login-tabs');
  await checkRegistry(closedIds, 'login-tabs-closed');

  const EXTRA = [
    { key: 'oss', url: 'https://oss.console.aliyun.com/' },
    { key: 'rds', url: 'https://rdsnext.console.aliyun.com/' },
    { key: 'vpc', url: 'https://vpc.console.aliyun.com/overview' },
    { key: 'ram', url: 'https://ram.console.aliyun.com/users' },
    { key: 'fc', url: 'https://fcnext.console.aliyun.com/' },
    { key: 'slb', url: 'https://slb.console.aliyun.com/' },
    { key: 'cms', url: 'https://cms.console.aliyun.com/prom/instances' },
    { key: 'billing', url: 'https://usercenter2.aliyun.com/home' },
  ];
  let lastSample = null;
  for (const p of EXTRA) {
    if (lastSample && lastSample.totals.totalMB > MAX_TEST_WS_MB) {
      log('SKIP-ADDITIONAL-PAGES', `test working set ${lastSample.totals.totalMB}MB > guard ${MAX_TEST_WS_MB}MB`);
      break;
    }
    const page = await openPage(p.key, p.url);
    if (!page) continue;
    lastSample = await collect('opened-' + p.key);
  }
  const stressTabIds = (await api('ui.list_tabs', {}, 15000)).tabs.filter((t) => t.id !== 1).map((t) => t.id);
  await perfProbe('pages-loaded', stressTabIds);
  const netBeforeReload = await checkNetwork(2, 'pages-loaded');
  assert('network capture list works after live rotations', !!netBeforeReload && netBeforeReload.requestCount > 0 && netBeforeReload.retention.records <= netBeforeReload.retention.max_records, netBeforeReload && { records: netBeforeReload.retention.records, dropped: netBeforeReload.retention.dropped_records });
  assert('network body bytes stay bounded by configured budget', !!netBeforeReload && netBeforeReload.retention.body_bytes <= netBeforeReload.retention.max_body_bytes, netBeforeReload && { body_bytes: netBeforeReload.retention.body_bytes, max_body_bytes: netBeforeReload.retention.max_body_bytes });
  await sleep(5000);
  await collect('settle-5s');

  for (let k = 1; k <= 4; k++) {
    const t0 = Date.now();
    try { await api('ui.navigate', { tab: 2, url: TOKEN_URL }, 40000); log('TOKEN-NAVIGATE-RETURNED', { k, ms: Date.now() - t0 }); }
    catch (e) { log('TOKEN-NAVIGATE-ERROR', { k, ms: Date.now() - t0, error: String(e.message || e) }); }
    await sleep(3000 * TEST_WAIT_SCALE);
    const p = await waitReady(2, 12, 900);
    log('TOKEN-RELOAD-READY', k, JSON.stringify({ url: p && p.url, title: p && p.title, ready: p && p.ready, bodyLen: p && p.bodyLen, ms: p && p.ms, error: p && p.error }));
    await collect('token-reload-' + k);
  }
  for (let i = 1; i <= 6; i++) { await sleep(5000 * TEST_WAIT_SCALE); await collect('after-reload-soak-' + i); }
  await perfProbe('after-token-reloads', [2, 3, 5, 6, 7].filter((id) => stressTabIds.includes(id)));
  await checkNetwork(2, 'after-token-reloads');

  const dupIds = [];
  for (let k = 1; k <= 2; k++) {
    let s;
    try { s = await collect('before-dup-' + k); } catch {}
    if (s && s.totals.totalMB > MAX_TEST_WS_MB) { log('SKIP-DUPLICATES', `test working set ${s.totals.totalMB}MB > guard ${MAX_TEST_WS_MB}MB`); break; }
    const page = await openPage('token-duplicate-' + k, TOKEN_URL);
    if (page) dupIds.push(page.tab);
    await collect('opened-token-duplicate-' + k);
  }
  for (let i = 1; i <= 3; i++) { await sleep(10000 * TEST_WAIT_SCALE); await collect('dup-soak-' + i); }
  await perfProbe('with-duplicates', dupIds.length ? [2, ...dupIds] : [2]);
  if (dupIds.length) {
    for (const id of dupIds) await closeTab(id);
    await sleep(2000);
    await collect('closed-duplicates');
    const reg = await checkRegistry(dupIds, 'duplicate-token-tabs-closed');
    assert('closed duplicate token tabs leave no per-tab registry/record', reg.leaks.length === 0, { ids: dupIds, leaks: reg.leaks });
  }
  for (let i = 1; i <= 6; i++) { await sleep(10000 * TEST_WAIT_SCALE); await collect('final-soak-' + i); }
  await perfProbe('final', stressTabIds);
  const netAfter = await checkNetwork(2, 'final');
  assert('network capture still answers after soak and rotations', !!netAfter && netAfter.requestCount > 0, netAfter && { records: netAfter.retention.records, dropped: netAfter.retention.dropped_records, body_bytes: netAfter.retention.body_bytes });
  await collect('final');
  assert('user BFace alive at end', alive(USER_BFACE_PID));
  const finalState = (await api('ui.list_tabs', {}, 15000)).tabs;
  const activeNow = finalState.find((t) => t.active);
  // ui.list_tabs omits `muted` when it is false (the active tab); use the
  // authoritative webContents booleans collected above and only assert the
  // non-active side from the tab list.
  assert('only the active tab is unmuted at end',
    !!activeNow && lastCollected.totals.unmuted.length === 1 && lastCollected.totals.unmuted[0] === activeNow.id
      && finalState.filter((t) => !t.active).every((t) => t.muted === true),
    { active: activeNow && activeNow.id, unmuted: lastCollected.totals.unmuted });
  assert('no tab renderer crashed during stress', allCrashed.size === 0 && finalState.some((t) => t.id === 2), { crashedSeen: [...allCrashed] });
  const allTabIds = finalState.map((t) => t.id);
  assert('expected stress page coverage', allTabIds.length >= 8, { count: allTabIds.length, pages: pages.map((p) => p.key) });
  const ok = Object.values(checks).every((c) => c.pass);
  const result = {
    at: new Date().toISOString(), ok,
    userBFace: { pid: USER_BFACE_PID, aliveAtEnd: alive(USER_BFACE_PID) },
    runtime, script: 'aliyun_stress.cjs', testWaitScale: TEST_WAIT_SCALE,
    tokenUrl: TOKEN_URL, pages, initialLoginTabs, closedIds, dupIds,
    baseline: baselineSample && { at: baselineSample.at, totals: baselineSample.totals, state: baselineSample.state },
    peak: peakSample && { at: peakSample.at, label: peakSample.label, totals: peakSample.totals, state: peakSample.state },
    final: lastCollected && { at: lastCollected.at, totals: lastCollected.totals, state: lastCollected.state },
    finalState: finalState.map((t) => ({ id: t.id, active: !!t.active, muted: !!t.muted, profile: t.profile, url: sanitizeUrl(t.url) })),
    checks, perfRuns, netBeforeReload, netAfter,
  };
  fs.writeFileSync(RESULT, JSON.stringify(result, null, 2) + '\n');
  log(ok ? 'ALIYUN_STRESS_OK' : 'ALIYUN_STRESS_FAILED');
  inspector.close();
  b.close();
  process.exitCode = ok ? 0 : 1;
})().catch(async (e) => {
  log('FATAL', e && e.stack || String(e));
  try { if (inspector) await collect('fatal-state'); } catch {}
  try { if (inspector) { inspector.close(); inspector = null; } } catch {}
  try { b.close(); } catch {}
  process.exitCode = 1;
});
