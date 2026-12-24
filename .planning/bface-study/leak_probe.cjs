const { app, BrowserWindow } = require('electron');
const http = require('http');

app.commandLine.appendSwitch('js-flags', '--expose-gc');
app.whenReady().then(async () => {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/javascript', 'cache-control': 'no-store' });
    res.end('void 0;/*' + 'x'.repeat(32) + '*/');
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const win = new BrowserWindow({ show: false, width: 300, height: 200, webPreferences: { backgroundThrottling: false } });
  await win.loadURL(`http://127.0.0.1:${port}/page`);
  const wc = win.webContents;
  const dbg = wc.debugger;
  dbg.attach('1.1');
  await dbg.sendCommand('Network.enable', { maxPostDataSize: 1048576, maxTotalBufferSize: 32*1024*1024, maxResourceBufferSize: 8*1024*1024, enableDurableMessages: true });
  const mem = async (label) => {
    try { await wc.executeJavaScript('typeof gc === "function" ? gc() : 0'); } catch (e) {}
    await new Promise(r => setTimeout(r, 300));
    const pid = wc.getOSProcessId();
    const metric = app.getAppMetrics().find((x) => x.pid === pid) || {};
    const m = metric.memory || {};
    console.log(label, JSON.stringify(m), 'MB_private=', ((m.privateBytes || m.private || 0)/1024).toFixed(1));
  };
  const burst = async (n) => wc.executeJavaScript(`(async()=>{ for(let i=0;i<${n};i++){ const r=await fetch('/x?i='+Math.random(),{cache:'no-store'}); await r.arrayBuffer(); if(i%500===0) await new Promise(r=>setTimeout(r,0)); } return 'done'; })()`);
  await mem('baseline');
  await burst(10000); await mem('after-10k');
  await burst(40000); await mem('after-50k');
  await burst(50000); await mem('after-100k');
  await dbg.sendCommand('Network.disable');
  await dbg.sendCommand('Network.enable', { maxPostDataSize: 1048576, maxTotalBufferSize: 32*1024*1024, maxResourceBufferSize: 8*1024*1024, enableDurableMessages: true });
  await mem('after-disable-enable');
  await burst(10000); await mem('after-reset+10k');
  dbg.detach();
  server.close();
  app.quit();
}).catch(e => { console.error('FATAL', e); app.exit(1); });
