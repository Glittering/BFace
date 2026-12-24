#!/usr/bin/env node
'use strict';
// Isolated CPU/memory probe. Never touches user BFace (18005 / 9223).
// Samples Electron app metrics at 2 Hz while opening real heavy pages.
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..', '..');
const { Browser } = require(path.join(ROOT, 'tools/browser.cjs'));
const { runtime, sleep, attachInspector, pmEval } = require('./stress_helpers.cjs');

const samplesFile = path.join(__dirname, 'perf_samples.jsonl');
const eventsFile = path.join(__dirname, 'perf_events.jsonl');
const outFile = path.join(__dirname, 'perf_result.json');
const PAGES = [
  ['token-plan', 'https://platform.qianwenai.com/home/analytics/token-plan/individual'],
  ['qwen-home', 'https://platform.qianwenai.com/home'],
  ['aliyun-home', 'https://www.aliyun.com/'],
  ['console-home', 'https://home.console.aliyun.com/'],
  ['ecs', 'https://ecs.console.aliyun.com/home'],
  ['bailian', 'https://bailian.console.aliyun.com/'],
];
const EXTRA_PAGES = [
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
    scripts: document.scripts.length,
    aplus: document.querySelectorAll('script[src*="aplus.qianwenai.com"]').length,
    heap: m.usedJSHeapSize || null,
  };
})()`;

function append(file, obj) {
  fs.appendFileSync(file, JSON.stringify(obj) + '\n');
}

async function main() {
  fs.writeFileSync(samplesFile, '');
  fs.writeFileSync(eventsFile, '');
  const b = new Browser(runtime.port);
  const call = (m, p = {}, t = 30000) => b.call(m, p, t);
  const api = (m, p = {}, t = 30000) => call(m, p, t).then((r) => {
    if (r && r.error) throw new Error(m + ': ' + JSON.stringify(r.error));
    return r.result;
  });
  const inspector = await attachInspector();
  try {
    await b.ready(10000);
    const info = await api('ui.server_info', {}, 10000);
    if (info.pid !== runtime.mainPid || info.pid === 18005) throw new Error('wrong instance ' + info.pid);
    const t0 = Date.now();
    const events = [];
    let phase = 'idle-blank';
    let stop = false;
    let samples = 0;
    const sample = async (tag = '') => {
      try {
        const raw = await pmEval(inspector, `
          const app = req('electron').app;
          const os = req('os');
          const tabs = [];
          for (const [id, v] of pm.tabs) {
            let pid = null;
            try { pid = v.webContents.getOSProcessId(); } catch (_) {}
            tabs.push({ id, pid, active: id === pm.activeTab });
          }
          return {
            at: Date.now(), load: os.loadavg(), freeMB: Math.round(os.freemem() / 1048576),
            tabs, metrics: app.getAppMetrics().map((p) => ({
              pid: p.pid, type: p.type, name: p.name, serviceName: p.serviceName,
              cpu: p.cpu ? p.cpu.percentCPUUsage : 0,
              ws: p.memory ? Math.round(p.memory.workingSetSize / 1024) : 0,
            })),
          };
        `);
        samples += 1;
        append(samplesFile, {
          seq: samples, at: raw.at, elapsedMs: raw.at - t0, phase, tag,
          load: raw.load, freeMB: raw.freeMB, tabs: raw.tabs, metrics: raw.metrics,
        });
        return raw;
      } catch (e) {
        append(samplesFile, { seq: ++samples, at: Date.now(), phase, tag, error: String(e && e.message || e) });
        return null;
      }
    };
    const monitor = (async () => {
      while (!stop) {
        await sample();
        await sleep(400);
      }
    })();
    const event = (name, data = {}) => {
      const e = { at: Date.now(), elapsedMs: Date.now() - t0, phase, name, ...data };
      events.push(e);
      append(eventsFile, e);
      return e;
    };
    await sleep(1200);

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
    const openPage = async ([name, url]) => {
      phase = 'load:' + name;
      event('open-start', { name });
      const started = Date.now();
      let opened;
      try {
        opened = await api('ui.new_tab', { url, profile: 'public', show: false }, 30000);
      } catch (e) {
        event('open-fail', { name, error: String(e.message || e) });
        return null;
      }
      const tab = opened.tab;
      const page = await waitReady(tab);
      const elapsed = Date.now() - started;
      event('open-done', { name, tab, elapsed, page });
      return { tab, page, elapsed };
    };
    const opened = [];
    for (const p of PAGES) {
      const r = await openPage(p);
      if (r) opened.push({ name: p[0], ...r });
    }
    phase = 'idle-6';
    event('idle-start', { count: opened.length });
    await sleep(15000);
    event('idle-end', { count: opened.length });

    phase = 'load:extra';
    const extra = [];
    for (const p of EXTRA_PAGES) {
      const r = await openPage(p);
      if (r) extra.push({ name: p[0], ...r });
    }
    phase = 'idle-10';
    event('idle-start', { count: opened.length + extra.length });
    await sleep(15000);
    event('idle-end', { count: opened.length + extra.length });

    // Quick in-page snapshot at the end, recorded separately from high-frequency sampling.
    phase = 'final';
    const pageStats = [];
    for (const it of [...opened, ...extra]) {
      const r = await call('ui.evaluate', { tab: it.tab, js: PROBE }, 8000).catch((e) => ({ error: { message: String(e.message || e) } }));
      pageStats.push({ name: it.name, tab: it.tab, ...(r && r.result ? r.result.value : r && r.error ? { error: r.error } : {}) });
    }
    const tabs = (await api('ui.list_tabs', {}, 15000)).tabs.map((t) => ({
      id: t.id, active: t.active, muted: t.muted, group: t.group, url: t.url,
    }));
    const net = await api('ui.network_list', { limit: 1 }, 15000).catch((e) => ({ error: String(e.message || e) }));
    await sample('final');
    stop = true;
    await monitor;
    const result = {
      at: new Date().toISOString(), t0, pid: info.pid, head: runtime.sourceHead,
      env: { pages: PAGES.map((x) => x[0]), extra: EXTRA_PAGES.map((x) => x[0]) },
      opened: opened.map((x) => ({ name: x.name, tab: x.tab, elapsed: x.elapsed, page: x.page })),
      extra: extra.map((x) => ({ name: x.name, tab: x.tab, elapsed: x.elapsed, page: x.page })),
      pageStats, tabs, net: net && {
        records: net.records, dropped_records: net.dropped_records,
        retention: net.retention, body_bytes: net.body_bytes, total_bytes: net.total_bytes,
      },
      events, sampleCount: samples,
    };
    fs.writeFileSync(outFile, JSON.stringify(result, null, 2) + '\n');
    console.log(JSON.stringify({ head: result.head, pid: result.pid, opened: opened.length, extra: extra.length,
      samples, pageStats: pageStats.map((p) => ({ name: p.name, ready: p.ready, nodes: p.nodes, aplus: p.aplus, heap: p.heap, error: p.error })),
      durations: [...opened, ...extra].map((x) => [x.name, x.elapsed]),
    }, null, 2));
  } finally {
    inspector.close();
    b.close();
  }
}
main().catch((e) => { console.error('FATAL', e && e.stack || e); process.exitCode = 1; });
