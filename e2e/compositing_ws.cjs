// e2e/compositing_ws.cjs — 页面卡片顶部 Chrome gap 不得泄漏网页像素。
// Run: PATH=/opt/homebrew/bin:$PATH node e2e/compositing_ws.cjs
// Optional: AIB_PYTHON=/path/to/venv/python AIB_CDP_PORT=9308

const { windowEnv } = require('./_window_mode.cjs');
const harness = require('./_harness.cjs');
const { spawn, spawnSync } = require('node:child_process');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const guard = require('./_spawn_guard.cjs');
const WebSocket = require('ws');

const ROOT = path.resolve(__dirname, '..');
const { Browser } = require(path.join(ROOT, 'tools/browser.cjs'));
const ANALYZER = path.join(__dirname, '_compositing_pixels.py');
const WS_PORT = Number(process.env.AI_BROWSER_PORT) || 9258;
const CDP_PORT = Number(process.env.AIB_CDP_PORT) || (WS_PORT + 50);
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
  const child = spawn(require('electron'), ['--remote-debugging-port=' + CDP_PORT, '.'], {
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

function httpJson(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        try { resolve(JSON.parse(body)); } catch (e) { reject(e); }
      });
    });
    req.setTimeout(3000, () => req.destroy(new Error('CDP HTTP timeout')));
    req.on('error', reject);
  });
}

async function cdpList() {
  const deadline = Date.now() + 8000;
  let lastErr = null;
  while (Date.now() < deadline) {
    try { return await httpJson('http://127.0.0.1:' + CDP_PORT + '/json/list'); }
    catch (e) { lastErr = e; await sleep(120); }
  }
  throw lastErr || new Error('CDP target list unavailable');
}

function cdpEval(wsUrl, expression) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl, { perMessageDeflate: false });
    const timer = setTimeout(() => { try { ws.terminate(); } catch (_) {} reject(new Error('CDP evaluate timeout')); }, 4000);
    const finish = (fn, value) => { clearTimeout(timer); try { ws.close(); } catch (_) {} fn(value); };
    ws.on('open', () => {
      ws.send(JSON.stringify({
        id: 1, method: 'Runtime.evaluate',
        params: { expression, returnByValue: true, awaitPromise: true },
      }));
    });
    ws.on('message', (raw) => {
      let msg = null;
      try { msg = JSON.parse(String(raw)); } catch (_) { return; }
      if (!msg || msg.id !== 1) return;
      if (msg.error) return finish(reject, new Error(JSON.stringify(msg.error)));
      const out = msg.result || {};
      if (out.exceptionDetails) return finish(reject, new Error(JSON.stringify(out.exceptionDetails)));
      finish(resolve, out.result ? out.result.value : undefined);
    });
    ws.on('error', (err) => finish(reject, err));
  });
}

async function findThemeTarget() {
  const targets = await cdpList();
  for (const t of targets) {
    if (t.type !== 'page' || !String(t.url).endsWith('/tab_bar.html')) continue;
    try {
      const has = await cdpEval(t.webSocketDebuggerUrl, '!!document.getElementById("themeBtn")');
      if (has) return t;
    } catch (_) {}
  }
  return null;
}

async function themePressed() {
  const t = await findThemeTarget();
  if (!t) return null;
  try {
    return await cdpEval(t.webSocketDebuggerUrl,
      'document.getElementById("themeBtn").getAttribute("aria-pressed")');
  } catch (_) { return null; }
}

async function setTheme(light, midHook) {
  const want = light ? 'false' : 'true';
  let pressed = await themePressed();
  if (pressed !== want) {
    const t = await findThemeTarget();
    if (!t) return false;
    await cdpEval(t.webSocketDebuggerUrl, 'document.getElementById("themeBtn").click()');
    if (midHook) { await sleep(80); try { await midHook(); } catch (_) {} }
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      await sleep(120);
      pressed = await themePressed();
      if (pressed === want) break;
    }
  }
  if (pressed !== want) return false;
  await sleep(650);
  return true;
}

async function dataDocsSnapshot() {
  const targets = await cdpList();
  const docs = [];
  for (const t of targets) {
    if (t.type !== 'page' || !String(t.url).startsWith('data:text/html')) continue;
    const raw = await cdpEval(t.webSocketDebuggerUrl,
      'JSON.stringify({bg:getComputedStyle(document.body).backgroundColor,origin:performance.timeOrigin})');
    const info = JSON.parse(raw);
    docs.push({ id: t.id, url: t.url, bg: info.bg, origin: info.origin });
  }
  return docs;
}

function rgbNear(actual, expected, tol) {
  return Array.isArray(actual) && actual.length === 3 &&
    actual.every((v, i) => Math.abs(Number(v) - expected[i]) <= (tol || 4));
}

async function captureThemeMetrics(ctx, name, geometry, mode) {
  const { python, child, tab } = ctx;
  const gap = 8;
  const page = (geometry.views || {})[tab];
  const backdrop = geometry.backdrop && geometry.backdrop.bounds;
  let gapRect;
  let center;
  let cardRect;
  if (mode === 'backdrop') {
    if (!backdrop) return { ok: false, error: 'no backdrop bounds' };
    gapRect = [backdrop.x + 16, backdrop.y - gap, Math.max(1, backdrop.width - 32), gap];
    center = [backdrop.x + backdrop.width / 2, backdrop.y + backdrop.height / 2];
    cardRect = [backdrop.x, backdrop.y, backdrop.width, backdrop.height];
  } else {
    if (!page) return { ok: false, error: 'no active page bounds' };
    gapRect = [page.x + 16, page.y - gap, Math.max(1, page.width - 32), gap];
    center = [page.x + page.width / 2, page.y + page.height / 2];
    cardRect = [page.x, page.y, page.width, page.height];
  }
  const snapshotPath = path.join(os.tmpdir(), 'bface-compositing-' + name + '-' + WS_PORT + '.png');
  const capture = runPython(python, [ANALYZER, 'snapshot', String(child.pid), snapshotPath], 15000);
  const windowImage = lastJson(capture.stdout);
  if (capture.status !== 0 || !windowImage || !windowImage.ok) {
    return { ok: false, error: 'Quartz capture failed: ' + (capture.stdout + capture.stderr).slice(-300) };
  }
  const analysis = runPython(python, [
    ANALYZER, 'analyze-theme', snapshotPath, String(windowImage.scale),
    JSON.stringify(gapRect), JSON.stringify(center), JSON.stringify(cardRect),
  ], 15000);
  return {
    ok: analysis.status === 0,
    windowImage,
    result: lastJson(analysis.stdout),
    error: analysis.status === 0 ? null : (analysis.stdout + analysis.stderr).slice(-300),
  };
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
  if (!(await harness.waitPortFree(CDP_PORT, 5000))) {
    console.error('!! CDP 端口 ' + CDP_PORT + ' 被占用 —— 设置 AIB_CDP_PORT 后重试');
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

    if (python) {
      console.log('\n-- P1-E1: light -> dark -> light theme transition --');
      const ctx = { python, child, tab };
      const parseRgb = (value) => {
        const m = /rgb\((\d+),\s*(\d+),\s*(\d+)\)/.exec(String(value || ''));
        return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
      };
      const CHROME = { light: [250, 244, 239], dark: [29, 24, 26] };
      const SURFACE = { light: [250, 248, 244], dark: [15, 15, 19] };
      const docIdentity = (docs) => JSON.stringify((docs || [])
        .map((d) => ({ id: d.id, url: d.url, origin: d.origin }))
        .sort((a, b) => String(a.id).localeCompare(String(b.id))));
      const isMagenta = (rgb) => Array.isArray(rgb) &&
        rgb[0] > 150 && rgb[1] < 130 && rgb[2] > 150 &&
        (rgb[0] - rgb[1]) > 70 && (rgb[2] - rgb[1]) > 70;

      let baselineIdentity = null;
      let chromeId = null;
      let backdropId = null;
      const verifyDocs = async (label, light, checkIdentity) => {
        const docs = await dataDocsSnapshot();
        if (checkIdentity && !baselineIdentity) {
          const cl = docs.find((d) => rgbNear(parseRgb(d.bg), CHROME.light, 1));
          const bl = docs.find((d) => rgbNear(parseRgb(d.bg), SURFACE.light, 1));
          check('theme(' + label + '): 找到 Chrome base 与 Page Backdrop 两个 data 文档',
            !!cl && !!bl && cl.id !== bl.id,
            JSON.stringify(docs.map((d) => ({ id: d.id, bg: d.bg }))));
          chromeId = cl ? cl.id : null;
          backdropId = bl ? bl.id : null;
          baselineIdentity = docIdentity(docs);
          check('theme(' + label + '): Chrome base 与 Page Backdrop 文档 ID/URL/timeOrigin 基线已建立',
            !!chromeId && !!backdropId && docs.length >= 2);
        } else {
          check('theme(' + label + '): Chrome base 与 Page Backdrop 文档身份/URL 在切换后保持不变',
            !!baselineIdentity && docIdentity(docs) === baselineIdentity,
            JSON.stringify(docs.map((d) => ({ id: d.id, url: d.url }))));
        }
        const chromeDoc = docs.find((d) => d.id === chromeId);
        const backdropDoc = docs.find((d) => d.id === backdropId);
        check('theme(' + label + '): Chrome base computed 背景色到达选定主题',
          !!chromeDoc && rgbNear(parseRgb(chromeDoc.bg), CHROME[light ? 'light' : 'dark'], 2),
          chromeDoc ? chromeDoc.bg : 'missing');
        check('theme(' + label + '): Page Backdrop computed 背景色到达选定主题',
          !!backdropDoc && rgbNear(parseRgb(backdropDoc.bg), SURFACE[light ? 'light' : 'dark'], 2),
          backdropDoc ? backdropDoc.bg : 'missing');
      };

      const captureAndCheck = async (label, light, mode, geometry) => {
        const m = await captureThemeMetrics(ctx, label, geometry, mode);
        check('theme(' + label + '): Quartz 截屏与像素分析成功', !!(m && m.ok && m.result && m.result.ok),
          m && m.error ? m.error : JSON.stringify(m && m.result));
        if (!m || !m.ok || !m.result) return;
        const r = m.result;
        const chrome = CHROME[light ? 'light' : 'dark'];
        const surface = SURFACE[light ? 'light' : 'dark'];
        check('theme(' + label + '): Chrome gap 像素到达 ' + (light ? 'light' : 'dark') + ' 主题色',
          rgbNear(r.gap_mean, chrome, 4) && Number(r.gap_std) <= 3,
          JSON.stringify({ gap_mean: r.gap_mean, gap_std: r.gap_std, expected: chrome }));
        if (mode === 'active') {
          check('theme(' + label + '): 活动 fixture 内容像素仍为页面底色（未被主题重载/空白化）',
            rgbNear(r.center, [17, 48, 78], 5),
            JSON.stringify({ center: r.center, expected: [17, 48, 78] }));
          check('theme(' + label + '): 页面圆角外四角像素为 Chrome 主题色且无洋红泄漏',
            Array.isArray(r.corners) && r.corners.length === 4 &&
            r.corners.every((c) => rgbNear(c, chrome, 5) && !isMagenta(c)),
            JSON.stringify({ corners: r.corners, expected: chrome }));
        } else {
          check('theme(' + label + '): Page Backdrop 表面像素到达 ' + (light ? 'light' : 'dark') + ' 主题色',
            rgbNear(r.center, surface, 4),
            JSON.stringify({ center: r.center, expected: surface }));
        }
      };

      // Normalize to light first (the machine's system theme may be dark).
      check('theme: 通过生产主题按钮切到 light 基线', await setTheme(true));
      let geo = unwrap(await browser.call('ui.window_bounds', {}));
      await verifyDocs('light-1', true, true);
      await captureAndCheck('light-1', true, 'active', geo);

      let midResult = null;
      const toDark = await setTheme(false, async () => {
        const g = unwrap(await browser.call('ui.window_bounds', {}));
        midResult = await captureThemeMetrics(ctx, 'mid-light-to-dark', g, 'active');
      });
      check('theme: 生产主题按钮 light→dark 状态更新', toDark);
      check('theme: 切换过程中 Chrome gap/圆角未出现 fixture 洋红像素',
        !!(midResult && midResult.ok && midResult.result) &&
        !isMagenta(midResult.result.gap_mean) &&
        Array.isArray(midResult.result.corners) &&
        midResult.result.corners.every((c) => !isMagenta(c)),
        midResult ? JSON.stringify(midResult.result) : 'no mid snapshot');
      geo = unwrap(await browser.call('ui.window_bounds', {}));
      await verifyDocs('dark', false, false);
      await captureAndCheck('dark', false, 'active', geo);

      check('theme: 生产主题按钮 dark→light 状态更新', await setTheme(true));
      geo = unwrap(await browser.call('ui.window_bounds', {}));
      await verifyDocs('light-2', true, false);
      await captureAndCheck('light-2', true, 'active', geo);

      // Page Backdrop is covered by the opaque fixture; close the fixture tab
      // to sample its visible surface pixels under both themes.
      const closed = unwrap(await browser.call('ui.close_tab', { tab }));
      check('theme: 关闭 fixture 后 Page Backdrop 仍 attached 可见',
        !!(closed && closed.ok), JSON.stringify(closed));
      await sleep(700);
      geo = unwrap(await browser.call('ui.window_bounds', {}));
      check('theme: 关闭 fixture 后视图栈仍含可见 Page Backdrop',
        !!(geo.backdrop && geo.backdrop.attached) &&
        (geo.viewStack || []).some((v) => v.role === 'page-backdrop' && v.visible),
        JSON.stringify(geo.backdrop));
      await captureAndCheck('backdrop-light-1', true, 'backdrop', geo);

      check('theme: Backdrop 阶段 light→dark 状态更新', await setTheme(false));
      await verifyDocs('backdrop-dark', false, false);
      geo = unwrap(await browser.call('ui.window_bounds', {}));
      await captureAndCheck('backdrop-dark', false, 'backdrop', geo);

      check('theme: Backdrop 阶段 dark→light 状态更新', await setTheme(true));
      await verifyDocs('backdrop-light-2', true, false);
      geo = unwrap(await browser.call('ui.window_bounds', {}));
      await captureAndCheck('backdrop-light-2', true, 'backdrop', geo);
    } else {
      console.log('[SKIP] 主题像素回归：缺少 Quartz/numpy/Pillow Python 环境。');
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
