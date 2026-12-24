const { app, BrowserWindow } = require('electron');
const http = require('http');
app.whenReady().then(async () => {
  const server = http.createServer((req, res) => { res.writeHead(200, {'content-type':'text/plain','cache-control':'no-store'}); res.end('ok'); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const win = new BrowserWindow({ show:false, webPreferences:{} });
  await win.loadURL(`http://127.0.0.1:${server.address().port}/page`);
  const dbg = win.webContents.debugger; dbg.attach('1.1');
  let ids = []; dbg.on('message', (e, m, p) => { if (m === 'Network.requestWillBeSent') ids.push(p.requestId + ' ' + p.request.url.split('/').pop()); });
  const params = { maxPostDataSize: 1048576, maxTotalBufferSize: 32*1024*1024, maxResourceBufferSize: 8*1024*1024, enableDurableMessages: true };
  await dbg.sendCommand('Network.enable', params);
  const burst = (n) => win.webContents.executeJavaScript(`(async()=>{ for(let i=0;i<${n};i++){ const r=await fetch('/g1-'+i,{cache:'no-store'}); await r.text(); } return 1; })()`);
  await burst(3); await new Promise(r=>setTimeout(r,300));
  console.log('GEN1', JSON.stringify(ids)); ids = [];
  await dbg.sendCommand('Network.disable'); await dbg.sendCommand('Network.enable', params);
  await burst(3); await new Promise(r=>setTimeout(r,300));
  console.log('GEN2', JSON.stringify(ids));
  dbg.detach(); server.close(); app.quit();
}).catch(e => { console.error('FATAL', e); app.exit(1); });
