#!/usr/bin/env node
'use strict';
const { attachInspector, pmEval, sleep } = require('./stress_helpers.cjs');

async function main() {
  const ins = await attachInspector();
  try {
    const tabs = await pmEval(ins, `
      const out = [];
      for (const [id, view] of pm.tabs) {
        let pid = null, bt = null, url = '';
        try {
          pid = view.webContents.getOSProcessId();
          bt = view.webContents.getBackgroundThrottling();
          url = view.webContents.getURL();
        } catch (e) { url = String(e); }
        out.push({
          id, pid, active: id === pm.activeTab,
          visible: view.getVisible ? view.getVisible() : view.visible,
          bt, url,
          workRemainingMs: (pm._tabWorkUntil.get(id) || 0) - Date.now(),
        });
      }
      return { now: Date.now(), active: pm.activeTab, ttl: pm._tabWorkTtlMs, tabs: out };
    `);
    console.log('now', new Date(tabs.now).toISOString(), 'active', tabs.active, 'ttl', tabs.ttl);

    // Query visibility and rAF on each page in parallel. Direct executeJavaScript
    // does not go through the RPC handler's markTabWorking path.
    const probes = await Promise.all(tabs.tabs.map(async (t) => {
      try {
        const r = await pmEval(ins, `
          const view = pm.tabs.get(${t.id});
          return await view.webContents.executeJavaScript(
            'new Promise((resolve) => { let n = 0; const start = performance.now(); ' +
            'function f() { n++; if (performance.now() - start < 500) requestAnimationFrame(f); } ' +
            'requestAnimationFrame(f); setTimeout(() => resolve({ raf: n, vis: document.visibilityState, hidden: document.hidden, ' +
            'hiddenByApi: document.hasFocus() ? false : true }), 700); })',
            true
          );
        `);
        return { id: t.id, ...r };
      } catch (e) {
        return { id: t.id, error: String(e) };
      }
    }));
    for (const t of tabs.tabs) {
      const p = probes.find((x) => x.id === t.id) || {};
      console.log(JSON.stringify({ ...t, ...p }));
    }
  } finally {
    ins.close();
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
