// Same-WebContents host migration stress probe. Local fixture only.
const { app, BrowserWindow, BaseWindow, WebContentsView } = require('electron');
const http = require('node:http');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const timed = (promise, label, ms = 5000) => {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(label + ' timeout')), ms); }),
  ]).finally(() => clearTimeout(timer));
};
const log = (name, value) => console.log(name + ' ' + JSON.stringify(value || {}));

const server = http.createServer((req, res) => {
  const page = Number(new URL(req.url, 'http://127.0.0.1').searchParams.get('page') || 0);
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end(
    '<!doctype html><meta charset="utf-8"><style>body{margin:0;min-height:2200px;background:#123;color:white}button,input{margin:20px;padding:10px}</style>' +
    '<h1>PAGE-' + page + '</h1><button id="button">click</button><input id="input">' +
    '<script>' +
    'window.__state={page:' + page + ',marker:Math.random(),ticks:0,rafs:0,clicks:0,keys:[],wsMessages:[],wsOpen:false,wsClosed:false};' +
    'setInterval(()=>{window.__state.ticks++;document.body.dataset.tick=String(window.__state.ticks)},50);' +
    'function frame(){window.__state.rafs++;requestAnimationFrame(frame)}requestAnimationFrame(frame);' +
    'document.getElementById("button").addEventListener("click",()=>window.__state.clicks++);' +
    'document.addEventListener("keydown",e=>window.__state.keys.push(e.key));' +
    'document.getElementById("input").value="initial-' + page + '";' +
    'localStorage.setItem("page-' + page + '","local-' + page + '");' +
    'sessionStorage.setItem("page-' + page + '","session-' + page + '");' +
    'document.cookie="page_' + page + '=cookie_' + page + '; path=/; SameSite=Lax";' +
    'history.pushState({page:' + page + '},"","?page=' + page + '&phase=ready");window.scrollTo(0,123);' +
    'const ws=new WebSocket("ws://"+location.host+"/ws");' +
    'ws.onopen=()=>window.__state.wsOpen=true;' +
    'ws.onmessage=e=>window.__state.wsMessages.push(e.data);' +
    'ws.onclose=()=>window.__state.wsClosed=true;' +
    '</script>'
  );
});
const wss = new WebSocket.Server({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  wss.handleUpgrade(req, socket, head, ws => {
    wss.emit('connection', ws, req);
    ws.send('connected');
  });
});

app.on('window-all-closed', event => event.preventDefault());
app.whenReady().then(async () => {
  let main;
  let background;
  const pages = [];
  const failures = [];
  let exitCode = 0;
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const origin = 'http://127.0.0.1:' + server.address().port;
    main = new BrowserWindow({ width: 1000, height: 760, show: true });
    background = new BaseWindow({ width: 1000, height: 760, show: false });

    for (let page = 0; page < 3; page++) {
      const view = new WebContentsView({ webPreferences: { contextIsolation: true, nodeIntegration: false } });
      view.setBounds({ x: 0, y: 0, width: 980, height: 700 });
      background.contentView.addChildView(view);
      const wc = view.webContents;
      wc.setBackgroundThrottling(false);
      const loaded = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('load timeout page ' + page)), 10000);
        wc.once('did-finish-load', () => { clearTimeout(timer); resolve(); });
        wc.once('did-fail-load', (_e, code, description) => {
          clearTimeout(timer); reject(new Error('load failed ' + code + ' ' + description));
        });
      });
      await wc.loadURL(origin + '/?page=' + page);
      await timed(loaded, 'load_' + page, 11000);
      await timed(wc.executeJavaScript('new Promise(resolve=>{const t=setInterval(()=>{if(window.__state.wsOpen){clearInterval(t);resolve(true)}},10)})'), 'ws_ready_' + page);
      wc.debugger.attach('1.3');
      await timed(wc.debugger.sendCommand('Runtime.enable'), 'cdp_enable_' + page);
      const initial = await timed(wc.executeJavaScript('({marker:__state.marker,rafs:__state.rafs})'), 'initial_' + page);
      pages.push({ page, view, wc, id: wc.id, marker: initial.marker, navs: 0 });
      wc.on('did-start-navigation', () => { pages[page].navs++; });
      log('PAGE_READY', { page, webContentsId: wc.id, initial });
    }

    let active = pages[0];
    background.contentView.removeChildView(active.view);
    main.contentView.addChildView(active.view);
    active.view.setBounds({ x: 10, y: 60, width: 960, height: 680 });
    active.view.setVisible(true);
    const focusBefore = BrowserWindow.getFocusedWindow() === main;
    const started = Date.now();

    for (let i = 0; i < 100; i++) {
      const next = pages[(i + 1) % pages.length];
      background.contentView.removeChildView(next.view);
      main.contentView.addChildView(next.view);
      next.view.setBounds({ x: 10, y: 60, width: 960, height: 680 });
      next.view.setVisible(true);
      main.contentView.removeChildView(active.view);
      background.contentView.addChildView(active.view);
      active.view.setBounds({ x: 0, y: 0, width: 980, height: 700 });
      // Child must remain visible in the hidden host for native input delivery.
      active.view.setVisible(true);
      active = next;
      if ((i + 1) % 10 === 0) log('MIGRATION_PROGRESS', { switches: i + 1, elapsedMs: Date.now() - started });
    }

    const switchMs = Date.now() - started;
    const rafBeforeIdle = new Map();
    for (const page of pages) rafBeforeIdle.set(page.page, await page.wc.executeJavaScript('__state.rafs'));
    await sleep(1200);
    const stateChecks = [];
    for (const page of pages) {
      const state = await timed(page.wc.executeJavaScript(
        '({page:__state.page,marker:__state.marker,ticks:__state.ticks,rafs:__state.rafs,' +
        'local:localStorage.getItem("page-' + page.page + '"),' +
        'session:sessionStorage.getItem("page-' + page.page + '"),cookie:document.cookie,' +
        'historyPage:history.state&&history.state.page,scrollY:scrollY,' +
        'input:document.getElementById("input").value,visibility:document.visibilityState,' +
        'wsOpen:__state.wsOpen,wsClosed:__state.wsClosed})'
      ), 'state_' + page.page);
      const cdp = await timed(page.wc.debugger.sendCommand('Runtime.evaluate', {
        expression: '__state.marker', returnByValue: true,
      }), 'cdp_state_' + page.page);
      const host = background.contentView.children.includes(page.view)
        ? 'background' : main.contentView.children.includes(page.view) ? 'main' : 'unknown';
      const result = {
        page: page.page, host, webContentsId: page.wc.id,
        sameId: page.wc.id === page.id,
        markerPreserved: state.marker === page.marker,
        cdpSessionPreserved: !!(cdp.result && cdp.result.value === page.marker),
        noNavigation: page.navs === 0,
        rafDeltaAfterIdle: state.rafs - rafBeforeIdle.get(page.page),
        state,
      };
      stateChecks.push(result);
      if (!result.sameId || !result.markerPreserved || !result.cdpSessionPreserved
          || !result.noNavigation || state.local !== 'local-' + page.page
          || state.session !== 'session-' + page.page || state.historyPage !== page.page
          || state.input !== 'initial-' + page.page || state.scrollY !== 123
          || !state.cookie.includes('page_' + page.page + '=cookie_' + page.page)
          || !state.wsOpen || state.wsClosed) failures.push(result);
    }
    log('STATE_CHECKS', stateChecks);

    wss.clients.forEach(client => { if (client.readyState === WebSocket.OPEN) client.send('after-migration'); });
    await sleep(150);
    const wsChecks = [];
    for (const page of pages) {
      const ws = await timed(page.wc.executeJavaScript('({messages:__state.wsMessages,open:__state.wsOpen,closed:__state.wsClosed})'), 'ws_check_' + page.page);
      wsChecks.push({ page: page.page, ...ws });
      if (!ws.open || ws.closed || !ws.messages.includes('after-migration')) failures.push(wsChecks[wsChecks.length - 1]);
    }
    log('WEBSOCKET_CHECKS', wsChecks);

    const hidden = pages.find(page => page !== active);
    const image = await timed(hidden.wc.capturePage(undefined, { stayHidden: true }), 'capture_hidden');
    const screenshot = { empty: image.isEmpty(), bytes: image.toPNG().length, size: image.getSize() };
    if (screenshot.empty || screenshot.bytes <= 0) failures.push({ screenshot });
    log('HIDDEN_CAPTURE', screenshot);
    const cdpShot = await timed(hidden.wc.debugger.sendCommand('Page.captureScreenshot', { format: 'png', fromSurface: true }), 'cdp_screenshot_hidden');
    log('HIDDEN_CDP_CAPTURE', { bytes: Buffer.from(cdpShot.data, 'base64').length });

    await timed(hidden.wc.executeJavaScript('document.getElementById("input").focus()'), 'focus_hidden');
    hidden.wc.focus();
    hidden.wc.sendInputEvent({ type: 'keyDown', keyCode: 'q' });
    hidden.wc.sendInputEvent({ type: 'char', keyCode: 'q' });
    hidden.wc.sendInputEvent({ type: 'keyUp', keyCode: 'q' });
    await sleep(100);
    const keyboard = await timed(hidden.wc.executeJavaScript('({keys:__state.keys,value:document.getElementById("input").value})'), 'keyboard_readback');
    if (!keyboard.keys.includes('q') || !keyboard.value.endsWith('q')) failures.push({ keyboard });
    log('HIDDEN_KEYBOARD', keyboard);

    for (const event of [
      { type: 'keyDown', key: 'r', code: 'KeyR', windowsVirtualKeyCode: 82, nativeVirtualKeyCode: 82 },
      { type: 'char', text: 'r', unmodifiedText: 'r' },
      { type: 'keyUp', key: 'r', code: 'KeyR', windowsVirtualKeyCode: 82, nativeVirtualKeyCode: 82 },
    ]) await timed(hidden.wc.debugger.sendCommand('Input.dispatchKeyEvent', event), 'cdp_input');
    await sleep(50);
    const cdpInput = await timed(hidden.wc.executeJavaScript('({keys:__state.keys,value:document.getElementById("input").value})'), 'cdp_input_readback');
    if (!cdpInput.keys.includes('r') || !cdpInput.value.endsWith('qr')) failures.push({ cdpInput });
    log('HIDDEN_CDP_INPUT', cdpInput);

    const rect = await timed(hidden.wc.executeJavaScript('(()=>{const r=document.getElementById("button").getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()'), 'button_rect');
    hidden.wc.sendInputEvent({ type: 'mouseMove', x: rect.x, y: rect.y });
    hidden.wc.sendInputEvent({ type: 'mouseDown', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
    hidden.wc.sendInputEvent({ type: 'mouseUp', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
    await sleep(100);
    const clicks = await timed(hidden.wc.executeJavaScript('__state.clicks'), 'mouse_readback');
    if (clicks !== 1) failures.push({ clicks });
    log('HIDDEN_MOUSE', { clicks });

    const focusAfter = BrowserWindow.getFocusedWindow() === main;
    const report = {
      switches: 100, switchMs, failures,
      focusBefore, focusAfter, backgroundVisible: background.isVisible(),
      activePage: active.page, mainChildCount: main.contentView.children.length,
      backgroundChildCount: background.contentView.children.length,
      stateChecks, wsChecks, screenshot, keyboard, cdpInput, mouseClicks: clicks,
      note: 'rAF in a hidden host is measured separately; this probe checks identity and input continuity.',
    };
    log('STRESS_RESULT', report);
    assert.equal(failures.length, 0, 'reparent invariants failed');
    assert.equal(focusAfter, true, 'background input stole foreground window focus');
  } catch (error) {
    log('STRESS_FAILED', { message: error.message, stack: error.stack });
    exitCode = 1;
  } finally {
    for (const page of pages) {
      try { if (page.wc.debugger.isAttached()) page.wc.debugger.detach(); } catch (_) {}
      try { if (!page.wc.isDestroyed()) page.wc.close({ waitForBeforeUnload: false }); } catch (_) {}
    }
    try { if (background && !background.isDestroyed()) background.destroy(); } catch (_) {}
    try { if (main && !main.isDestroyed()) main.destroy(); } catch (_) {}
    try { server.close(); } catch (_) {}
    try { wss.close(); } catch (_) {}
    app.exit(exitCode);
  }
}).catch(error => {
  console.error('STRESS_FAILED', error.stack || error);
  app.exit(1);
});
