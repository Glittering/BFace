#!/usr/bin/env node
'use strict';
// Renderer V8 CPU profile, via the debugger already attached to an isolated BFace.
// Usage: node profile_renderer.cjs <tabId> <idle|reload> <seconds> <out.json>
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..', '..');
const { Browser } = require(path.join(ROOT, 'tools/browser.cjs'));
const { runtime, sleep, attachInspector, pmEval } = require('./stress_helpers.cjs');

const [tabArg, modeArg = 'idle', secArg = '8', outArg] = process.argv.slice(2);
const tabId = Number(tabArg);
if (!Number.isInteger(tabId)) { console.error('tabId required'); process.exit(2); }
const mode = modeArg;
const seconds = Number(secArg) || 8;
const outFile = outArg || path.join(__dirname, `profile_${tabId}_${mode}.json`);

function summarize(profile) {
  const byId = new Map((profile.nodes || []).map((n) => [n.id, n]));
  const self = new Map();
  const samples = profile.samples || [];
  const deltas = profile.timeDeltas || [];
  let total = 0;
  for (let i = 0; i < samples.length; i++) {
    const node = byId.get(samples[i]);
    if (!node) continue;
    const dt = Math.max(0, deltas[i] || 0);
    total += dt;
    const cf = node.callFrame || {};
    let url = String(cf.url || '');
    try { url = new URL(url).pathname; } catch {}
    const key = `${cf.functionName || '(anonymous)'} @ ${url || '(native)'}:${cf.lineNumber || 0}`;
    self.set(key, (self.get(key) || 0) + dt);
  }
  const top = [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30)
    .map(([key, us]) => ({ key, ms: Math.round(us / 100) / 10, pct: total ? Math.round(us / total * 10000) / 100 : 0 }));
  return { totalMs: Math.round(total / 100) / 10, top };
}

async function main() {
  const b = new Browser(runtime.port);
  const call = (m, p = {}, t = 30000) => b.call(m, p, t);
  await b.ready(10000);
  const info = await call('ui.server_info', {}, 10000);
  if (info.result.pid !== runtime.mainPid || info.result.pid === 18005) throw new Error('wrong instance');
  const inspector = await attachInspector();
  try {
    const tabs = (await call('ui.list_tabs', {}, 10000)).result.tabs;
    const tab = tabs.find((t) => t.id === tabId);
    if (!tab) throw new Error('no such tab');
    console.error('profile', { tab: tabId, url: tab.url, mode, seconds });
    const begin = Date.now();
    await pmEval(inspector, `
      const dbg = pm._getView(${tabId}).webContents.debugger;
      await dbg.sendCommand('Profiler.enable');
      await dbg.sendCommand('Profiler.setSamplingInterval', { interval: 1000 });
      await dbg.sendCommand('Profiler.start');
      return true;
    `);
    let nav = null;
    if (mode === 'reload') {
      nav = await call('ui.navigate', { url: tab.url, tab: tabId }, 45000);
      console.error('navigate:', JSON.stringify(nav.error || nav.result || nav).slice(0, 300));
    }
    const remain = Math.max(0, seconds * 1000 - (Date.now() - begin));
    if (remain) await sleep(remain);
    const profile = await pmEval(inspector, `
      const dbg = pm._getView(${tabId}).webContents.debugger;
      const r = await dbg.sendCommand('Profiler.stop');
      try { await dbg.sendCommand('Profiler.disable'); } catch (_) {}
      return r.profile;
    `);
    const summary = {
      at: new Date().toISOString(), head: runtime.sourceHead, tab: tabId, url: tab.url,
      mode, seconds, navError: nav && nav.error, ...summarize(profile),
    };
    fs.writeFileSync(outFile, JSON.stringify(summary, null, 2) + '\n');
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    inspector.close();
    b.close();
  }
}
main().catch((e) => { console.error('FATAL', e && e.stack || e); process.exitCode = 1; });
