// main/computer_use.js — BFace's own macOS computer-use channel.
//
// The actual desktop primitives live in the small Swift helper (AXUIElement +
// Quartz). This file only owns one helper process per Web AI session and speaks
// its JSON-lines protocol. It deliberately does not speak MCP: the injected
// Web AI is our own client, so the simplest complete boundary is enough.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const REQUEST_TIMEOUT_MS = 30000;
const STDERR_TAIL = 2000;

export function resolveComputerHelperPath(env = process.env, platform = process.platform, resourcesPath = process.resourcesPath) {
  if (env.AI_BROWSER_COMPUTER_HELPER) return env.AI_BROWSER_COMPUTER_HELPER;
  if (platform !== 'darwin') return '';
  const candidates = [
    resourcesPath ? path.join(resourcesPath, 'computer-use-helper') : '',
    path.join(ROOT, 'build', 'computer-use-helper'),
  ];
  for (const candidate of candidates) {
    try { if (candidate && fs.statSync(candidate).isFile()) return candidate; } catch (_) { /* try next */ }
  }
  return '';
}

function unavailable(message) {
  return {
    ok: false,
    error: 'computer_use_unavailable',
    message: String(message || '').slice(0, 500),
    hint: '电脑操作目前只带 macOS 原生助手；源码运行时先执行 npm run build:computer。',
  };
}

/**
 * One tab's CUA process. Tree refs live inside this process, so closing it is
 * also the reset operation: the next call starts from a clean application
 * state with no stale AXUIElement handles.
 */
export function createComputerUseSession(options = {}) {
  const helperPath = options.helperPath || resolveComputerHelperPath(options.env, options.platform, options.resourcesPath);
  let child = null;
  let nextId = 0;
  let stdoutTail = '';
  let stderrTail = '';
  let closed = false;
  const pending = new Map();

  function failPending(error, message = '') {
    const result = error === 'computer_use_unavailable'
      ? unavailable(message)
      : { ok: false, error, ...(message ? { message: String(message).slice(0, 500) } : {}) };
    for (const request of pending.values()) {
      clearTimeout(request.timer);
      request.resolve(result);
    }
    pending.clear();
  }

  function onLine(line) {
    if (!line.trim()) return;
    let message;
    try { message = JSON.parse(line); } catch (_) {
      stdoutTail = (stdoutTail + line + '\n').slice(-STDERR_TAIL);
      return;
    }
    const request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id);
    clearTimeout(request.timer);
    if (message.ok === true && message.result && typeof message.result === 'object') {
      request.resolve({ ok: true, ...message.result });
    } else {
      request.resolve({
        ok: false,
        error: message.error || 'computer_error',
        ...(message.message ? { message: message.message } : {}),
        ...(message.hint ? { hint: message.hint } : {}),
        ...(message.code !== undefined ? { code: message.code } : {}),
      });
    }
  }

  function ensureChild() {
    if (closed) throw new Error('computer session closed');
    if (child && child.exitCode === null && !child.killed) return child;
    if (!helperPath) throw new Error('macOS computer-use helper not built');
    if (!fs.existsSync(helperPath)) throw new Error('macOS computer-use helper not found: ' + helperPath);
    child = spawn(helperPath, [], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: process.env,
      windowsHide: true,
    });
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    let lineBuffer = '';
    child.stdout.on('data', (chunk) => {
      lineBuffer += chunk;
      let at;
      while ((at = lineBuffer.indexOf('\n')) >= 0) {
        onLine(lineBuffer.slice(0, at));
        lineBuffer = lineBuffer.slice(at + 1);
      }
    });
    child.stderr.on('data', (chunk) => { stderrTail = (stderrTail + chunk).slice(-STDERR_TAIL); });
    child.stdin.on('error', (error) => {
      if (child) child = null;
      failPending('computer_use_unavailable', 'computer helper stdin: ' + error.message);
    });
    child.on('error', (error) => {
      if (child) child = null;
      failPending('computer_use_unavailable', error.message);
    });
    child.on('exit', (code, signal) => {
      child = null;
      if (!closed) {
        failPending('computer_helper_exited', `macOS computer-use helper exited (${code ?? signal ?? 'unknown'}) ${stderrTail.slice(-300)}`);
      }
    });
    return child;
  }

  function call(payload) {
    if (closed) return Promise.resolve(unavailable('computer session closed'));
    let proc;
    try { proc = ensureChild(); } catch (e) { return Promise.resolve(unavailable(e.message)); }
    const id = ++nextId;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        // A stuck helper is a dead session: kill it so the next call starts a
        // fresh AXUIElement table instead of queueing behind an old request.
        if (child) {
          try { child.kill(); } catch (_) { /* 可能已经退出 */ }
          child = null;
        }
        resolve({ ok: false, error: 'computer_timeout', message: '电脑操作助手超过 30 秒没有返回；可以重试或先重新读取 tree。' });
      }, REQUEST_TIMEOUT_MS);
      pending.set(id, { resolve, timer });
      try {
        proc.stdin.write(JSON.stringify({ ...payload, id }) + '\n');
      } catch (e) {
        pending.delete(id);
        clearTimeout(timer);
        resolve(unavailable(e.message));
      }
    });
  }

  function close() {
    if (closed) return;
    closed = true;
    failPending('computer_session_closed', '');
    if (child) {
      try { child.stdin.end(); } catch (_) {}
      try { child.kill(); } catch (_) {}
      child = null;
    }
  }

  return {
    call,
    close,
    get alive() { return !!child && !closed; },
  };
}
