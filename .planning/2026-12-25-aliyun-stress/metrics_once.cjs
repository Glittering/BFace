#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { attachInspector, pmEval, runtime, summarizeMetrics } = require('./stress_helpers.cjs');
const { Browser } = require(path.resolve(__dirname, '..', '..', 'tools/browser.cjs'));
(async () => {
  const b = new Browser(runtime.port);
  await b.ready(10000);
  const info = await b.call('ui.server_info');
  if (!info.result || info.result.pid !== runtime.mainPid) throw new Error('wrong instance');
  const tabs = (await b.call('ui.list_tabs')).result.tabs.map((t) => ({
    id: t.id, active: t.active, muted: t.muted, audible: t.audible,
    profile: t.profile, group: t.group, url: String(t.url || '').split('?')[0].slice(0, 120),
  }));
  b.close();
  const inspector = await attachInspector();
  const raw = await pmEval(inspector, `
    const app = req('electron').app;
    const out = {
      appMetrics: app.getAppMetrics(),
      tabs: pm.tabs.size,
      cdpTabs: pm._cdpTabs.size,
      requestMap: pm._networkRequestMap.size,
      snapshots: pm._snapshots.size,
      netRecords: pm.networkMonitor._records.size,
      netEpochs: Object.fromEntries(pm.networkMonitor._captureEpochs),
      rendererByTab: {},
      netByTab: {},
    };
    for (const [id, e] of pm._cdpTabs) {
      let pid = null; try { pid = e.wc.getOSProcessId(); } catch {}
      const ns = e.network;
      out.rendererByTab[id] = {
        pid, domains: [...(e.domains || [])],
        network: ns ? { requests: ns.requests, bytes: ns.bytes, resetting: ns.resetting, hasParams: !!ns.params } : null,
      };
      if (ns) out.netByTab[id] = { requests: ns.requests, bytes: ns.bytes, resetting: ns.resetting, params: ns.params };
    }
    return out;
  `);
  inspector.close();
  console.log(JSON.stringify({ at: new Date().toISOString(), tabs, appMetrics: summarizeMetrics(raw.appMetrics), state: raw }, null, 2));
})().catch((e) => { console.error('FATAL', e && e.stack || e); process.exitCode = 1; });
