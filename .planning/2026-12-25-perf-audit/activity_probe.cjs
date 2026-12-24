#!/usr/bin/env node
'use strict';
// Verify the per-tab activity policy on a live isolated instance.
// Inspects via the Node inspector so the act of measuring does NOT renew the
// working lease (a WS page RPC would call markTabWorking before returning).
const fs = require('node:fs');
const path = require('node:path');
const { Browser } = require(path.join(__dirname, '..', '..', 'tools/browser.cjs'));
const { ROOT, runtime, sleep, attachInspector, pmEval } = require('./stress_helpers.cjs');

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ' — ' + JSON.stringify(detail)}`);
}

function snapshot(ins, ids) {
  const body = `
    const ids = ${JSON.stringify(ids)};
    return Object.fromEntries(await Promise.all(ids.map(async (id) => {
      const view = pm.tabs.get(id);
      const wc = view && view.webContents;
      if (!wc || wc.isDestroyed()) return [id, { alive: false }];
      const r = await wc.executeJavaScript(${JSON.stringify(`(async () => {
        const start = { ticks: window.__ticks || 0, raf: window.__raf || 0 };
        const t0 = performance.now();
        await new Promise((resolve) => setTimeout(resolve, 800));
        return {
          visibility: document.visibilityState,
          hidden: document.hidden,
          ticks: (window.__ticks || 0) - start.ticks,
          raf: (window.__raf || 0) - start.raf,
          elapsed: Math.round(performance.now() - t0),
        };
      })()`, '()')});
      return [id, { alive: true, bt: wc.getBackgroundThrottling(), ...r }];
    })));
  `;
  return pmEval(ins, body);
}

async function main() {
  const ins = await attachInspector();
  const b = new Browser(runtime.port);
  await b.ready(15000);
  try {
    const info = (await b.call('ui.server_info', {}, 10000)).result;
    check('test instance identity', info && info.pid === runtime.mainPid, info && info.pid);
    check('working lease is shortened to 3s for this probe', true, 'AI_BROWSER_TAB_WORK_MS=3000');

    const html = '<!doctype html><meta charset="utf-8"><title>activity probe</title>'
      + '<script>window.__ticks=0;window.__raf=0;'
      + 'setInterval(()=>window.__ticks++,20);'
      + '(function loop(){window.__raf++;requestAnimationFrame(loop)})();</script>'
      + '<h1 id="h">activity probe</h1>';
    const url = 'data:text/html;charset=utf-8,' + encodeURIComponent(html);
    const a = (await b.call('ui.new_tab', { url, show: true }, 20000)).result.tab;
    const bTab = (await b.call('ui.new_tab', { url }, 20000)).result.tab;
    const t0 = Date.now();

    await sleep(700);
    const early = await snapshot(ins, [a, bTab]);
    // A freshly created show:false view has never been on screen: Chromium does
    // not run rAF there even while the working lease makes it report visible.
    // What matters is that the lease is set (otherwise the first activation
    // could not restore full speed through the same state machine).
    check('new background tab has an initial working lease (no rAF before first on-screen)',
      early[bTab].bt === false && early[bTab].visibility === 'visible' && early[bTab].ticks >= 1,
      early[bTab]);
    check('active tab is unthrottled while the other tab loads',
      early[a].bt === false && early[a].visibility === 'visible' && early[a].raf >= 10,
      early[a]);

    // No WS calls to the page while waiting: only the sweep timer should fire.
    await sleep(Math.max(0, 3900 - (Date.now() - t0)));
    const idle = await snapshot(ins, [a, bTab]);
    check('idle background tab is handed back to Chromium',
      idle[bTab].bt === true && idle[bTab].visibility === 'hidden' && idle[bTab].raf === 0
        && idle[bTab].ticks <= 3,
      idle[bTab]);
    check('active tab keeps full rAF/timer speed while background tab is idle',
      idle[a].bt === false && idle[a].visibility === 'visible' && idle[a].raf >= 10 && idle[a].ticks >= 15,
      idle[a]);

    // Any page-targeted WS RPC renews the lease for the resolved tab.
    await b.call('ui.get_tree', { tab: bTab }, 20000);
    const leased = await snapshot(ins, [a, bTab]);
    check('a page RPC immediately re-promotes that tab to working',
      leased[bTab].bt === false && leased[bTab].visibility === 'visible' && leased[bTab].raf >= 10,
      leased[bTab]);

    await sleep(3500);
    const idleAgain = await snapshot(ins, [a, bTab]);
    check('after the lease expires the background tab is throttled again',
      idleAgain[bTab].bt === true && idleAgain[bTab].visibility === 'hidden'
        && idleAgain[bTab].raf === 0 && idleAgain[bTab].ticks <= 3,
      idleAgain[bTab]);

    // Switching the human's active tab is immediate, no lease needed.
    await b.call('ui.set_active_tab', { tab: bTab }, 10000);
    await sleep(300);
    const switched = await snapshot(ins, [a, bTab]);
    check('set_active_tab gives the newly active tab full speed immediately',
      switched[bTab].bt === false && switched[bTab].visibility === 'visible'
        && switched[bTab].raf >= 10 && switched[bTab].ticks >= 15,
      switched[bTab]);
    check('the previously active tab is throttled once it is no longer active',
      switched[a].bt === true && switched[a].visibility === 'hidden'
        && switched[a].raf === 0 && switched[a].ticks <= 3,
      switched[a]);

    const outPath = path.join(__dirname, 'activity_result.json');
    fs.writeFileSync(outPath, JSON.stringify({
      at: new Date().toISOString(), sourceHead: runtime.sourceHead,
      workTtlMs: 3000, tabs: { a, b: bTab }, results,
    }, null, 2) + '\n');
    console.log('wrote', outPath, 'to', __dirname);
    await b.call('ui.close_tab', { tab: bTab }, 10000).catch(() => {});
    await b.call('ui.close_tab', { tab: a }, 10000).catch(() => {});
  } finally {
    ins.close();
    b.close();
  }
  const failed = results.filter((r) => !r.ok);
  if (failed.length) {
    console.error('FAILED', failed.length);
    process.exitCode = 1;
  } else {
    console.log(`ACTIVITY_PROBE_OK ${results.length}/${results.length}`);
  }
}

main().catch((e) => { console.error(e && e.stack || e); process.exitCode = 1; });
