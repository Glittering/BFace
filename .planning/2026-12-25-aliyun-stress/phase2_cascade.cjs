#!/usr/bin/env node
'use strict';
// Phase 2 on the isolated fixed BFace (9371): cover the remaining console pages
// one at a time after releasing earlier pages, exercise duplicate token-plan
// tabs and audio while they exist, verify the new live Network disable/enable
// path, then close every stress tab and check the per-tab registries are empty.
// It NEVER touches the user's BFace (18005 / 9223 / ~/.ai-browser).
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const ROOT = path.resolve(__dirname, '..', '..');
const { Browser } = require(path.join(ROOT, 'tools/browser.cjs'));
const { runtime, sleep, attachInspector, pmEval, sanitizeUrl, summarizeMetrics } = require('./stress_helpers.cjs');
const LOG = path.join(__dirname, 'phase2_run.log');
const SAMPLES = path.join(__dirname, 'phase2_samples.jsonl');
const RESULT = path.join(__dirname, 'phase2_result.json');
const USER_BFACE_PID = 18005;
const TOKEN_URL = 'https://platform.qianwenai.com/home/analytics/token-plan/individual';
const GUARD_MB = Number(process.env.PHASE2_GUARD_MB || 6800);
const b = new Browser(runtime.port);
let inspector = null;
let seq = 0;
let peak = null;
const checks = {};
const pages = [];
const closedIds = [];
const samples = [];
let baseline = null;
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
async function raw(m, p = {}, t = 8000) {
  try { return await b.call(m, p, t); } catch (e) { return { transportError: String(e && e.message || e) }; }
}
function assert(name, cond, detail) {
  checks[name] = { pass: !!cond, ...(detail !== undefined ? { detail } : {}) };
  log(cond ? 'PASS ' : 'FAIL ', name, detail !== undefined ? JSON.stringify(detail) : '');
}
async function tabs() { return (await api('ui.list_tabs', {}, 15000)).tabs; }
const PROBE_JS = `(() => {
  const u = new URL(location.href);
  const text = (document.body && document.body.innerText) || '';
  return { url: u.origin + u.pathname, ready: document.readyState, title: document.title,
    bodyLen: text.length, passwordInputs: document.querySelectorAll('input[type=password]').length,
    hasLoginText: /登录|sign in|log in/i.test(text.slice(0, 3000)) };
})()`;
async function probe(tabId) {
  const r = await raw('ui.evaluate', { tab: Number(tabId), js: PROBE_JS }, 6000);
  if (r.error || r.transportError) return { error: String((r.error && (r.error.message || JSON.stringify(r.error))) || r.transportError).slice(0, 200) };
  const v = r.result && r.result.value;
  return v || { error: 'empty evaluate result' };
}
async function waitReady(tabId, tries = 20) {
  let p = null;
  for (let i = 0; i < tries; i++) {
    await sleep(1000);
    p = await probe(tabId);
    if (p && !p.error && p.ready === 'complete' && p.bodyLen > 40) {
      await sleep(1200);
      const p2 = await probe(tabId);
      return p2 && !p2.error ? p2 : p;
    }
  }
  return p;
}
async function pmState() {
  return pmEval(inspector, `
    const app = req('electron').app;
    const cdp = [];
    for (const [id, e] of pm._cdpTabs) {
      let pid = null, muted = null, crashed = false;
      try { pid = e.wc.getOSProcessId(); muted = e.wc.isAudioMuted(); crashed = !!e.wc.isCrashed(); } catch {}
      cdp.push({ id, pid, muted, crashed, domains: [...(e.domains || [])],
        network: e.network ? { requests: e.network.requests, bytes: e.network.bytes, resetting: !!e.network.resetting } : null });
    }
    return {
      appMetrics: app.getAppMetrics(),
      tabs: pm.tabs.size, cdpTabs: pm._cdpTabs.size,
      requestMap: pm._networkRequestMap.size, snapshots: pm._snapshots.size,
      netRecords: pm.networkMonitor._records.size,
      epochs: [...pm.networkMonitor._captureEpochs],
      fetchers: pm.networkMonitor._fetchers ? pm.networkMonitor._fetchers.size : null,
      canvasTabs: pm.canvasMonitor && pm.canvasMonitor.tabs ? pm.canvasMonitor.tabs.size : null,
      cdp,
    };
  `);
}
async function snapshot(label) {
  seq += 1;
  const at = new Date().toISOString();
  let t = [], tabsError = null, st = null, stateError = null;
  try { t = await tabs(); } catch (e) { tabsError = String(e.message || e); }
  try { st = await pmState(); } catch (e) { stateError = String(e.message || e); }
  const metrics = st ? summarizeMetrics(st.appMetrics) : [];
  const byPid = new Map(metrics.map((p) => [p.pid, p]));
  const cdp = st ? st.cdp.map((x) => {
    const p = byPid.get(x.pid);
    return { ...x, rendererMB: p ? p.workingSetMB : null, cpu: p ? p.cpu : null };
  }) : [];
  const totalMB = metrics.reduce((a, p) => a + (p.workingSetMB || 0), 0);
  const tabSumMB = metrics.filter((p) => p.type === 'Tab').reduce((a, p) => a + (p.workingSetMB || 0), 0);
  const unmuted = cdp.filter((x) => x.muted === false).map((x) => x.id);
  const sample = { seq, at, label, tabsError, stateError,
    tabs: t.map((x) => ({ id: x.id, active: !!x.active, muted: !!x.muted, profile: x.profile, url: sanitizeUrl(x.url) })),
    state: st ? { tabs: st.tabs, cdpTabs: st.cdpTabs, requestMap: st.requestMap, snapshots: st.snapshots,
      netRecords: st.netRecords, epochs: Object.fromEntries(st.epochs), fetchers: st.fetchers,
      canvasTabs: st.canvasTabs } : null,
    cdp,
    totals: { totalMB, tabSumMB, maxRendererMB: cdp.reduce((a, x) => Math.max(a, x.rendererMB || 0), 0), unmuted,
      osFreeGB: Number((os.freemem() / 2 ** 30).toFixed(2)) } };
  if (label === 'phase2-start') baseline = sample;
  if (!peak || totalMB > peak.totals.totalMB) peak = sample;
  samples.push(sample);
  fs.appendFileSync(SAMPLES, JSON.stringify(sample) + '\n');
  const top = [...cdp].filter((x) => x.rendererMB != null).sort((a, b) => b.rendererMB - a.rendererMB).slice(0, 3).map((x) => `${x.id}:${x.rendererMB}MB`).join(',');
  log(`P${String(seq).padStart(2, '0')} ${label} tabs=${t.length} total=${Math.round(totalMB)}MB tabSum=${tabSumMB} maxRend=${sample.totals.maxRendererMB}MB unmuted=[${unmuted.join(',')}] top={${top}}` + (tabsError || stateError ? ' ERR ' + JSON.stringify({ tabsError, stateError }) : ''));
  return sample;
}
async function perf(tabId) {
  const js = `(() => { const m = performance.memory; const scripts = [...document.scripts];
    return { heapMB: m ? +(m.usedJSHeapSize / 1048576).toFixed(1) : null,
      domNodes: document.getElementsByTagName('*').length, ready: document.readyState,
      scriptNodes: scripts.length,
      aplusScripts: scripts.filter((s) => /aplus\\.qianwenai\\.com/.test(s.src || '')).length,
      title: (document.title || '').slice(0, 70) }; })()`;
  const r = await raw('ui.evaluate', { tab: tabId, js }, 6000);
  if (r.error || r.transportError) return { id: tabId, error: r.error || r.transportError };
  return { id: tabId, ...(r.result && r.result.value || {}) };
}
async function closeTab(id) {
  try { await api('ui.close_tab', { tab: id }, 15000); }
  catch (e) { log('CLOSE-FAIL', id, String(e.message || e)); return false; }
  return true;
}
async function openPage(key, url, profile = 'public') {
  const res = await api('ui.new_tab', { url, profile, show: false }, 30000);
  const id = res.tab;
  const p = await waitReady(id);
  const page = { key, tab: id, url: p && p.url, title: p && p.title, ready: p && p.ready,
    bodyLen: p && p.bodyLen, passwordInputs: p && p.passwordInputs, hasLoginText: p && p.hasLoginText, error: p && p.error };
  pages.push(page);
  log('OPENED', JSON.stringify(page));
  return page;
}
async function leaksFor(ids) {
  const r = await pmEval(inspector, `
    const ids = ${JSON.stringify(ids)};
    const { PER_TAB } = req(${JSON.stringify(path.join(ROOT, 'src/shared/tab_state.cjs'))});
    const leaks = [];
    for (const id of ids) {
      for (const row of PER_TAB) {
        const c = pm[row.field];
        if (!c || typeof c.has !== 'function') continue;
        if (row.byValue) { if (typeof c.entries === 'function' && [...c.values()].includes(id)) leaks.push(row.field + ':' + id); }
        else if (c.has(id)) leaks.push(row.field + ':' + id);
      }
      for (const [name, map] of [
        ['_cdpTabs', pm._cdpTabs], ['_networkRequestMap', pm._networkRequestMap], ['_snapshots', pm._snapshots],
        ['networkMonitor._tabConfig', pm.networkMonitor._tabConfig],
        ['networkMonitor._captureEpochs', pm.networkMonitor._captureEpochs],
        ['networkMonitor._fetchers', pm.networkMonitor._fetchers],
        ['canvasMonitor.tabs', pm.canvasMonitor && pm.canvasMonitor.tabs],
      ]) if (map && typeof map.has === 'function' && map.has(id)) leaks.push(name + ':' + id);
      for (const rec of pm.networkMonitor._records.values()) if (rec && rec.tab_id === id) { leaks.push('networkMonitor._records:' + id); break; }
    }
    return { leaks: [...new Set(leaks)], totalTabs: pm.tabs.size,
      cdpTabs: pm._cdpTabs.size, requestMap: pm._networkRequestMap.size,
      netRecords: pm.networkMonitor._records.size, epochs: pm.networkMonitor._captureEpochs.size,
      fetchers: pm.networkMonitor._fetchers ? pm.networkMonitor._fetchers.size : null };
  `);
  log('LEAK-CHECK', JSON.stringify(ids), JSON.stringify(r));
  return r;
}
async function closeAndCheck(id) {
  if (!(await closeTab(id))) return false;
  closedIds.push(id);
  await sleep(900);
  const r = await leaksFor([id]);
  assert('tab ' + id + ' leaves no per-tab state', r.leaks.length === 0, r);
  return true;
}

(async () => {
  await b.ready(10000);
  const info = await api('ui.server_info', {}, 10000);
  if (!info || info.pid !== runtime.mainPid || info.ws_port === 9223 || info.pid === USER_BFACE_PID) {
    throw new Error('wrong instance: ' + JSON.stringify(info));
  }
  log('instance-ok', { pid: info.pid, ws_port: info.ws_port, userBFaceAlive: alive(USER_BFACE_PID) });
  assert('isolated test instance identity', info.pid === runtime.mainPid && info.ws_port === 9371 && info.pid !== USER_BFACE_PID);
  assert('user BFace alive at phase2 start', alive(USER_BFACE_PID));
  inspector = await attachInspector();
  await api('ui.set_active_tab', { tab: 2 }, 10000);
  await sleep(600);
  await snapshot('phase2-start');

  // 1. Close the four extra pages from the first run's concurrent burst.
  let t = await tabs();
  const firstExtras = t.filter((x) => [10, 11, 12, 13].includes(x.id)).map((x) => x.id);
  for (const id of firstExtras) {
    await closeAndCheck(id);
    await snapshot('closed-first-extra-' + id);
  }
  const afterRelease = await snapshot('after-first-extra-release');
  assert('closing first extra pages releases resident renderer memory', afterRelease.totals.totalMB < baseline.totals.totalMB - 1000,
    { before: baseline.totals.totalMB, after: afterRelease.totals.totalMB });

  // 2. Remaining console pages, one at a time, so each closes before the next.
  const REMAINING = [
    { key: 'fc', url: 'https://fcnext.console.aliyun.com/' },
    { key: 'slb', url: 'https://slb.console.aliyun.com/' },
    { key: 'cms', url: 'https://cms.console.aliyun.com/prom/instances' },
    { key: 'billing', url: 'https://usercenter2.aliyun.com/home' },
  ];
  for (const p of REMAINING) {
    const before = await snapshot('before-' + p.key);
    if (before.totals.totalMB > GUARD_MB) {
      log('SKIP-REMAINING', p.key, `working set ${before.totals.totalMB}MB > guard ${GUARD_MB}MB`);
      break;
    }
    const page = await openPage(p.key, p.url);
    const s = await snapshot('opened-' + p.key);
    log('PERF-OPEN', JSON.stringify(await perf(page.tab)));
    if (s.totals.unmuted.length !== 1 || s.totals.unmuted[0] !== (await tabs()).find((x) => x.active).id) {
      log('AUDIO-STATE-NOTE', 'unexpected unmuted set while opening ' + p.key, s.totals.unmuted);
    }
    await closeAndCheck(page.tab);
    await snapshot('closed-' + p.key);
  }

  // 3. Close remaining initial public pages (not token tab 2 / blank tab 1) to free
  //    enough room for two duplicate token-plan pages under the same guard.
  t = await tabs();
  for (const id of t.filter((x) => [4, 5, 6, 7].includes(x.id)).map((x) => x.id)) {
    await closeAndCheck(id);
  }
  await snapshot('after-base-page-release');
  await api('ui.set_active_tab', { tab: 2 }, 10000);
  await sleep(400);

  const dups = [];
  for (let k = 1; k <= 2; k++) {
    const before = await snapshot('before-dup-' + k);
    if (before.totals.totalMB > GUARD_MB) {
      log('SKIP-DUPLICATES', `working set ${before.totals.totalMB}MB > guard ${GUARD_MB}MB`);
      break;
    }
    const page = await openPage('token-duplicate-' + k, TOKEN_URL);
    dups.push(page.tab);
    await snapshot('opened-dup-' + k);
  }
  if (dups.length) {
    await api('ui.set_active_tab', { tab: 2 }, 10000);
    await sleep(500);
    for (let i = 1; i <= 3; i++) {
      await sleep(6000);
      const s = await snapshot('dups-soak-' + i);
      assert('duplicate soak ' + i + ' audio: only active tab 2 is unmuted',
        s.totals.unmuted.length === 1 && s.totals.unmuted[0] === 2, { unmuted: s.totals.unmuted });
    }
    log('PERF-DUPS', JSON.stringify(await Promise.all(dups.map(perf))));
    for (const id of dups) await closeAndCheck(id);
    await snapshot('closed-duplicates');
  } else {
    log('NO-DUPLICATES-OPENED');
  }

  // 4. Live Network domain disable/enable through the public WS API.
  await api('ui.set_active_tab', { tab: 2 }, 10000);
  await sleep(400);
  const beforeOff = await pmState();
  const beforeOffEntry = beforeOff.cdp.find((x) => x.id === 2);
  const beforeOffRecords = beforeOff.netRecords;
  let off = await api('ui.network_configure', { tab: 2, enabled: false }, 30000);
  log('NETWORK-DISABLE', JSON.stringify({ effective: off.effective, enabled: off.enabled, body_bytes: off.body_bytes }));
  assert('live network disable reports effective disabled', off.effective === 'disabled' && off.enabled === false, { effective: off.effective });
  const offState = await pmState();
  const offEntry = offState.cdp.find((x) => x.id === 2);
  assert('live network disable: CDP Network domain and entry are gone',
    !!offEntry && !offEntry.domains.includes('Network') && offEntry.network === null,
    { domains: offEntry && offEntry.domains, network: offEntry && offEntry.network });
  const offList = await api('ui.network_list', { tab: 2, limit: 2 }, 10000);
  // While disabled the page keeps firing aplus requests; none may enter the ledger.
  await sleep(2500);
  const disabledSample = await snapshot('network-disabled-wait');
  const offList2 = await api('ui.network_list', { tab: 2, limit: 2 }, 10000);
  const offEntry2 = disabledSample.cdp.find((x) => x.id === 2);
  assert('live network disable: late CDP events do not repopulate ledger',
    (!offList2.requests || offList2.requests.length === 0) && offEntry2.network === null,
    { listRequests: offList2.requests && offList2.requests.length, offNetwork: offEntry2.network, offDomains: offEntry2.domains });
  let on = await api('ui.network_configure', { tab: 2, enabled: true }, 30000);
  log('NETWORK-ENABLE', JSON.stringify({ effective: on.effective, enabled: on.enabled }));
  await sleep(2500);
  const enabledSample = await snapshot('network-reenabled-wait');
  const onEntry = enabledSample.cdp.find((x) => x.id === 2);
  const onList = await api('ui.network_list', { tab: 2, limit: 2 }, 10000);
  assert('live network enable: domain is restored and requests are captured',
    !!onEntry && onEntry.domains.includes('Network') && !!onEntry.network && onEntry.network.requests > 0
      && !!onList.requests && onList.requests.length > 0,
    { domains: onEntry && onEntry.domains, entryNetwork: onEntry && onEntry.network, listRequests: onList.requests && onList.requests.length });
  assert('live network re-enable keeps only active tab unmuted',
    enabledSample.totals.unmuted.length === 1 && enabledSample.totals.unmuted[0] === 2, { unmuted: enabledSample.totals.unmuted });

  // 5. Close every remaining page except the blank tab 1; all state must return to zero.
  const remain = (await tabs()).map((x) => x.id).filter((id) => id !== 1);
  for (const id of remain) await closeAndCheck(id);
  await sleep(1500);
  const end = await snapshot('all-stress-tabs-closed');
  const endReg = await leaksFor(remain);
  // Blank tab 1 deliberately stays open so the instance does not quit before we
  // finish asserting. Its CDP entry and body fetcher are expected; anything
  // belonging to a closed tab is not.
  assert('all stress tabs closed: no per-tab state remains',
    endReg.leaks.length === 0 && endReg.cdpTabs === end.state.tabs && endReg.fetchers === end.state.tabs
      && endReg.netRecords === 0 && endReg.epochs === 0 && endReg.requestMap === 0,
    endReg);
  assert('all stress tabs closed: only blank tab 1 remains', end.state.tabs === 1, { tabs: end.state.tabs });
  assert('user BFace alive at phase2 end', alive(USER_BFACE_PID));
  const finalTabs = await tabs();
  assert('end state has no active unmuted non-blank page', finalTabs.filter((x) => !x.active).every((x) => x.muted === true),
    finalTabs.map((x) => ({ id: x.id, active: !!x.active, muted: !!x.muted, url: sanitizeUrl(x.url) })));

  const ok = Object.values(checks).every((c) => c.pass) && pages.length >= 4 && dups.length === 2;
  const result = {
    at: new Date().toISOString(), ok, runtime, guardMB: GUARD_MB,
    baseline: baseline && { at: baseline.at, totals: baseline.totals },
    peak: peak && { at: peak.at, label: peak.label, totals: peak.totals },
    end: { at: end.at, totals: end.totals, state: end.state },
    pages, dupIds: dups, closedIds: [...new Set(closedIds)], checks,
    network: { beforeOffEntry, beforeOffRecords, off: { effective: off.effective }, offEntry: offEntry && { domains: offEntry.domains, network: offEntry.network },
      offListRequests: offList.requests && offList.requests.length, offListRequestsAfterWait: offList2.requests && offList2.requests.length,
      on: { effective: on.effective }, onEntry: onEntry && { domains: onEntry.domains, network: onEntry.network },
      onListRequests: onList.requests && onList.requests.length },
  };
  fs.writeFileSync(RESULT, JSON.stringify(result, null, 2) + '\n');
  log(ok ? 'ALIYUN_PHASE2_OK' : 'ALIYUN_PHASE2_FAILED');
  inspector.close();
  b.close();
  process.exitCode = ok ? 0 : 1;
})().catch(async (e) => {
  log('FATAL', e && e.stack || String(e));
  try { if (inspector) await snapshot('fatal-state'); } catch {}
  try { if (inspector) inspector.close(); } catch {}
  try { b.close(); } catch {}
  process.exitCode = 1;
});
