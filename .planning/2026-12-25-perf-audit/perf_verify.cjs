#!/usr/bin/env node
'use strict';
// Same 10 heavy pages as perf_probe. CPU and real physical footprint come from
// proc_pid_rusage(3). app.getAppMetrics().cpu is not used: besides disagreeing
// with the OS CPU-time counter, calling app.getAppMetrics() every sample
// perturbs renderer CPU on this machine (measured 30-80% bursts in one tab).
// We therefore read the memory list once before sampling, label newly created
// tab renderers from the page manager's tab list, and read the full list again
// after sampling stops. (Doing only an initial read misses every tab created by
// this script: an earlier run measured only Browser/GPU/NetworkService.)
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const ROOT = path.resolve(__dirname, '..', '..');
const { Browser } = require(path.join(ROOT, 'tools/browser.cjs'));
const { runtime, sleep, attachInspector, pmEval } = require('./stress_helpers.cjs');

const SAMPLES = path.join(__dirname, 'perf_after_samples.jsonl');
const RESULT = path.join(__dirname, 'perf_after_result.json');
const RUSAGE = path.join(__dirname, 'rusage.py');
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
  return {
    ready: document.readyState, title: document.title,
    url: location.origin + location.pathname, bodyLen: text.length,
    nodes: document.getElementsByTagName('*').length,
    aplus: document.querySelectorAll('script[src*="aplus.qianwenai.com"]').length,
    heap: m.usedJSHeapSize || null,
  };
})()`;

function rawMetrics(ins) {
  return pmEval(ins, `
    const os = req('os');
    const tabs = [];
    for (const [id, v] of pm.tabs) {
      let pid = null;
      try { pid = v.webContents.getOSProcessId(); } catch (_) {}
      tabs.push({ id, pid, active: id === pm.activeTab });
    }
    return { at: Date.now(), tabs, load: os.loadavg(), ttl: pm._tabWorkTtlMs };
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

async function main() {
  fs.writeFileSync(SAMPLES, '');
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
    if (info.pid !== runtime.mainPid || info.pid === 18005) throw new Error('wrong instance ' + info.pid);
    // One-time memory list. Do not call this inside the sampling loop.
    const pidMeta = await appMetrics(ins);
    const known = new Map(pidMeta.map((p) => [p.pid, p]));
    const t0 = Date.now();
    let phase = 'baseline';
    let stop = false;
    let seq = 0;
    let prev = null;
    let prevElapsedMs = null;
    let lastRaw = null;
    let lastRec = null;
    const sampleOnce = async (tag = '') => {
      const raw = await rawMetrics(ins);
      // New pages get new renderer PIDs; discover them from pm.tabs, not from
      // app.getAppMetrics() (that call perturbs CPU).
      for (const t of raw.tabs) {
        if (!t.pid || known.has(t.pid)) continue;
        known.set(t.pid, { pid: t.pid, type: 'Tab', name: 'Tab', serviceName: undefined, workingSetBytes: 0, tabId: t.id });
      }
      const knownList = [...known.values()];
      const ru = rusage(knownList.map((p) => p.pid));
      const elapsedMs = Date.now() - t0;
      const tabByPid = new Map(raw.tabs.filter((t) => t.pid).map((t) => [t.pid, t.id]));
      const metrics = knownList.map((p) => {
        const cur = ru.procs[String(p.pid)] || {};
        const old = prev && prev.procs && prev.procs[String(p.pid)];
        const cpu = old && prevElapsedMs != null && elapsedMs > prevElapsedMs
          && cur.user != null && cur.system != null && old.user != null && old.system != null
          ? ((cur.user + cur.system - old.user - old.system) / ((elapsedMs - prevElapsedMs) * 1e6) * 100)
          : null;
        return {
          pid: p.pid, type: p.type, name: p.name, serviceName: p.serviceName,
          tabId: tabByPid.get(p.pid) || p.tabId,
          physMB: cur.phys == null ? null : Math.round(cur.phys / 1048576),
          userNs: cur.user == null ? null : cur.user,
          systemNs: cur.system == null ? null : cur.system,
          cpuPct: cpu == null ? null : Number(cpu.toFixed(1)),
        };
      });
      seq += 1;
      const rec = { seq, at: Date.now(), elapsedMs, phase, tag, load: raw.load, ttl: raw.ttl, tabs: raw.tabs, metrics };
      fs.appendFileSync(SAMPLES, JSON.stringify(rec) + '\n');
      lastRaw = raw;
      lastRec = rec;
      prev = ru;
      prevElapsedMs = elapsedMs;
      return rec;
    };
    const monitor = (async () => {
      while (!stop) {
        try { await sampleOnce(); } catch (e) {
          fs.appendFileSync(SAMPLES, JSON.stringify({ seq: ++seq, at: Date.now(), phase, error: String(e && e.stack || e) }) + '\n');
        }
        await sleep(700);
      }
    })();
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
    const pages = [];
    await sleep(2000);
    for (const [name, url] of PAGES) {
      phase = 'load:' + name;
      const started = Date.now();
      let opened;
      try { opened = await api('ui.new_tab', { url, profile: 'public', show: false }, 30000); }
      catch (e) { console.log('open failed', name, e.message); continue; }
      const tab = opened.tab;
      const page = await waitReady(tab);
      pages.push({ name, tab, url, elapsedMs: Date.now() - started, page });
      console.log('loaded', name, 'tab', tab, Date.now() - started, 'ms', page && { title: page.title, nodes: page.nodes, aplus: page.aplus, error: page.error });
    }
    phase = 'all-loaded';
    const ttl = (await rawMetrics(ins)).ttl;
    await sleep(ttl + 6000);
    const token = pages.find((p) => p.name === 'token-plan');
    const blank = (await api('ui.list_tabs', {}, 10000)).tabs.find((t) => !pages.some((p) => p.tab === t.id));
    phase = 'idle-background';
    await sleep(8000);
    if (token) {
      await api('ui.set_active_tab', { tab: token.tab }, 10000);
      phase = 'active-token';
      await sleep(3000);
      await sleep(8000);
    }
    if (blank) {
      await api('ui.set_active_tab', { tab: blank.id }, 10000);
      phase = 'idle-after-switch';
      await sleep(ttl + 5000);
      await sleep(8000);
    }
    phase = 'final';
    await sampleOnce('final');
    stop = true;
    await monitor;
    console.log('sampling stopped');
    // Deliberately outside the sampling loop: this call can perturb CPU.
    const finalMeta = await appMetrics(ins);
    // Summaries per phase are computed from the samples file; store page facts too.
    const finalTypes = {};
    for (const m of (lastRec && lastRec.metrics) || []) {
      if (m.physMB == null) continue;
      finalTypes[m.type] = (finalTypes[m.type] || 0) + m.physMB;
    }
    const result = {
      at: new Date().toISOString(), pid: info.pid, head: runtime.sourceHead, ttl, pages, samples: seq,
      startWorkingSetMB: pidMeta.reduce((a, p) => a + Math.round(p.workingSetBytes / 1024), 0),
      finalWorkingSetMB: finalMeta.reduce((a, p) => a + Math.round(p.workingSetBytes / 1024), 0),
      finalPhysMB: lastRec ? lastRec.metrics.reduce((a, m) => a + (m.physMB || 0), 0) : null,
      finalPhysByType: finalTypes,
    };
    fs.writeFileSync(RESULT, JSON.stringify(result, null, 2) + '\n');
    console.log(JSON.stringify({ pid: info.pid, ttl, pages: pages.map((p) => ({ name: p.name, tab: p.tab, title: p.page && p.page.title, nodes: p.page && p.page.nodes, aplus: p.page && p.page.aplus, heap: p.page && p.page.heap, elapsedMs: p.elapsedMs })) }, null, 2));
  } finally {
    ins.close();
    b.close();
  }
}
main().catch((e) => { console.error('FATAL', e && e.stack || e); process.exitCode = 1; });
