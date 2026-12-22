#!/usr/bin/env node
// Connects to an already-running isolated BFace instance; never closes/restarts it.
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { Browser } = require('../tools/browser.cjs');
const PORT = Number(process.env.AI_BROWSER_PORT || 19223);
const PID = Number(process.env.AI_BROWSER_PID || 82090);
const PYTHON = process.env.AIB_PYTHON || '/tmp/bface-compositing-venv/bin/python';
const OUT = process.env.BFACE_CORNER_OUT || '/tmp/bface-corner-e2e';
const ANALYZER = path.join(__dirname, '_corner_compositing_pixels.py');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const un = value => value && value.result !== undefined ? value.result : value;
const fixtures = {
  black: '<!doctype html><html style="background:#000"><body style="margin:0;background:#000"><div id="fixture"></div></body></html>',
  white: '<!doctype html><html style="background:#fff"><body style="margin:0;background:#fff"><div id="fixture"></div></body></html>',
  transparent: '<!doctype html><html style="background:transparent"><body style="margin:0;background:transparent"><div id="fixture"></div></body></html>',
};
async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const server = http.createServer((req, res) => {
    const name = req.url.slice(1);
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(fixtures[name] || fixtures.black);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = new Browser(PORT);
  await browser.ready();
  const original = un(await browser.call('ui.window_bounds', {})).activeTab;
  const tabs = [];
  let failures = 0;
  const semanticFailures = [];
  try {
    for (const name of Object.keys(fixtures)) {
      const tab = un(await browser.call('ui.new_tab', { url: 'http://127.0.0.1:' + server.address().port + '/' + name })).tab;
      tabs.push(tab);
      un(await browser.call('ui.set_active_tab', { tab }));
      un(await browser.call('ui.window', { visible: true, focus: true }));
      await sleep(1400);
      const geometry = un(await browser.call('ui.window_bounds', {}));
      const page = geometry.views && geometry.views[tab];
      const active = (geometry.viewStack || []).find(v => v.role === 'page' && v.tabId === tab);
      if (!page || !active || geometry.activeTab !== tab) throw new Error('missing active page geometry: ' + name);
      const pageEntries = (geometry.viewStack || []).filter(v => v.role === 'page');
      if (pageEntries.some(v => v.tabId === tab
        ? v.frameRadius !== 12 || v.visible !== true
        : v.frameRadius !== 0 || v.visible !== false)) {
        throw new Error('only the active page may be visible/rounded: ' + JSON.stringify(pageEntries));
      }
      let pageState = null;
      for (let attempt = 0; attempt < 40; attempt++) {
        pageState = un(await browser.call('ui.evaluate', { tab, js: 'document.querySelector("#fixture") ? JSON.stringify({bg:getComputedStyle(document.documentElement).backgroundColor,body:getComputedStyle(document.body).backgroundColor}) : null' }));
        if (pageState && pageState.value) break;
        await sleep(250);
      }
      if (!pageState || !pageState.value) throw new Error('fixture not observable: ' + name + ' ' + JSON.stringify(pageState));
      const nativePath = path.join(OUT, name + '-native.png');
      const capture = spawnSync(PYTHON, [path.join(__dirname, '_compositing_pixels.py'), 'snapshot', String(PID), nativePath], { encoding: 'utf8', timeout: 45000 });
      if (capture.status !== 0) throw new Error('Quartz capture failed: ' + capture.stdout + '\n' + capture.stderr);
      const meta = JSON.parse(capture.stdout.trim().split('\n').at(-1));
      const analysis = spawnSync(PYTHON, [ANALYZER, nativePath, String(meta.scale), String(page.x), String(page.y), String(active.frameRadius || 0), name], { encoding: 'utf8', timeout: 45000 });
      if (analysis.status !== 0) throw new Error('corner analysis failed: ' + analysis.stdout + '\n' + analysis.stderr);
      const metrics = JSON.parse(analysis.stdout.trim().split('\n').at(-1));
      console.log(JSON.stringify({ fixture: name, tab, page: { x: page.x, y: page.y, width: page.width, height: page.height }, frameRadius: active.frameRadius, pageState: pageState.value, nativeWindow: meta.window_id, metrics }));
      const center = metrics.center_rgb;
      const centerOk = name === 'black' ? Math.max(...center) < 10 : Math.min(...center) > 245;
      if (!centerOk) semanticFailures.push(name + ': ' + JSON.stringify(center));
      if (name === 'black' && metrics.contaminated_pixels > 0) failures++;
    }
    const hiddenChecks = [];
    for (let index = 0; index < tabs.length - 1; index++) {
      const tab = tabs[index];
      const name = Object.keys(fixtures)[index];
      un(await browser.call('ui.evaluate', { tab, js: 'window.__probeTicks=0;window.__probeTimer=setInterval(()=>window.__probeTicks++,50)' }));
      await sleep(350);
      const state = un(await browser.call('ui.evaluate', {
        tab,
        js: 'JSON.stringify({ticks:window.__probeTicks,visibility:document.visibilityState})',
      }));
      const parsed = state && state.value ? JSON.parse(state.value) : null;
      if (!parsed || parsed.visibility !== 'visible' || parsed.ticks < 2) {
        throw new Error('hidden page stopped executing or changed visibility semantics: ' + name + ' ' + JSON.stringify(state));
      }
      for (const source of ['auto', 'surface']) {
        const request = source === 'auto' ? { tab, format: 'png' } : { tab, format: 'png', source };
        const shot = un(await browser.call('ui.screenshot', request, 45000));
        if (!shot || shot.ok !== true || !shot.data || shot.bytes <= 0) {
          throw new Error('hidden page screenshot failed: ' + name + '/' + source + ' ' + JSON.stringify(shot));
        }
        if (source === 'auto' && shot.source !== 'surface') {
          throw new Error('auto screenshot must select surface for hidden pages: ' + name + ' ' + JSON.stringify(shot));
        }
        const pixel = spawnSync(PYTHON, ['-c',
          'import base64,io,json,sys; from PIL import Image; im=Image.open(io.BytesIO(base64.b64decode(sys.stdin.read()))).convert("RGB"); print(json.dumps(im.getpixel((im.width//2,im.height//2))))'
        ], { input: shot.data, encoding: 'utf8', timeout: 30000 });
        if (pixel.status !== 0) throw new Error('hidden screenshot decode failed: ' + pixel.stderr);
        const center = JSON.parse(pixel.stdout.trim());
        const expected = name === 'black' ? Math.max(...center) < 10 : Math.min(...center) > 245;
        if (!expected) throw new Error('hidden screenshot captured wrong page pixels: ' + name + '/' + source + ' ' + JSON.stringify(center));
        hiddenChecks.push({ tab, fixture: name, source, bytes: shot.bytes, center });
      }
    }
    console.log('hidden-page-integrity: PASS ' + JSON.stringify(hiddenChecks));
  } finally {
    if (original !== null) await browser.call('ui.set_active_tab', { tab: original }).catch(() => {});
    for (const tab of tabs) await browser.call('ui.close_tab', { tab }).catch(() => {});
    browser.close();
    server.close();
  }
  console.log('corner-compositing: ' + (failures || semanticFailures.length ? 'FAIL' : 'PASS') + ' (black-page halo detections=' + failures + ', semantic failures=' + semanticFailures.length + ')');
  for (const item of semanticFailures) console.log('SEMANTIC-FAIL | ' + item);
  if (failures || semanticFailures.length) process.exitCode = 1;
}
main().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
