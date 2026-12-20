// main/system_shell.js — BFace 的本机 shell 通道。
//
// 一个原语，不包 open_app / click_screen 之类的桌面动作：OS 本来就有 shell，
// 命令的语法、管道、环境变量和后台进程都交给它，不在这里重新实现。
// 这里只负责三件必须由调用方进程做得对的事：超时后杀掉整棵进程树、限制回传
// 大小、如实返回退出码。它不解析或判断命令是否“安全”——那是用户的授权决定，
// 不是字符串分析能回答的。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DEFAULT_SHELL_TIMEOUT_MS,
  MAX_SHELL_TIMEOUT_MS,
  MAX_SHELL_COMMAND_LENGTH,
  MAX_SHELL_OUTPUT_BYTES,
} from '../shared/shell_limits.js';

export {
  DEFAULT_SHELL_TIMEOUT_MS,
  MAX_SHELL_TIMEOUT_MS,
  MAX_SHELL_COMMAND_LENGTH,
  MAX_SHELL_OUTPUT_BYTES,
};

const KILL_GRACE_MS = 500;
const EXIT_DRAIN_MS = 100;
const FORCE_SETTLE_MS = 300;

function invalid(error) {
  return { ok: false, error };
}

/**
 * Validate and resolve raw shell arguments. This is shared by the WS/MCP route
 * and the Web AI parser, so both accept the same shape and the same limits.
 */
export function normalizeShellArgs(args = {}) {
  const input = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
  if (typeof input.command !== 'string' || !input.command.trim()) return invalid('invalid_command');
  if (input.command.length > MAX_SHELL_COMMAND_LENGTH) return invalid('command_too_long');

  const home = os.homedir();
  let cwd = home;
  if (input.cwd !== undefined && input.cwd !== null && input.cwd !== '') {
    if (typeof input.cwd !== 'string') return invalid('invalid_cwd');
    let raw = input.cwd.trim();
    if (raw === '~') raw = home;
    else if (raw.startsWith('~/') || raw.startsWith('~\\')) raw = path.join(home, raw.slice(2));
    if (raw) cwd = path.resolve(home, raw);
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

  const spec = shellFor(input.command);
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
    let remaining = MAX_SHELL_OUTPUT_BYTES;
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
      stdout: Buffer.concat(outChunks).toString('utf8'),
      stderr: Buffer.concat(errChunks).toString('utf8'),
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
