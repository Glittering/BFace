// tests/test_system_shell.js — 本机 shell 执行器：退出码、超时、输出上限。
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync, realpathSync, existsSync } from 'node:fs';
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
    // 300ms 在高负载 CI 上会卡在 node 子进程启动前，pid 还没写进 stdout 就被杀；
    // 放宽到 2s 确保超时发生前子进程已启动并输出 pid。
    const r = await runShell({ command, timeout_ms: 2000 });
    expect(r.ok).toBe(true);
    expect(r.timed_out).toBe(true);
    expect(Date.now() - started).toBeLessThan(6000);

    const pid = Number(String(r.stdout || '').trim());
    expect(Number.isInteger(pid) && pid > 0).toBe(true);
    await wait(50);
    let alive = true;
    try { process.kill(pid, 0); } catch (_) { alive = false; }
    expect(alive, '超时后子进程仍存活，进程组未被杀掉').toBe(false);
  });

  it('S-6 AbortSignal 会中止仍在运行的命令并返回 aborted', async () => {
    const controller = new AbortController();
    const marker = path.join(root, 'abort-ready-' + process.pid + '.flag');
    const pending = runShell({
      command: nodeScript(
        'const fs=require("node:fs");' +
        'process.stdout.write(String(process.pid),()=>fs.writeFileSync(' + JSON.stringify(marker) + ',"ready"));' +
        'setInterval(() => {}, 1000);'
      ),
      timeout_ms: 10000,
    }, { signal: controller.signal });
    // 等子进程真正启动并把 pid 写进 stdout 后再 abort：固定 wait(200)
    // 在负载高的 CI 上会子进程还没启动就被中止，stdout 为空导致误报失败。
    const readyDeadline = Date.now() + 8000;
    while (!existsSync(marker) && Date.now() < readyDeadline) await wait(10);
    expect(existsSync(marker), '子进程未在 8s 内就绪').toBe(true);
    const abortAt = Date.now();
    controller.abort();
    const r = await pending;
    expect(r.ok).toBe(true);
    expect(r.aborted).toBe(true);
    expect(r.timed_out).toBe(false);
    expect(Date.now() - abortAt).toBeLessThan(3000);

    const pid = Number(String(r.stdout || '').trim());
    expect(Number.isInteger(pid) && pid > 0).toBe(true);
    await wait(100);
    let alive = true;
    try { process.kill(pid, 0); } catch (_) { alive = false; }
    expect(alive).toBe(false);
  });

  it('S-7 超时会杀掉忽略 SIGTERM、且 setsid 脱离进程组的后代', async () => {
    const childFile = path.join(root, 'linger-' + process.pid + '.cjs');
    writeFileSync(childFile, 'process.on("SIGTERM", () => {}); setInterval(() => {}, 1000);');
    const command = nodeScript(
      'const {spawn}=require("node:child_process");' +
      'process.on("SIGTERM", () => {});' +
      'const c=spawn(process.execPath, [' + JSON.stringify(childFile) + '], {detached:true,stdio:"inherit"});' +
      'c.unref();' +
      'process.stdout.write(JSON.stringify({root:process.pid,child:c.pid}));' +
      'setInterval(() => {}, 1000);'
    );
    const started = Date.now();
    // 与 S-5 同理：300ms 在高负载机器上会在 node 启动写出 pid 之前就被超时杀掉，
    // 导致 stdout 为空、看起来像超时杀进程树失败。放宽到 2s，仍远小于挂死风险。
    const r = await runShell({ command, timeout_ms: 2000 });
    expect(r.ok).toBe(true);
    expect(r.timed_out).toBe(true);
    expect(Date.now() - started).toBeLessThan(6000);
    const pids = JSON.parse(r.stdout);
    for (const pid of [pids.root, pids.child]) {
      let alive = true;
      try { process.kill(pid, 0); } catch (_) { alive = false; }
      expect(alive, 'pid ' + pid + ' 仍在运行').toBe(false);
    }
  });

  it('S-8 正常命令退出后，不因后台后代还占着 stdout 而吊到超时', async () => {
    const childFile = path.join(root, 'holder-' + process.pid + '.cjs');
    writeFileSync(childFile, 'setInterval(() => {}, 1000);');
    const command = nodeScript(
      'const {spawn}=require("node:child_process");' +
      'const c=spawn(process.execPath, [' + JSON.stringify(childFile) + '], {stdio:"inherit"});' +
      'c.unref();' +
      'process.stdout.write(JSON.stringify({child:c.pid}), () => process.exit(0));'
    );
    const started = Date.now();
    const r = await runShell({ command, timeout_ms: 5000 });
    expect(r.ok).toBe(true);
    expect(r.timed_out).toBe(false);
    expect(Date.now() - started).toBeLessThan(1500);
    const pid = JSON.parse(r.stdout).child;
    try { process.kill(pid, 'SIGKILL'); } catch (_) { /* 已经退出 */ }
  });

  it.skipIf(process.platform !== 'win32')(
    'S-9 Windows cmd 内置命令的中文输出按控制台代码页解码',
    async () => {
      const r = await runShell({ command: 'echo 你好，世界' });
      expect(r.ok).toBe(true);
      expect(r.exit_code).toBe(0);
      expect(r.stdout).toContain('你好，世界');
    }
  );

  it.skipIf(process.platform !== 'win32')(
    'S-10 Windows 上 Node 的 UTF-8 中文输出不被误判为 GBK',
    async () => {
      const r = await runShell({ command: nodeScript('process.stdout.write("你好，世界")') });
      expect(r.ok).toBe(true);
      expect(r.stdout).toBe('你好，世界');
    }
  );
});
