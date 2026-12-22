// e2e/compositing_ws.cjs — 页面卡片顶部 Chrome gap 不得泄漏网页像素。
// Run: PATH=/opt/homebrew/bin:$PATH node e2e/compositing_ws.cjs

const { windowEnv } = require('./_window_mode.cjs');
const harness = require('./_harness.cjs');
const { spawn, spawnSync } = require('node:child_process');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const guard = require('./_spawn_guard.cjs');

const ROOT = path.resolve(__dirname, '..');
const { Browser } = require(path.join(ROOT, 'tools/browser.cjs'));
const ANALYZER = path.join(__dirname, '_compositing_pixels.py');
const WS_PORT = Number(process.env.AI_BROWSER_PORT) || 9258;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const unwrap = (r) => (r && r.result !== undefined ? r.result : r);

let PASS = 0;
let FAIL = 0;
const fails = [];
function check(name, condition, detail) {
  if (condition) { PASS++; console.log('  PASS | ' + name); }
  else { FAIL++; fails.push(name + (detail ? ' — ' + detail : '')); console.log('  FAIL | ' + name + (detail ? ' — ' + detail : '')); }
}

const FIXTURE = '<!doctype html><html><head><meta charset="utf-8"><title>BFace compositing marker</title>' +
'<style>html,body{margin:0;width:100%;height:100%;background:#17324d;color:#fff}' +
'#marker{position:fixed;z-index:999999;left:0;right:0;top:0;height:12px;background:#ff00ff}' +
'main{padding:28px;font:16px/1.6 -apple-system,sans-serif}</style></head><body>' +
'<div id="marker"></div><main><h1>BFace compositing boundary fixture</h1>' +
'<p>Magenta marker must remain inside the page card.</p></main></body></html>';

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(FIXTURE);
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function pickPython() {
  const candidates = [process.env.AIB_PYTHON, '/opt/homebrew/bin/python3', 'python3'].filter(Boolean);
  for (const p of candidates) {
    const r = spawnSync(p, ['-c', 'import Quartz, numpy; from PIL import Image'], { encoding: 'utf8' });
    if (r.status === 0) return p;
  }
  return null;
}

async function spawnElectron(port) {
  const env = {
    ...process.env,
    ...windowEnv('compositing'),
    AI_BROWSER_PORT: String(port),
    AI_BROWSER_WATCHDOG: '0',
    AI_BROWSER_FOCUS: 'always',
  };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.NODE_OPTIONS;
  if (!env.AI_BROWSER_USER_DATA) env.AI_BROWSER_USER_DATA = path.join(os.tmpdir(), 'bface-e2e-compositing-' + port);
  const child = spawn(require('electron'), ['.'], {
    cwd: ROOT, stdio: ['ignore', 'ignore', 'pipe'], detached: true, env,
  });
  const lines = [];
  child.stderr.on('data', (d) => {
    for (const line of String(d).split('\n')) if (line.trim()) lines.push(line);
    if (lines.length > 200) lines.splice(0, lines.length - 200);
  });
  child.__stderrLines = lines;
  guard.track(child);
  await harness.waitPortOpen(port, 30000);
  return child;
}

async function waitPage(browser, tab) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const r = unwrap(await browser.call('ui.evaluate', {
      tab, js: 'document.querySelector("#marker")?.getBoundingClientRect().height || 0',
    }));
    const value = Number(r && r.value !== undefined ? r.value : r);
    if (value === 12) return true;
    await sleep(150);
  }
  return false;
}

function lastJson(stdout) {
  const lines = String(stdout || '').split('\n').reverse();
  for (const line of lines) {
    try { return JSON.parse(line); } catch (_) {}
  }
  return null;
}

function runPython(python, args, timeout) {
  const r = spawnSync(python, args, { encoding: 'utf8', timeout: timeout || 60000, maxBuffer: 4 * 1024 * 1024 });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

async function main() {
  const python = pickPython();
  if (!python) {
    console.log('[SKIP] 真实屏幕像素采集：需要 pyobjc-framework-Quartz、numpy、Pillow。');
    console.log('[INFO] 继续运行只读视图栈诊断；像素验收仍未完成。');
  }
  const server = await startServer();
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  if (!(await harness.waitPortFree(WS_PORT, 15000))) {
    console.error('!! 端口 ' + WS_PORT + ' 被占用 —— 设置 AI_BROWSER_PORT 后重试');
    process.exit(3);
  }

  let child = null;
  try {
    child = await spawnElectron(WS_PORT);
    const browser = new Browser(WS_PORT);
    await browser.ready();
    await harness.assertIdentity(browser, child, 'compositing');
    const tab = unwrap(await browser.call('ui.new_tab', { url })).tab;
    // ui.new_tab deliberately opens background tabs by default to protect the
    // user's visible page. Pixel capture must explicitly activate its fixture.
    const activated = unwrap(await browser.call('ui.set_active_tab', { tab }));
    check('像素 fixture 标签已显式激活', !!(activated && activated.ok));
    check('像素 fixture 成为活动标签',
      unwrap(await browser.call('ui.window_bounds', {})).activeTab === tab);
    const focused = unwrap(await browser.call('ui.window', { visible: true, focus: true }));
    check('E2E 窗口已显式置前', !!(focused && focused.ok !== false));
    check('页面 fixture 已真实绘制', await waitPage(browser, tab));
    await sleep(1200);

    const scenarios = [
      { name: 'initial', prepare: async () => {} },
      { name: 'navigation', prepare: async () => {
        unwrap(await browser.call('ui.navigate', { tab, url: url + '?phase=navigation' }));
        check('导航后 fixture 已绘制', await waitPage(browser, tab));
        await sleep(1000);
      }},
      { name: 'resize', prepare: async () => {
        unwrap(await browser.call('ui.window_bounds', { set: { width: 1180, height: 820 } }));
        await sleep(1000);
        check('缩放后 fixture 仍可见', await waitPage(browser, tab));
      }},
    ];

    for (const scenario of scenarios) {
      await scenario.prepare();
      const geometry = unwrap(await browser.call('ui.window_bounds', {}));
      const page = (geometry.views || {})[tab];
      const content = geometry.content;
      check(scenario.name + ': 可读取窗口/页面几何', !!(geometry.bounds && content && page && page.width > 100));
      if (!page || !content) continue;

      const stack = geometry.viewStack || [];
      const backdropIndex = stack.findIndex((v) => v.role === 'page-backdrop');
      const activeIndex = stack.findIndex((v) => v.role === 'page' && v.tabId === geometry.activeTab);
      check(scenario.name + ': 视图栈包含头部和页面背板',
        stack.some((v) => v.role === 'tab-bar') && backdropIndex >= 0, JSON.stringify(stack));
      check(scenario.name + ': 活动页在背板上方', activeIndex > backdropIndex,
        JSON.stringify(stack.map((v) => ({ role: v.role, index: v.index, tabId: v.tabId }))));
      check(scenario.name + ': 背板与页面圆角一致',
        stack[backdropIndex]?.frameRadius === stack[activeIndex]?.frameRadius,
        JSON.stringify({ backdrop: stack[backdropIndex], page: stack[activeIndex] }));
      const stableOrder = JSON.stringify(stack.map((v) => [v.role, v.tabId, v.index, v.bounds]));
      const reread = unwrap(await browser.call('ui.window_bounds', {}));
      check(scenario.name + ': 诊断读取不改变视图栈',
        stableOrder === JSON.stringify((reread.viewStack || []).map((v) => [v.role, v.tabId, v.index, v.bounds])));

      const gap = 8;
      check(scenario.name + ': 页面顶部与 Chrome gap 几何合理', page.y >= gap && page.y < content.height);
      if (!python) continue;

      const x = page.x + 16;
      const width = Math.max(1, page.width - 32);
      const y = page.y - gap;
      const snapshotPath = path.join(os.tmpdir(), 'bface-compositing-' + scenario.name + '-' + WS_PORT + '.png');
      const capture = runPython(python, [ANALYZER, 'snapshot', String(child.pid), snapshotPath], 15000);
      const windowImage = lastJson(capture.stdout);
      check(scenario.name + ': Quartz 成功捕获指定 BFace 窗口',
        capture.status === 0 && windowImage && windowImage.ok === true && windowImage.scale > 0,
        (capture.stdout + capture.stderr).slice(-500));
      if (capture.status !== 0 || !windowImage || !windowImage.ok) continue;

      const analysis = runPython(python, [
        ANALYZER, 'analyze-snapshot', snapshotPath, String(windowImage.scale),
        String(x), String(y), String(width), String(gap),
      ], 15000);
      const result = lastJson(analysis.stdout);
      check(scenario.name + ': 页面洋红标记确实被像素采集到',
        analysis.status === 0 && result && result.ok === true && result.page_marker_present,
        JSON.stringify(result || { stdout: analysis.stdout, stderr: analysis.stderr }).slice(0, 500));
      if (result && result.ok) {
        console.log('  INFO | ' + scenario.name + ': window=' + windowImage.window_id +
          ', image=' + windowImage.image.join('x') +
          ', pageMarkerRatio=' + result.page_marker_ratio +
          ', gapMarkerRatio=' + result.gap_marker_ratio);
        check(scenario.name + ': 页面标记没有泄漏到顶部 8px Chrome gap',
          result.page_marker_present &&
          !result.gap_marker_present &&
          result.gap_marker_ratio <= 0.0005,
          JSON.stringify(result));
      }
    }

    console.log('\ncompositing: PASS ' + PASS + ' / FAIL ' + FAIL);
    if (fails.length) {
      console.error(fails.join('\n'));
      process.exitCode = 1;
    }
  } finally {
    try { if (child && !child.killed) process.kill(-child.pid, 'SIGTERM'); } catch (_) {}
    try { server.close(); } catch (_) {}
  }
}

main().catch((error) => {
  console.error(error && error.stack || error);
  process.exitCode = 1;
});
