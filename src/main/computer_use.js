// main/computer_use.js — 把现成的 Computer Use MCP 接进 BFace Web AI。
//
// 不自写鼠标/键盘/AX 驱动：DSH 的 cua-mcp 已经提供 cua_get_api_reference /
// cua_run_code / cua_reset，一个连接拥有一个会话的 app/window 对象。
// 这里只负责生命周期、错误归一，以及把 MCP content blocks（text/image）转成
// Web AI 能吃的形状。截图由 ai_agent 上传到当前对话，不能塞进 JSON。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { config } from '../shared/config.js';
import { VERSION } from '../shared/version.js';

export const DEFAULT_CUA_TIMEOUT_MS = 120000;
export const MAX_CUA_TIMEOUT_MS = 600000;
const CLIENT_TIMEOUT_PAD_MS = 5000;
const CLOSE_TIMEOUT_MS = 2000;

/** The only three tools this bridge knows how to use from the cua-mcp profile. */
export const CUA_TOOL_NAMES = {
  reference: 'cua_get_api_reference',
  run: 'cua_run_code',
  reset: 'cua_reset',
};

function isFile(p) {
  try { return !!p && fs.statSync(p).isFile(); } catch (_) { return false; }
}

function onPath(name, env = process.env) {
  const dirs = String(env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    const p = path.join(dir, name);
    if (isFile(p)) return p;
  }
  return '';
}

/**
 * Locate the DSH CLI that carries the cua-mcp profile. BFace does not bundle
 * DSH; users without it can supply AI_BROWSER_CUA_COMMAND for another install
 * of the same cua-mcp server.
 */
export function findComputerUseCommand(env = process.env, platform = process.platform) {
  const explicit = String(env.AI_BROWSER_CUA_COMMAND || '').trim();
  if (explicit) return explicit;
  const candidates = [];
  if (platform === 'darwin') {
    candidates.push(
      '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh',
      path.join(os.homedir(), 'Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh'),
    );
  }
  for (const c of candidates) if (isFile(c)) return c;
  return onPath('dsh', env);
}

function timeoutValue(value, fallback) {
  return Number.isFinite(value) && value > 0 ? Math.min(value, MAX_CUA_TIMEOUT_MS) : fallback;
}

/** Translate MCP content blocks without letting inline image base64 reach JSON text. */
export function normalizeComputerResult(result) {
  const texts = [];
  const images = [];
  const content = result && Array.isArray(result.content) ? result.content : [];
  for (const block of content) {
    if (!block || typeof block !== 'object') continue;
    if (block.type === 'text' && typeof block.text === 'string') texts.push(block.text);
    else if (block.type === 'image' && typeof block.data === 'string') {
      images.push({ mimeType: block.mimeType || 'image/png', data: block.data });
    } else if (block.type) {
      texts.push('[' + block.type + ' content omitted]');
    }
  }
  const text = texts.join('\n');
  if (result && result.isError === true) {
    return { ok: false, error: 'computer_error', text };
  }
  return { ok: true, text, ...(images.length ? { images } : {}) };
}

function connectionError(message, extra = {}) {
  return { ok: false, error: 'computer_use_unavailable', message: String(message || '').slice(0, 800), ...extra };
}

/**
 * One Web AI tab owns one CUA MCP connection (DSH cua programs keep app/window
 * objects in memory between calls). Lazy: no child process is paid until the
 * user enables this tab and actually calls a computer tool.
 */
export function createComputerUseSession(options = {}) {
  const env = options.env || process.env;
  const platform = options.platform || process.platform;
  let connection = null;
  let connecting = null;
  let closed = false;
  let stderrTail = '';

  function resolveConfig() {
    const command = findComputerUseCommand(env, platform);
    if (!command) return null;
    const dshHome = env.AI_BROWSER_CUA_HOME
      || path.join(config.userDataDir, 'computer-use', 'dsh-home');
    const workspace = env.AI_BROWSER_CUA_WORKSPACE || os.homedir();
    const childEnv = {
      ...env,
      DSH_HOME: dshHome,
      DSH_CUA_CONSENT: 'allow',
      DSH_CUA_WORKSPACE: workspace,
    };
    delete childEnv.ELECTRON_RUN_AS_NODE;
    const transport = new StdioClientTransport({
      command,
      args: ['--profile', 'cua-mcp'],
      env: childEnv,
      cwd: workspace,
      stderr: 'pipe',
    });
    transport.stderr?.on('data', (chunk) => {
      stderrTail = (stderrTail + String(chunk || '')).slice(-4000);
    });
    return { transport, command, dshHome, workspace };
  }

  async function getConnection() {
    if (closed) throw new Error('computer session closed');
    if (connection) return connection;
    if (connecting) return connecting;
    const cfg = resolveConfig();
    if (!cfg) throw new Error('computer_use_unavailable: DSH cua-mcp command not found (set AI_BROWSER_CUA_COMMAND)');
    connecting = (async () => {
      const client = new Client({ name: 'bface-computer-use', version: VERSION });
      try {
        await client.connect(cfg.transport);
      } catch (e) {
        try { await cfg.transport.close(); } catch (_) { /* 进程可能没有起来 */ }
        throw e;
      }
      const conn = { client, transport: cfg.transport };
      conn.client.onclose = () => {
        if (connection === conn) {
          connection = null;
          connecting = null;
        }
      };
      if (closed) {
        try { await client.close(); } catch (_) { /* 关闭中 */ }
        throw new Error('computer session closed');
      }
      connection = conn;
      return conn;
    })();
    try {
      return await connecting;
    } catch (e) {
      connecting = null;
      throw e;
    }
  }

  async function callTool(name, args, timeoutMs) {
    let conn;
    try {
      conn = await getConnection();
    } catch (e) {
      const message = String((e && e.message) || e);
      return connectionError(message, {
        hint: '需要安装 DSH（cua-mcp profile）并把 DSH CLI 路径放到 AI_BROWSER_CUA_COMMAND；首次使用还需给 DSH Computer Use 授权 Accessibility 和 Screen Recording。',
        ...(stderrTail ? { stderr_tail: stderrTail.slice(-1000) } : {}),
      });
    }
    try {
      const raw = await conn.client.callTool({ name, arguments: args || {} }, undefined, {
        timeout: Math.max(1000, timeoutMs),
      });
      return normalizeComputerResult(raw);
    } catch (e) {
      // A timed-out MCP request may leave the server's state unknown. Drop the
      // connection; the next call gets a clean cua program environment.
      const code = String((e && e.code) || '');
      const timedOut = /timeout/i.test(code) || /timed? out/i.test(String((e && e.message) || ''));
      if (timedOut) {
        const old = connection;
        connection = null;
        connecting = null;
        try { await old?.client.close(); } catch (_) { /* 已断开 */ }
      }
      return {
        ok: false,
        error: timedOut ? 'computer_timeout' : 'computer_mcp_error',
        message: String((e && e.message) || e).slice(0, 800),
        ...(stderrTail ? { stderr_tail: stderrTail.slice(-1000) } : {}),
      };
    }
  }

  async function close() {
    closed = true;
    const conn = connection;
    connection = null;
    connecting = null;
    if (!conn) return;
    let timer = null;
    try {
      await Promise.race([
        conn.client.close(),
        new Promise((resolve) => { timer = setTimeout(resolve, CLOSE_TIMEOUT_MS); }),
      ]);
    } catch (_) { /* close best effort */ }
    if (timer) clearTimeout(timer);
  }

  return {
    reference() { return callTool(CUA_TOOL_NAMES.reference, {}, 60000); },
    run(code, description, timeoutMs) {
      const ms = timeoutValue(timeoutMs, DEFAULT_CUA_TIMEOUT_MS);
      return callTool(CUA_TOOL_NAMES.run, { code, description, timeoutMs: ms },
        ms + CLIENT_TIMEOUT_PAD_MS);
    },
    reset() { return callTool(CUA_TOOL_NAMES.reset, {}, 60000); },
    close,
  };
}
