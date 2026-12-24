// Minimal JSON-RPC client for the local BFace WebSocket server (port 9223).
// Usage: node bfws.mjs <method> '<json params>'
const WS_URL = process.env.BFACE_WS_URL || 'ws://127.0.0.1:9223';

export async function call(method, params = {}, timeoutMs = 60000) {
  const ws = new WebSocket(WS_URL);
  let id = 1;
  const result = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout: ' + method)), timeoutMs);
    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
    });
    ws.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(String(ev.data)); } catch { return; }
      if (msg.id !== id) return;
      clearTimeout(timer);
      if (msg.error) reject(new Error(JSON.stringify(msg.error)));
      else resolve(msg.result);
    });
    ws.addEventListener('error', (e) => { clearTimeout(timer); reject(new Error('ws error: ' + (e.message || e))); });
  });
  try { ws.close(); } catch {}
  return result;
}

export async function evaluate(tab, js) {
  const r = await call('ui.evaluate', { tab, js });
  if (r && r.error) throw new Error(JSON.stringify(r.error));
  return r;
}

if (process.argv[1] && process.argv[1].endsWith('bfws.mjs')) {
  const method = process.argv[2];
  const params = process.argv[3] ? JSON.parse(process.argv[3]) : {};
  try {
    const r = await call(method, params);
    console.log(JSON.stringify(r));
  } catch (e) {
    console.error(String(e && e.stack || e));
    process.exit(1);
  }
}
