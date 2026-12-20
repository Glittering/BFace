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

const KILL_GRACE_MS = 1000;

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

function terminateTree(child, force) {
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
}

/**
 * Run one non-interactive shell command in the user's account.
 *
 * @returns {Promise<{ok:boolean,error?:string,message?:string,exit_code?:number|null,
 *   stdout?:string,stderr?:string,timed_out?:boolean,truncated?:boolean}>}
 */
export function runShell(args = {}) {
  const input = normalizeShellArgs(args);
  if (!input.ok) return Promise.resolve(input);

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
    let settled = false;
    let killTimer = null;
    let hardKillTimer = null;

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
      if (killTimer) clearTimeout(killTimer);
      if (hardKillTimer) clearTimeout(hardKillTimer);
      resolve(result);
    };

    child.stdout.on('data', (chunk) => collect(outChunks, chunk));
    child.stderr.on('data', (chunk) => collect(errChunks, chunk));
    child.on('error', (e) => {
      finish({
        ok: false,
        error: 'spawn_failed',
        message: String((e && e.message) || e).slice(0, 500),
      });
    });
    child.on('close', (code, signal) => {
      finish({
        ok: true,
        exit_code: code,
        stdout: Buffer.concat(outChunks).toString('utf8'),
        stderr: Buffer.concat(errChunks).toString('utf8'),
        timed_out: timedOut,
        truncated,
        ...(signal ? { signal } : {}),
      });
    });

    killTimer = setTimeout(() => {
      timedOut = true;
      terminateTree(child, false);
      hardKillTimer = setTimeout(() => terminateTree(child, true), KILL_GRACE_MS);
    }, input.timeout_ms);
  });
}
