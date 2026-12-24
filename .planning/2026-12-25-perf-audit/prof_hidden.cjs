#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { attachInspector, pmEval, sleep } = require('./stress_helpers.cjs');

const DURATION_MS = Number(process.argv[2] || 45000);
const OUT = path.join(__dirname, 'prof_hidden_result.json');

async function main() {
  const ins = await attachInspector();
  try {
    const started = await pmEval(ins, `
      const ids = [];
      for (const [id, view] of pm.tabs) {
        if (id === pm.activeTab) continue;
        const entry = pm._cdpTabs.get(id);
        if (!entry) continue;
        try {
          await entry.wc.debugger.sendCommand('Profiler.enable');
          await entry.wc.debugger.sendCommand('Profiler.start');
          ids.push(id);
        } catch (e) { recordError && recordError('perf_prof_start_failed', { id, message: String(e) }); }
      }
      return ids;
    `);
    console.log('profiling tabs', started.join(','), 'for', DURATION_MS, 'ms');
    await sleep(DURATION_MS);
    const result = await pmEval(ins, `
      const out = [];
      for (const id of ${JSON.stringify(started)}) {
        const entry = pm._cdpTabs.get(id);
        try {
          const r = await entry.wc.debugger.sendCommand('Profiler.stop');
          entry.wc.debugger.sendCommand('Profiler.disable').catch(() => {});
          const p = r.profile;
          const byId = new Map(p.nodes.map((n) => [n.id, n]));
          const self = new Map();
          for (let i = 0; i < p.samples.length; i++) {
            const nid = p.samples[i];
            self.set(nid, (self.get(nid) || 0) + (p.timeDeltas[i] || 0));
          }
          const top = [...self.entries()].map(([nid, us]) => {
            const n = byId.get(nid);
            const cf = (n && n.callFrame) || {};
            return {
              us: Math.round(us),
              fn: cf.functionName || '(anonymous)',
              url: (cf.url || '').replace(/\\?.*$/, '').slice(0, 180),
              line: (cf.lineNumber || 0) + 1,
            };
          }).sort((a, b) => b.us - a.us);
          const totalUs = p.timeDeltas.reduce((a, b) => a + b, 0);
          const activeUs = top.reduce((a, b) => a + b.us, 0) - top.filter((x) => x.fn === '(idle)').reduce((a, b) => a + b.us, 0);
          out.push({ id, totalMs: Math.round(totalUs / 1000), activeMs: Math.round(activeUs / 1000), top: top.slice(0, 25) });
        } catch (e) { out.push({ id, error: String(e) }); }
      }
      return out;
    `);
    fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
    for (const t of result) {
      console.log('\\n=== tab', t.id, 'activeMs', t.activeMs, 'totalMs', t.totalMs, '===');
      if (t.error) { console.log(t.error); continue; }
      for (const x of t.top.slice(0, 12)) {
        console.log(String((x.us / 1000).toFixed(0)).padStart(6) + 'ms', x.fn, '|', x.url + ':' + x.line);
      }
    }
  } finally {
    ins.close();
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
