// main/system_shell.js — BFace 的本机 shell 通道。
//
// 一个原语，不包 open_app / click_screen 之类的桌面动作：OS 本来就有 shell，
// 命令的语法、管道、环境变量和后台进程都交给它，不在这里重新实现。
// 这里只负责三件必须由调用方进程做得对的事：超时后杀掉整棵进程树、限制回传
// 大小、如实返回退出码。它不解析或判断命令是否“安全”——那是用户的授权决定，
// 不是字符串分析能回答的。
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { TextDecoder } from 'node:util';
import { StringDecoder } from 'node:string_decoder';
// WHATWG TextDecoder lacks legacy Windows OEM pages (CP437/850/…); iconv-lite covers them all.
import iconv from 'iconv-lite';
import {
  DEFAULT_SHELL_TIMEOUT_MS,
  MAX_SHELL_TIMEOUT_MS,
  MAX_SHELL_COMMAND_LENGTH,
  MAX_SHELL_OUTPUT_BYTES,
  MAX_SHELL_SPOOL_BYTES,
} from '../shared/shell_limits.js';

export {
  DEFAULT_SHELL_TIMEOUT_MS,
  MAX_SHELL_TIMEOUT_MS,
  MAX_SHELL_COMMAND_LENGTH,
  MAX_SHELL_OUTPUT_BYTES,
  MAX_SHELL_SPOOL_BYTES,
};

const KILL_GRACE_MS = 500;
const EXIT_DRAIN_MS = 100;
const FORCE_SETTLE_MS = 300;
const UTF8_STRICT = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
let windowsConsoleCodePageCache;

/**
 * Decode one shell stream's bytes into JS text.
 *
 * Windows pipes have no encoding metadata. cmd builtins and many native tools
 * write the active console output code page (CP936 on Chinese Windows), while
 * Node and modern CLIs write UTF-8. The host must not assume either one.
 *
 * JSON/tool text is Unicode, so decode at this boundary:
 *   1. strict UTF-8 for the whole stream (fast path, preserves BOM and exact bytes);
 *   2. per line, strict UTF-8 again — one legacy line must not poison the rest;
 *   3. only a line that is not valid UTF-8 falls back to the Windows code page.
 *
 * Only the Windows caller passes a code page; POSIX output stays on its old
 * UTF-8 path. A truncated UTF-8 stream may end inside the last multibyte
 * character: if dropping that incomplete tail makes the line valid UTF-8, do
 * that instead of letting the legacy fallback turn the whole tail into mojibake.
 */
export function decodeShellOutput(buffer, { codePage = 0, truncated = false } = {}) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || '');
  if (!buf.length) return '';

  const cp = Number(codePage);
  let legacy = null;
  if (Number.isInteger(cp) && cp > 0 && cp !== 65001) {
    const label = cp === 54936 ? 'gb18030' : 'cp' + cp;
    if (iconv.encodingExists(label)) legacy = label;
  }
  if (!legacy) return buf.toString('utf8');

  const whole = decodeUtf8Strict(buf);
  if (whole !== null) return whole;

  const parts = [];
  let start = 0;
  for (let i = 0; i < buf.length; i += 1) {
    if (buf[i] === 0x0a) {
      parts.push(buf.subarray(start, i + 1));
      start = i + 1;
    }
  }
  if (start < buf.length) parts.push(buf.subarray(start));

  let out = '';
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    let text = decodeUtf8Strict(part);
    if (text === null && truncated && i === parts.length - 1) {
      const trimmed = trimIncompleteUtf8Tail(part);
      if (trimmed.length !== part.length) text = decodeUtf8Strict(trimmed);
    }
    out += text === null ? iconv.decode(part, legacy) : text;
  }
  return out;
}

function decodeUtf8Strict(buf) {
  try {
    return UTF8_STRICT.decode(buf);
  } catch (_) {
    return null;
  }
}

function trimIncompleteUtf8Tail(buf) {
  const lookback = Math.min(buf.length, 4);
  for (let back = 1; back <= lookback; back += 1) {
    const byte = buf[buf.length - back];
    if ((byte & 0xc0) === 0x80) continue;
    if (byte < 0xc0 || byte > 0xf4) return buf;
    const need = byte >= 0xf0 ? 4 : byte >= 0xe0 ? 3 : 2;
    return need > back ? buf.subarray(0, buf.length - back) : buf;
  }
  return buf;
}

/** Parse chcp's output, e.g. "Active code page: 936" / "活动代码页: 936". */
export function parseConsoleCodePage(output) {
  const matches = String(output || '').match(/\d{3,5}/g);
  if (!matches) return 0;
  const parsed = Number(matches[matches.length - 1]);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= 65001 ? parsed : 0;
}

/**
 * One-time probe of the active console output code page. cmd builtins encode
 * stdout with this page; a fresh hidden console starts at the system OEM code
 * page (936 on Chinese Windows). Any failure means "unknown" and keeps the old
 * UTF-8 behavior.
 */
function windowsConsoleCodePage() {
  if (windowsConsoleCodePageCache !== undefined) return windowsConsoleCodePageCache;
  windowsConsoleCodePageCache = 0;
  try {
    const shell = process.env.ComSpec || process.env.COMSPEC || 'cmd.exe';
    const probe = spawnSync(shell, ['/d', '/s', '/c', 'chcp'], {
      encoding: 'latin1',
      windowsHide: true,
      timeout: 2000,
    });
    if (probe && !probe.error) {
      const text = String(probe.stdout || '') + '\n' + String(probe.stderr || '');
      const parsed = parseConsoleCodePage(text);
      if (parsed) windowsConsoleCodePageCache = parsed;
    }
  } catch (_) { /* keep UTF-8 fallback */ }
  return windowsConsoleCodePageCache;
}

function decodeOutput(chunks, truncated) {
  const buf = Buffer.concat(chunks);
  if (!buf.length || process.platform !== 'win32') return buf.toString('utf8');
  return decodeShellOutput(buf, { codePage: windowsConsoleCodePage(), truncated });
}

function invalid(error) {
  return { ok: false, error };
}

/**
 * Validate and resolve raw shell arguments. This is shared by the WS/MCP route
 * and the Web AI parser, so both accept the same shape and the same limits.
 */
export function normalizeShellArgs(args = {}, options = {}) {
  const input = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
  if (typeof input.command !== 'string' || !input.command.trim()) return invalid('invalid_command');
  if (input.command.length > MAX_SHELL_COMMAND_LENGTH) return invalid('command_too_long');

  const home = os.homedir();
  let base = home;
  if (options && typeof options.baseCwd === 'string' && options.baseCwd.trim()) {
    // 会话 shell：相对路径以会话当前 cwd 为基准，而不是主目录。
    base = path.resolve(home, options.baseCwd.trim());
  }
  let cwd = base;
  if (input.cwd !== undefined && input.cwd !== null && input.cwd !== '') {
    if (typeof input.cwd !== 'string') return invalid('invalid_cwd');
    let raw = input.cwd.trim();
    if (raw === '~') raw = home;
    else if (raw.startsWith('~/') || raw.startsWith('~\\')) raw = path.join(home, raw.slice(2));
    if (raw) cwd = path.resolve(base, raw);
    try {
      if (!fs.statSync(cwd).isDirectory()) return invalid('cwd_not_directory');
    } catch (_) {
      return invalid('cwd_not_found');
    }
  }

  let timeoutMs = DEFAULT_SHELL_TIMEOUT_MS;
  if (input.timeout_ms !== undefined && input.timeout_ms !== null) {
    if (!Number.isInteger(input.timeout_ms)
      || input.timeout_ms < 1
      || input.timeout_ms > MAX_SHELL_TIMEOUT_MS) {
      return invalid('invalid_timeout');
    }
    timeoutMs = input.timeout_ms;
  }

  return { ok: true, command: input.command, cwd, timeout_ms: timeoutMs };
}

function shellFor(command) {
  if (process.platform === 'win32') {
    // Match Node's own shell mode: cmd's /s /c strips the outer quotes, and
    // windowsVerbatimArguments keeps Node from escaping cmd's metacharacters.
    return {
      file: process.env.ComSpec || process.env.COMSPEC || 'cmd.exe',
      args: ['/d', '/s', '/c', '"' + command + '"'],
      windowsVerbatimArguments: true,
    };
  }
  // macOS apps launched from Finder often do not inherit the user's interactive
  // PATH. A login shell (the same one the user normally uses) restores it.
  const file = process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash');
  return { file, args: ['-lc', command] };
}

function collectDescendants(rootPid) {
  if (process.platform === 'win32' || !Number.isInteger(rootPid) || rootPid <= 0) {
    return Promise.resolve([]);
  }
  return new Promise((resolve) => {
    let proc;
    try {
      proc = spawn('ps', ['-axo', 'pid=,ppid='], {
        stdio: ['ignore', 'pipe', 'ignore'],
        windowsHide: true,
      });
    } catch (_) { resolve([]); return; }
    let text = '';
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (chunk) => { text += chunk; });
    proc.on('error', () => resolve([]));
    proc.on('close', () => {
      const children = new Map();
      for (const line of text.split('\n')) {
        const match = line.trim().match(/^(\d+)\s+(\d+)$/);
        if (!match) continue;
        const pid = Number(match[1]);
        const ppid = Number(match[2]);
        if (!Number.isSafeInteger(pid) || !Number.isSafeInteger(ppid)) continue;
        if (!children.has(ppid)) children.set(ppid, []);
        children.get(ppid).push(pid);
      }
      const found = [];
      const seen = new Set([rootPid]);
      const queue = [rootPid];
      while (queue.length) {
        for (const child of children.get(queue.shift()) || []) {
          if (seen.has(child)) continue;
          seen.add(child);
          found.push(child);
          queue.push(child);
        }
      }
      resolve(found);
    });
  });
}

function terminateTree(child, force, extraPids = []) {
  if (!child || !child.pid) return;
  if (process.platform === 'win32') {
    try {
      const killer = spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], {
        stdio: 'ignore',
        windowsHide: true,
      });
      killer.on('error', () => {});
    } catch (_) { /* 进程可能已经退出 */ }
    return;
  }
  const signal = force ? 'SIGKILL' : 'SIGTERM';
  try {
    // detached=true made the shell a process-group leader; negative pid reaches
    // its children too, not just the shell that owns the command line.
    process.kill(-child.pid, signal);
  } catch (_) {
    try { child.kill(signal); } catch (_e) { /* 进程可能已经退出 */ }
  }
  // A descendant that called setsid() left the shell's process group. We took
  // the tree snapshot before signalling; kill those identities as well.
  for (const pid of extraPids) {
    if (!Number.isInteger(pid) || pid <= 0 || pid === child.pid) continue;
    try { process.kill(pid, signal); } catch (_) { /* 已经退出 */ }
  }
}

function runShellSpec(spec, input, options = {}) {
  const signal = options.signal;
  const maxBytes = Number.isInteger(options.maxBytes) && options.maxBytes > 0
    ? options.maxBytes
    : MAX_SHELL_OUTPUT_BYTES;
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(spec.file, spec.args, {
        cwd: input.cwd,
        env: process.env,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        detached: process.platform !== 'win32',
        windowsVerbatimArguments: spec.windowsVerbatimArguments === true,
      });
    } catch (e) {
      resolve({ ok: false, error: 'spawn_failed', message: String((e && e.message) || e).slice(0, 500) });
      return;
    }

    const outChunks = [];
    const errChunks = [];
    let remaining = maxBytes;
    let truncated = false;
    let timedOut = false;
    let aborted = false;
    let settled = false;
    let timeoutTimer = null;
    let normalDrainTimer = null;
    let hardKillTimer = null;
    let forceSettleTimer = null;
    let postKillTimer = null;
    let exitInfo = null;
    let terminating = false;
    let hardKillDone = false;
    let descendants = [];

    const collect = (chunks, chunk) => {
      if (remaining <= 0) {
        truncated = true;
        return;
      }
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      if (buf.length <= remaining) {
        chunks.push(buf);
        remaining -= buf.length;
      } else {
        if (remaining > 0) chunks.push(buf.subarray(0, remaining));
        remaining = 0;
        truncated = true;
      }
    };

    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (timeoutTimer) clearTimeout(timeoutTimer);
      if (normalDrainTimer) clearTimeout(normalDrainTimer);
      if (hardKillTimer) clearTimeout(hardKillTimer);
      if (forceSettleTimer) clearTimeout(forceSettleTimer);
      if (postKillTimer) clearTimeout(postKillTimer);
      if (signal) {
        try { signal.removeEventListener('abort', onAbort); } catch (_) { /* 非 AbortSignal */ }
      }
      resolve(result);
    };

    const normalResult = () => ({
      ok: true,
      exit_code: exitInfo ? exitInfo.code : null,
      stdout: decodeOutput(outChunks, truncated),
      stderr: decodeOutput(errChunks, truncated),
      timed_out: timedOut,
      truncated,
      ...(aborted ? { aborted: true } : {}),
      ...(exitInfo && exitInfo.signal ? { signal: exitInfo.signal } : {}),
    });

    const dropPipes = () => {
      for (const stream of [child.stdout, child.stderr]) {
        try { if (stream) stream.destroy(); } catch (_) { /* 已关闭 */ }
      }
    };

    const finishTermination = (force = false) => {
      if (settled || (!exitInfo && !force)) return;
      if (!force) {
        for (const pid of descendants) {
          if (!Number.isInteger(pid) || pid <= 0) continue;
          try {
            process.kill(pid, 0);
            postKillTimer = setTimeout(finishTermination, 25);
            return;
          } catch (_) { /* 已经退出 */ }
        }
      }
      dropPipes();
      finish(normalResult());
    };

    const hardKill = () => {
      if (settled) return;
      terminateTree(child, true, descendants);
      hardKillDone = true;
      forceSettleTimer = setTimeout(() => finishTermination(true), FORCE_SETTLE_MS);
      if (exitInfo) finishTermination();
    };

    const beginTermination = async (reason) => {
      if (settled || terminating) return;
      terminating = true;
      if (reason === 'aborted') aborted = true;
      else timedOut = true;
      // Take the snapshot while the parent still exists. A child that called
      // setsid() would otherwise reparent after this shell exits and escape
      // the process-group kill.
      try { descendants = await collectDescendants(child.pid); } catch (_) { descendants = []; }
      if (settled) return;
      terminateTree(child, false, descendants);
      hardKillTimer = setTimeout(hardKill, KILL_GRACE_MS);
    };

    function onAbort() {
      beginTermination('aborted').catch(() => {});
    }

    child.stdout.on('data', (chunk) => { if (!settled) collect(outChunks, chunk); });
    child.stderr.on('data', (chunk) => { if (!settled) collect(errChunks, chunk); });
    child.on('error', (e) => {
      finish({
        ok: false,
        error: 'spawn_failed',
        message: String((e && e.message) || e).slice(0, 500),
      });
    });
    child.on('exit', (code, exitSignal) => {
      exitInfo = { code, signal: exitSignal };
      if (terminating) {
        if (hardKillDone) finishTermination();
        return;
      }
      // The shell itself has completed. A background descendant may still
      // hold stdout/stderr; do not turn a finished command into a timeout or
      // wait forever for pipe EOF. Give the normal pipes a short drain window.
      if (timeoutTimer) { clearTimeout(timeoutTimer); timeoutTimer = null; }
      normalDrainTimer = setTimeout(() => {
        dropPipes();
        finish(normalResult());
      }, EXIT_DRAIN_MS);
    });
    child.on('close', (code, closeSignal) => {
      if (!exitInfo) exitInfo = { code, signal: closeSignal };
      if (terminating) {
        if (hardKillDone) finishTermination();
        return;
      }
      finish(normalResult());
    });

    if (signal) {
      try { signal.addEventListener('abort', onAbort, { once: true }); } catch (_) { /* 非 AbortSignal */ }
    }
    timeoutTimer = setTimeout(() => {
      beginTermination('timeout').catch(() => {});
    }, input.timeout_ms);
  });
}

/**
 * Run one non-interactive shell command in the user's account.
 *
 * `options.signal` is the cancellation boundary for the Web AI listener. An
 * abort kills the same process tree as a timeout and returns `aborted:true`.
 * A command that finishes normally is not killed because it left a background
 * child; once the shell has exited, a background process holding stdout can no
 * longer keep this call waiting forever.
 *
 * @returns {Promise<{ok:boolean,error?:string,message?:string,exit_code?:number|null,
 *   stdout?:string,stderr?:string,timed_out?:boolean,truncated?:boolean,
 *   aborted?:boolean}>}
 */
export function runShell(args = {}, options = {}) {
  const input = normalizeShellArgs(args);
  if (!input.ok) return Promise.resolve(input);
  const signal = options && options.signal;
  if (signal && signal.aborted) {
    return Promise.resolve({
      ok: true, exit_code: null, stdout: '', stderr: '',
      timed_out: false, truncated: false, aborted: true,
    });
  }
  return runShellSpec(shellFor(input.command), input, { signal, maxBytes: MAX_SHELL_OUTPUT_BYTES });
}

function shSingleQuote(value) {
  return "'" + String(value).replace(/'/g, "'\\''") + "'";
}

function spoolOutput(filePath, text) {
  if (typeof filePath !== 'string' || !filePath) return '';
  try {
    fs.writeFileSync(filePath, text, { mode: 0o600 });
    return filePath;
  } catch (_) {
    return '';
  }
}

function countOutputLines(text) {
  if (!text) return 0;
  const parts = text.split('\n');
  return text.endsWith('\n') ? parts.length - 1 : parts.length;
}

function finalizeAgentShell(raw, { cwd, outputFile, cwdReset } = {}) {
  if (!raw || raw.ok === false) return raw;
  const stdout = typeof raw.stdout === 'string' ? raw.stdout : '';
  const file = stdout && outputFile ? spoolOutput(outputFile, stdout) : '';
  return {
    ...raw,
    cwd: cwd || null,
    ...(cwdReset ? { cwd_reset: true } : {}),
    ...(file ? { output_file: file } : {}),
    lines: countOutputLines(stdout),
  };
}

/**
 * Web-AI 会话用的 shell：在 runShell 之上加两件事。
 *   1) 探针：命令先写临时脚本再 source 执行，尾部打印 `$?` 与 `$PWD`。
 *      调用方据此把 cwd 存回会话（下次不传 cwd 就沿用），结果里回报 exit/cwd。
 *      `exit`、`exec`、超时被杀等拿不到探针时：exit 用进程退出码，cwd 留 null（沿用旧的）。
 *   2) 落盘：完整 stdout 写到 options.outputFile；上限用 MAX_SHELL_SPOOL_BYTES，
 *      远大于回填展示预算（展示裁剪在 ai_agent_protocol.formatShellResult）。
 * Windows 没有 POSIX 探针：退化为普通 runShell（cwd 不跨调用保留）。
 */
export async function runAgentShell(args = {}, options = {}) {
  const signal = options && options.signal;
  const home = os.homedir();
  let baseCwd = '';
  let cwdReset = false;
  if (typeof options.cwd === 'string' && options.cwd.trim()) {
    const candidate = options.cwd.trim();
    try {
      if (fs.statSync(candidate).isDirectory()) baseCwd = candidate;
      else cwdReset = true;
    } catch (_) { cwdReset = true; }
  }
  const input = normalizeShellArgs(args, { baseCwd: baseCwd || home });
  if (!input.ok) return input;
  if (signal && signal.aborted) {
    return {
      ok: true, exit_code: null, stdout: '', stderr: '', timed_out: false,
      truncated: false, aborted: true, cwd: null,
    };
  }

  if (process.platform === 'win32') {
    const raw = await runShellSpec(shellFor(input.command), input, {
      signal, maxBytes: MAX_SHELL_SPOOL_BYTES,
    });
    return finalizeAgentShell(raw, { cwd: null, outputFile: options.outputFile, cwdReset });
  }

  const nonce = randomBytes(6).toString('hex');
  const scriptFile = path.join(os.tmpdir(), 'bface-cmd-' + process.pid + '-' + Date.now() + '-' + nonce + '.sh');
  const probeTag = 'BFACE_SHELL_' + nonce;
  let raw;
  try {
    fs.writeFileSync(scriptFile, input.command + '\n', { mode: 0o600 });
    const source = '. ' + shSingleQuote(scriptFile)
      + ' ; __bf_rc_' + nonce + '=$?'
      + " ; printf '\\036\\037" + probeTag + "\\037%s\\037%s\\036' \"$__bf_rc_" + nonce + '" "$PWD"';
    raw = await runShellSpec(shellFor(source), input, { signal, maxBytes: MAX_SHELL_SPOOL_BYTES });
  } finally {
    try { fs.unlinkSync(scriptFile); } catch (_) { /* 临时脚本，删不掉也无妨 */ }
  }
  if (!raw || raw.ok === false) {
    return finalizeAgentShell(raw, { cwd: null, outputFile: options.outputFile, cwdReset });
  }

  const marker = '\x1e\x1f' + probeTag + '\x1f';
  let stdout = raw.stdout;
  let cwd = null;
  let exitCode = raw.exit_code;
  const at = stdout.lastIndexOf(marker);
  if (at >= 0) {
    const rest = stdout.slice(at + marker.length);
    const end = rest.indexOf('\x1e');
    const payload = end >= 0 ? rest.slice(0, end) : rest;
    stdout = stdout.slice(0, at);
    const sep = payload.indexOf('\x1f');
    const rcRaw = sep >= 0 ? payload.slice(0, sep) : payload;
    const pwdRaw = sep >= 0 ? payload.slice(sep + 1) : '';
    const rc = Number(rcRaw);
    if (rcRaw !== '' && Number.isInteger(rc)) exitCode = ((rc % 256) + 256) % 256;
    if (pwdRaw) cwd = pwdRaw;
  }
  return finalizeAgentShell(
    { ...raw, stdout, exit_code: exitCode },
    { cwd, outputFile: options.outputFile, cwdReset }
  );
}

// ---------------------------------------------------------------------------
// 常驻命名 shell 池（Web-AI 会话用）
//
// runAgentShell 每条命令都起一个新 shell，只把 cwd 存回会话；cd/export 和
// 后台进程跨不过去。这里把 shell 本身留着：每个名字（默认 main，可另开最多
// MAX_AGENT_SHELLS 个）对应一个常驻的登录 shell 进程，命令通过 stdin 送进去，
// 尾部用 sentinel 回传 $? 与 $PWD。同一个对话标签页持有一个池，切对话/关页就
// dispose 掉整棵进程树。超时/中止/exit 会杀掉或失去该 shell，下次同名调用
// 自动重建。
// ---------------------------------------------------------------------------

export const MAX_AGENT_SHELLS = 4;
const AGENT_SHELL_NAME_RE = /^[A-Za-z0-9_-]{1,24}$/;
const AGENT_SHELL_STDERR_MAX_CHARS = 64 * 1024;

function normalizeShellName(value) {
  if (value === undefined || value === null || value === '') return { ok: true, name: 'main' };
  if (typeof value !== 'string') return { ok: false, error: 'invalid_shell_name' };
  const name = value.trim();
  if (!name) return { ok: true, name: 'main' };
  if (!AGENT_SHELL_NAME_RE.test(name)) return { ok: false, error: 'invalid_shell_name' };
  return { ok: true, name };
}

function finishShellActive(shell, act, raw, cwd) {
  if (act.finished) return;
  act.finished = true;
  if (act.timeoutTimer) { clearTimeout(act.timeoutTimer); act.timeoutTimer = null; }
  if (act.signal && act.onAbort) {
    try { act.signal.removeEventListener('abort', act.onAbort); } catch (_) { /* 非 AbortSignal */ }
  }
  if (shell.active === act) shell.active = null;
  const result = finalizeAgentShell(raw, { cwd: cwd || null, outputFile: act.outputFile });
  result.shell = shell.name;
  act.resolve(result);
}

class PersistentAgentShell {
  constructor(name) {
    this.name = name;
    this.child = null;
    this.dead = false;
    this.disposed = false;
    this.active = null;
    this.queue = Promise.resolve();
    this.cwd = os.homedir();
    this.nonce = randomBytes(6).toString('hex');
    this.seq = 0;
  }

  run(args, options = {}) {
    const task = () => this.execOne(args, options);
    const p = this.queue.then(task, task);
    this.queue = p.then(() => {}, () => {});
    return p;
  }

  ensureSpawned() {
    if (this.child && !this.dead) return { ok: true };
    const file = process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash');
    let child;
    try {
      child = spawn(file, ['-l', '-s'], {
        cwd: os.homedir(),
        env: process.env,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        detached: true,
      });
    } catch (e) {
      this.dead = true;
      return { ok: false, error: 'spawn_failed', message: String((e && e.message) || e).slice(0, 500) };
    }
    this.seq = 0;
    this.cwd = os.homedir();
    this.child = child;
    this.dead = false;

    const outDecoder = new StringDecoder('utf8');
    const errDecoder = new StringDecoder('utf8');
    let exitInfo = null;
    let exitTimer = null;
    let procDone = false;

    const finishProc = () => {
      if (procDone) return;
      procDone = true;
      if (exitTimer) { clearTimeout(exitTimer); exitTimer = null; }
      if (this.child !== child) return;
      this.child = null;
      this.dead = true;
      for (const stream of [child.stdout, child.stderr]) {
        try { if (stream) stream.destroy(); } catch (_) { /* 已关闭 */ }
      }
      const act = this.active;
      if (act && !act.finished) {
        this.flushPending(act);
        const raw = {
          ok: true,
          exit_code: exitInfo && Number.isInteger(exitInfo.code) ? exitInfo.code : null,
          stdout: act.stdout,
          stderr: act.stderr,
          timed_out: false,
          truncated: act.truncated,
          ...(exitInfo && exitInfo.signal ? { signal: exitInfo.signal } : {}),
        };
        finishShellActive(this, act, raw, null);
      }
    };

    child.stdout.on('data', (chunk) => {
      if (this.child !== child) return;
      const text = outDecoder.write(chunk);
      const act = this.active;
      if (!act || act.finished || !text) return;
      this.feedStdout(act, text);
    });
    child.stderr.on('data', (chunk) => {
      if (this.child !== child) return;
      const text = errDecoder.write(chunk);
      const act = this.active;
      if (!act || act.finished || !text) return;
      this.appendStderr(act, text);
    });
    child.on('error', (e) => {
      if (this.child !== child) return;
      const act = this.active;
      if (act && !act.finished) {
        finishShellActive(this, act, {
          ok: false,
          error: 'spawn_failed',
          message: String((e && e.message) || e).slice(0, 500),
        }, null);
      }
      this.child = null;
      this.dead = true;
    });
    child.on('exit', (code, exitSignal) => {
      if (this.child !== child || procDone) return;
      exitInfo = { code, signal: exitSignal };
      // 给管道一点排空时间；后台子进程占着 stdout 时也不等 close 吊死。
      exitTimer = setTimeout(finishProc, EXIT_DRAIN_MS);
    });
    child.on('close', (code, closeSignal) => {
      if (this.child !== child || procDone) return;
      if (!exitInfo) exitInfo = { code, signal: closeSignal };
      finishProc();
    });
    return { ok: true };
  }

  flushPending(act) {
    const pending = act.pendingOut || '';
    act.pendingOut = '';
    if (!pending) return;
    const cut = pending.indexOf('\x1e\x1f');
    this.appendOut(act, cut >= 0 ? pending.slice(0, cut) : pending);
  }

  appendOut(act, text) {
    if (!text) return;
    const room = MAX_SHELL_SPOOL_BYTES - act.outChars;
    if (room <= 0) { act.truncated = true; return; }
    const piece = text.length > room ? text.slice(0, room) : text;
    if (piece.length < text.length) act.truncated = true;
    act.stdout += piece;
    act.outChars += piece.length;
  }

  appendStderr(act, text) {
    if (!text || act.errChars >= AGENT_SHELL_STDERR_MAX_CHARS) return;
    const room = AGENT_SHELL_STDERR_MAX_CHARS - act.errChars;
    const piece = text.length > room ? text.slice(0, room) : text;
    act.stderr += piece;
    act.errChars += piece.length;
  }

  feedStdout(act, text) {
    if (act.finished || !text) return;
    const prefix = '\x1e\x1f' + act.tag + '\x1f';
    let combined = act.pendingOut + text;
    act.pendingOut = '';
    for (;;) {
      const at = combined.indexOf(prefix);
      if (at < 0) {
        const keep = prefix.length - 1;
        if (combined.length > keep) {
          this.appendOut(act, combined.slice(0, combined.length - keep));
          combined = combined.slice(combined.length - keep);
        }
        act.pendingOut = combined;
        return;
      }
      this.appendOut(act, combined.slice(0, at));
      const after = combined.slice(at + prefix.length);
      const end = after.indexOf('\x1e');
      if (end < 0) {
        act.pendingOut = combined.slice(at);
        return;
      }
      const payload = after.slice(0, end);
      const sep = payload.indexOf('\x1f');
      const rcRaw = sep >= 0 ? payload.slice(0, sep) : payload;
      const pwdRaw = sep >= 0 ? payload.slice(sep + 1) : '';
      const rc = Number(rcRaw);
      const exitCode = rcRaw !== '' && Number.isInteger(rc) ? ((rc % 256) + 256) % 256 : null;
      const cwd = pwdRaw || null;
      const raw = {
        ok: true,
        exit_code: exitCode,
        stdout: act.stdout,
        stderr: act.stderr,
        timed_out: false,
        truncated: act.truncated,
      };
      if (cwd) this.cwd = cwd;
      finishShellActive(this, act, raw, cwd);
      return;
    }
  }

  killChild(child) {
    if (!child || !child.pid) return;
    // 同步杀掉整个进程组：池的 dispose 经常发生在切对话/关 tab/退出时，
    // 不能把真正的 kill 排在一次异步 ps 之后（进程可能已经先退出）。
    try { child.stdin.destroy(); } catch (_) { /* 已关闭 */ }
    terminateTree(child, true);
  }

  abortActive(act, kind) {
    if (!act || act.finished) return;
    this.flushPending(act);
    const raw = {
      ok: true,
      exit_code: null,
      stdout: act.stdout,
      stderr: act.stderr,
      timed_out: kind === 'timeout',
      truncated: act.truncated,
      ...(kind === 'abort' ? { aborted: true } : {}),
    };
    const child = this.child;
    this.child = null;
    this.dead = true;
    finishShellActive(this, act, raw, null);
    if (child) this.killChild(child);
  }

  execOne(rawArgs, options) {
    return new Promise((resolve) => {
      if (this.disposed) {
        resolve({ ok: false, error: 'shell_session_closed', shell: this.name });
        return;
      }
      const args = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? rawArgs : {};
      const input = normalizeShellArgs(args, { baseCwd: this.cwd || os.homedir() });
      if (!input.ok) {
        resolve({ ...input, shell: this.name });
        return;
      }
      const signal = options && options.signal;
      if (signal && signal.aborted) {
        resolve({
          ok: true, exit_code: null, stdout: '', stderr: '', timed_out: false,
          truncated: false, aborted: true, cwd: null, shell: this.name,
        });
        return;
      }
      const spawnRes = this.ensureSpawned();
      if (!spawnRes.ok) {
        resolve({ ...spawnRes, shell: this.name });
        return;
      }
      const child = this.child;
      const tag = 'BF' + this.nonce + '_' + (++this.seq);
      const act = {
        resolve,
        outputFile: options && options.outputFile,
        tag,
        stdout: '',
        stderr: '',
        outChars: 0,
        errChars: 0,
        truncated: false,
        pendingOut: '',
        finished: false,
        timeoutTimer: null,
        signal: null,
        onAbort: null,
      };
      this.active = act;

      act.timeoutTimer = setTimeout(() => {
        this.abortActive(act, 'timeout');
      }, input.timeout_ms);
      if (signal) {
        act.signal = signal;
        act.onAbort = () => this.abortActive(act, 'abort');
        try { signal.addEventListener('abort', act.onAbort, { once: true }); } catch (_) { /* 非 AbortSignal */ }
      }

      const hasCwd = args.cwd !== undefined && args.cwd !== null && args.cwd !== '';
      // eval -- '...'：命令里的语法错误只让这一步返回非 0，不会把常驻 shell 打死。
      // printf 走 builtin，避免用户命令重定义 printf / 同名函数干扰协议。
      const frame = (hasCwd ? 'cd -- ' + shSingleQuote(input.cwd) + '\n' : '')
        + 'eval -- ' + shSingleQuote(input.command) + '\n'
        + '__bf_rc=$?\n'
        + "builtin printf '\\036\\037" + tag + "\\037%s\\037%s\\036' \"$__bf_rc\" \"$PWD\"\n"
        + 'unset __bf_rc\n';
      try {
        child.stdin.write(frame);
      } catch (e) {
        this.child = null;
        this.dead = true;
        finishShellActive(this, act, {
          ok: false,
          error: 'shell_write_failed',
          message: String((e && e.message) || e).slice(0, 300),
        }, null);
        this.killChild(child);
      }
    });
  }

  dispose() {
    this.disposed = true;
    const child = this.child;
    this.child = null;
    this.dead = true;
    const act = this.active;
    if (act && !act.finished) {
      this.flushPending(act);
      finishShellActive(this, act, {
        ok: true, exit_code: null, stdout: act.stdout, stderr: act.stderr,
        timed_out: false, truncated: act.truncated, aborted: true,
      }, null);
    }
    if (child) this.killChild(child);
  }
}

/**
 * 每个 AI 对话标签页一个池。默认名字 main；args.shell 可指定别的名字另开
 * （最多 MAX_AGENT_SHELLS 个）。同一名字的命令按队列串行执行。
 * dispose() 杀掉池里所有 shell 进程树；之后 run() 返回 shell_pool_disposed。
 */
export function createAgentShellPool() {
  const sessions = new Map();
  let disposed = false;
  return {
    async run(args = {}, options = {}) {
      if (disposed) return { ok: false, error: 'shell_pool_disposed' };
      const rawArgs = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
      const nm = normalizeShellName(rawArgs.shell);
      if (!nm.ok) return nm;
      if (process.platform === 'win32') {
        // Windows 没有 POSIX 常驻 shell 语义：退化成单次 runAgentShell，cwd 不跨调用。
        const res = await runAgentShell(rawArgs, {
          signal: options && options.signal,
          outputFile: options && options.outputFile,
        });
        return { ...res, shell: nm.name };
      }
      let session = sessions.get(nm.name);
      if (!session) {
        if (sessions.size >= MAX_AGENT_SHELLS) {
          return {
            ok: false,
            error: 'too_many_shells',
            shell: nm.name,
            message: '最多 ' + MAX_AGENT_SHELLS + ' 个命名 shell，请复用已有名字',
          };
        }
        session = new PersistentAgentShell(nm.name);
        sessions.set(nm.name, session);
      }
      return session.run(rawArgs, options);
    },
    dispose() {
      disposed = true;
      for (const session of sessions.values()) {
        try { session.dispose(); } catch (_) { /* 清理尽力而为 */ }
      }
      sessions.clear();
    },
    size() { return sessions.size; },
  };
}
