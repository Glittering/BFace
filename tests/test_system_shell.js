// tests/test_system_shell.js — 本机 shell 执行器：退出码、超时、输出上限。
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync, realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  runShell,
  normalizeShellArgs,
  DEFAULT_SHELL_TIMEOUT_MS,
  MAX_SHELL_TIMEOUT_MS,
  MAX_SHELL_COMMAND_LENGTH,
  MAX_SHELL_OUTPUT_BYTES,
} from '../src/main/system_shell.js';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const quote = (s) => '"' + String(s).replace(/"/g, '\\"') + '"';

describe('本机 shell 执行器', () => {
  let root;
  let scriptNo = 0;

  beforeAll(() => {
    root = mkdtempSync(path.join(os.tmpdir(), 'bface-shell-'));
  });
  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  function nodeScript(code) {
    const file = path.join(root, 's' + (++scriptNo) + '.cjs');
    writeFileSync(file, code);
    return 'node ' + quote(file.replace(/\\/g, '/'));
  }

  it('S-1 执行命令并返回 stdout/exit_code；cwd 默认主目录、可显式指定', async () => {
    const echo = await runShell({ command: nodeScript('process.stdout.write("hello")') });
    expect(echo.ok).toBe(true);
    expect(echo.exit_code).toBe(0);
    expect(echo.stdout).toBe('hello');
    expect(echo.stderr).toBe('');
    expect(echo.timed_out).toBe(false);
    expect(echo.truncated).toBe(false);

    const pwd = await runShell({ command: nodeScript('process.stdout.write(process.cwd())'), cwd: root });
    expect(pwd.ok).toBe(true);
    expect(pwd.stdout).toBe(realpathSync(root));

    const byDefault = await runShell({ command: nodeScript('process.stdout.write(process.cwd())') });
    expect(byDefault.stdout).toBe(realpathSync(os.homedir()));
  });

  it('S-2 非零退出码和 stderr 原样返回；ok 只表示命令跑完了', async () => {
    const r = await runShell({
      command: nodeScript('process.stderr.write("bad\\n"); process.exit(7)'),
    });
    expect(r.ok).toBe(true);
    expect(r.exit_code).toBe(7);
    expect(r.stderr).toBe('bad\n');
    expect(r.timed_out).toBe(false);
  });

  it('S-3 默认/上限参数归一，非法输入明确报错', async () => {
    const n = normalizeShellArgs({ command: 'echo hi' });
    expect(n).toMatchObject({
      ok: true,
      cwd: realpathSync(os.homedir()),
      timeout_ms: DEFAULT_SHELL_TIMEOUT_MS,
    });
    expect(normalizeShellArgs({ command: 'echo hi', cwd: '~' }).cwd).toBe(realpathSync(os.homedir()));
    expect(normalizeShellArgs({ command: 'echo hi', timeout_ms: MAX_SHELL_TIMEOUT_MS }).timeout_ms)
      .toBe(MAX_SHELL_TIMEOUT_MS);

    expect(normalizeShellArgs({})).toEqual({ ok: false, error: 'invalid_command' });
    expect(normalizeShellArgs({ command: '   ' })).toEqual({ ok: false, error: 'invalid_command' });
    expect(normalizeShellArgs({ command: 'echo', timeout_ms: 0 }))
      .toEqual({ ok: false, error: 'invalid_timeout' });
    expect(normalizeShellArgs({ command: 'echo', timeout_ms: MAX_SHELL_TIMEOUT_MS + 1 }))
      .toEqual({ ok: false, error: 'invalid_timeout' });
    expect(normalizeShellArgs({ command: 'x'.repeat(MAX_SHELL_COMMAND_LENGTH + 1) }))
      .toEqual({ ok: false, error: 'command_too_long' });
    expect(normalizeShellArgs({ command: 'echo', cwd: path.join(root, 'nope') }))
      .toEqual({ ok: false, error: 'cwd_not_found' });
    expect(normalizeShellArgs({ command: 'echo', cwd: 42 }))
      .toEqual({ ok: false, error: 'invalid_cwd' });
  });

  it('S-4 输出有上限但仍继续消费管道，不因超量卡住', async () => {
    const r = await runShell({
      command: nodeScript('process.stdout.write("x".repeat(' + (MAX_SHELL_OUTPUT_BYTES + 5000) + '))'),
    });
    expect(r.ok).toBe(true);
    expect(r.truncated).toBe(true);
    expect(Buffer.byteLength(r.stdout)).toBe(MAX_SHELL_OUTPUT_BYTES);
  });

  it('S-5 超时杀掉整个进程树并返回 timed_out，而非吊死', async () => {
    const started = Date.now();
    const command = nodeScript(
      'process.stdout.write(String(process.pid)); setInterval(() => {}, 1000);'
    );
    const r = await runShell({ command, timeout_ms: 300 });
    expect(r.ok).toBe(true);
    expect(r.timed_out).toBe(true);
    expect(Date.now() - started).toBeLessThan(5000);

    const pid = Number(String(r.stdout || '').trim());
    expect(Number.isInteger(pid) && pid > 0).toBe(true);
    await wait(50);
    let alive = true;
    try { process.kill(pid, 0); } catch (_) { alive = false; }
    expect(alive, '超时后子进程仍存活，进程组未被杀掉').toBe(false);
  });
});
