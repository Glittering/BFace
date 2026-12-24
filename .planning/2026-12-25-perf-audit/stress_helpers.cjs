#!/usr/bin/env node
'use strict';
// Shared helpers for the isolated Aliyun stress run. Nothing here touches the
// user's BFace: runtime.port is 9371 and the identity is checked by callers.
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..', '..');
const WebSocket = require(path.join(ROOT, 'node_modules/ws'));
const runtime = JSON.parse(fs.readFileSync(path.join(__dirname, 'runtime.json'), 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + url);
  return r.json();
}

async function attachInspector(port = runtime.inspectPort) {
  let target = null;
  const t0 = Date.now();
  while (Date.now() - t0 < 15000 && !target) {
    try {
      const list = await getJson(`http://127.0.0.1:${port}/json/list`);
      target = Array.isArray(list) ? list.find((x) => x && x.webSocketDebuggerUrl) : null;
    } catch {}
    if (!target) await sleep(200);
  }
  if (!target) throw new Error('Node inspector did not become available');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let seq = 0;
  const pending = new Map();
  await new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
  ws.on('message', (buf) => {
    let msg;
    try { msg = JSON.parse(buf.toString()); } catch { return; }
    if (!msg.id || !pending.has(msg.id)) return;
    const p = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) return p.reject(new Error(JSON.stringify(msg.error)));
    const ex = msg.result && msg.result.exceptionDetails;
    if (ex) return p.reject(new Error((ex.exception && ex.exception.description) || ex.text || 'Runtime.evaluate exception'));
    p.resolve(msg.result && msg.result.result ? msg.result.result.value : undefined);
  });
  ws.on('close', () => {
    for (const p of pending.values()) p.reject(new Error('inspector closed'));
    pending.clear();
  });
  return {
    evaluate(expression) {
      return new Promise((resolve, reject) => {
        const id = ++seq;
        pending.set(id, {
          resolve,
          reject: (e) => reject(new Error('inspector: ' + e.message)),
        });
        ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: {
          expression, awaitPromise: true, returnByValue: true, includeCommandLineAPI: false,
        } }));
      });
    },
    close() { try { ws.close(); } catch {} },
  };
}

function pmEval(inspector, body) {
  return inspector.evaluate(
    `(async () => { const req = process.getBuiltinModule('module').createRequire(${JSON.stringify(path.join(ROOT, 'package.json'))}); ` +
    `const mod = req(${JSON.stringify(path.join(ROOT, 'src/main/page_manager.js'))}); ` +
    `const pm = mod.PageManager._instance; if (!pm) throw new Error('PageManager._instance missing'); ` +
    body + ' })()'
  );
}

function sanitizeUrl(raw) {
  try {
    const u = new URL(raw);
    return u.origin + u.pathname;
  } catch { return String(raw || '').split('?')[0].slice(0, 140); }
}

function summarizeMetrics(appMetrics) {
  return appMetrics.map((p) => ({
    pid: p.pid,
    type: p.type,
    name: p.name,
    serviceName: p.serviceName,
    workingSetMB: p.memory ? Math.round((p.memory.workingSetSize || 0) / 1024) : null,
    peakWorkingSetMB: p.memory ? Math.round((p.memory.peakWorkingSetSize || 0) / 1024) : null,
    privateMB: p.memory && p.memory.privateBytes != null ? Math.round(p.memory.privateBytes / 1024) : null,
    cpu: p.cpu ? Number(p.cpu.percentCPUUsage.toFixed(1)) : null,
    sandboxed: p.sandboxed,
  }));
}

module.exports = {
  ROOT, runtime, sleep, getJson, attachInspector, pmEval, sanitizeUrl, summarizeMetrics,
};
