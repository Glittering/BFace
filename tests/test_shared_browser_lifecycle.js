import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startWSServer } from '../src/main/ws_server.js';
import { makePageManager } from './_page_manager_stub.js';
import runtimeIdentity from '../src/shared/runtime_identity.cjs';
import { config } from '../src/shared/config.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const BIN = fileURLToPath(new URL('../bin/bface.cjs', import.meta.url));

function runCli(args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [BIN, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

function open(port) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

let nextId = 1;
function rpc(ws, method, params = {}) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('rpc timeout: ' + method)), 3000);
    const onMessage = (raw) => {
      const msg = JSON.parse(String(raw));
      if (msg.id !== id) return;
      clearTimeout(timer);
      ws.off('message', onMessage);
      resolve(msg);
    };
    ws.on('message', onMessage);
    ws.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
  });
}

const expectation = runtimeIdentity.makeRuntimeExpectation(
  runtimeIdentity.getRuntimeIdentity({ userDataDir: config.userDataDir })
);

describe('shared browser lifecycle ownership', () => {
  let server;
  let ws;
  const quits = [];

  afterEach(() => {
    try { ws?.terminate(); } catch {}
    try { server?.close(); } catch {}
    ws = null;
    server = null;
    quits.length = 0;
  });

  async function start() {
    server = startWSServer(makePageManager(), 0, () => quits.push(Date.now()));
    await server.ready;
    ws = await open(server.port);
  }

  it('denies ui.quit to an attached agent so one session cannot end the shared browser', async () => {
    await start();
    const hello = await rpc(ws, 'ui.hello', {
      label: 'Agent A', key: 'agent-a', scope: 'agent-a', runtime_expectation: expectation,
    });
    expect(hello.result.ok).toBe(true);

    const res = await rpc(ws, 'ui.quit', {});
    expect(res.error).toMatchObject({
      code: -32003,
      data: { reason: 'shared-browser-lifecycle' },
    });
    await sleep(350); // quit is deferred by 200ms when allowed
    expect(quits).toEqual([]);
  });

  it('keeps bare legacy/debug WS clients able to quit (e2e cleanup path)', async () => {
    await start();
    const res = await rpc(ws, 'ui.quit', {});
    expect(res.result).toEqual({ ok: true });
    for (let i = 0; i < 20 && !quits.length; i += 1) await sleep(50);
    expect(quits).toHaveLength(1);
  });

  it('bface stop is the operator door; bface call ui.quit is refused', async () => {
    server = startWSServer(makePageManager(), 0, () => quits.push(Date.now()));
    await server.ready;

    const refused = await runCli(['call', 'ui.quit', '--port', String(server.port), '--no-start']);
    expect(refused.code).toBe(1);
    expect(refused.stderr).toMatch(/shared browser lifecycle is operator-only/);
    expect(quits).toEqual([]);

    const stopped = await runCli(['stop', '--port', String(server.port)]);
    expect(stopped.code).toBe(0);
    expect(JSON.parse(stopped.stdout)).toMatchObject({ stopped: true, port: server.port });
    for (let i = 0; i < 20 && !quits.length; i += 1) await sleep(50);
    expect(quits).toHaveLength(1);
  });
});
