const { app, BrowserWindow } = require('electron');
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 400, height: 300 });
  await win.loadURL('data:text/html,<h1>probe</h1>');
  const dbg = win.webContents.debugger;
  dbg.attach('1.1');
  const attempts = [
    { tag: 'caps+durable', p: { maxPostDataSize: 1048576, maxTotalBufferSize: 32*1024*1024, maxResourceBufferSize: 8*1024*1024, enableDurableMessages: true } },
    { tag: 'caps', p: { maxPostDataSize: 1048576, maxTotalBufferSize: 32*1024*1024, maxResourceBufferSize: 8*1024*1024 } },
    { tag: 'postdata-only', p: { maxPostDataSize: 1048576 } },
    { tag: 'bare', p: {} },
  ];
  for (const a of attempts) {
    try { const r = await dbg.sendCommand('Network.enable', a.p); console.log(a.tag, 'OK', JSON.stringify(r)); }
    catch (e) { console.log(a.tag, 'ERR', e.message); }
  }
  // One real request, then ask for its body
  await win.loadURL('data:text/html,<script>fetch("data:text/plain,abc").then(r=>r.text())</script>');
  await new Promise(r => setTimeout(r, 800));
  try { const r = await dbg.sendCommand('Runtime.evaluate', { expression: 'navigator.userAgent', returnByValue: true }); console.log('UA', r.result.value); } catch (e) { console.log('eval ERR', e.message); }
  dbg.detach();
  app.quit();
});
