// tests/test_agent_shell_pool.js — 常驻命名 shell 池：cwd/env 跨命令保留、多 shell 隔离、自愈与清理。
// 先写测试再实现（P3-1）。
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { mkdtempSync, rmSync, existsSync, realpathSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAgentShellPool, MAX_AGENT_SHELLS } from '../src/main/system_shell.js';
import { formatShellResult } from '../src/main/ai_agent_protocol.js';
import { MAX_SHELL_SPOOL_BYTES } from '../src/shared/shell_limits.js';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const q = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";
const alive = (pid) => {
  try { process.kill(pid, 0); return true; } catch (_) { return false; }
};
async function until(fn, label, timeoutMs = 3000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await fn()) return;
    await wait(30);
  }
  throw new Error('timeout waiting for ' + label);
}

describe('常驻命名 shell 池（真实 zsh）', () => {
  let root;
  let pool = null;
  const posix = process.platform !== 'win32';

  beforeAll(() => {
    root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'bface-shell-pool-')));
    mkdirSync(path.join(root, 'proj'));
    mkdirSync(path.join(root, 'proj', 'inner'));
  });
  afterEach(() => {
    if (pool) { pool.dispose(); pool = null; }
  });
  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('SP-1 main 常驻：cd 与 export 跨命令保留，结果带 exit/cwd 与 shell 名', async () => {
    if (!posix) return;
    pool = createAgentShellPool();
    const proj = path.join(root, 'proj');
    const r1 = await pool.run({ command: 'cd ' + q(proj) + '; export BF_EXPORT=hello; export BF_CD=$PWD' });
    expect(r1.ok).toBe(true);
    expect(r1.exit_code).toBe(0);
    expect(r1.cwd).toBe(proj);
    expect(r1.shell).toBe('main');
    const r2 = await pool.run({ command: 'printf "%s|%s|%s" "$PWD" "$BF_EXPORT" "$BF_CD"' });
    expect(r2.exit_code).toBe(0);
    expect(r2.cwd).toBe(proj);
    expect(r2.stdout).toBe(proj + '|hello|' + proj);
  }, 20000);

  it('SP-2 命名 shell 相互隔离；慢命令不阻塞另一个 shell', async () => {
    if (!posix) return;
    pool = createAgentShellPool();
    const proj = path.join(root, 'proj');
    const dev = await pool.run({ shell: 'dev', command: 'cd ' + q(proj) + ' && export ONLY_DEV=1 && pwd' });
    expect(dev.ok).toBe(true);
    expect(dev.shell).toBe('dev');
    expect(dev.cwd).toBe(proj);
    expect(dev.stdout.trim()).toBe(proj);

    const main = await pool.run({ command: 'pwd; printf "[%s]" "$ONLY_DEV"' });
    expect(main.cwd).toBe(os.homedir());
    expect(main.stdout).not.toContain(proj);
    expect(main.stdout).toContain('[]');

    const stillDev = await pool.run({ shell: 'dev', command: 'pwd' });
    expect(stillDev.cwd).toBe(proj);

    // dev 里跑一个 2 秒的慢命令，同时 main 必须立刻能执行另一个命令
    const slow = pool.run({ shell: 'dev', command: 'sleep 0.8; echo DEV_DONE', timeout_ms: 5000 });
    await wait(60);
    const started = Date.now();
    const quick = await pool.run({ command: 'echo MAIN_OK' });
    expect(quick.stdout.trim()).toBe('MAIN_OK');
    expect(Date.now() - started).toBeLessThan(1000);
    const slowRes = await slow;
    expect(slowRes.exit_code).toBe(0);
    expect(slowRes.stdout.trim()).toBe('DEV_DONE');
  }, 20000);

  it('SP-3 同一 shell 并发调用按队列串行，输出不串台', async () => {
    if (!posix) return;
    pool = createAgentShellPool();
    const p1 = pool.run({ command: 'sleep 0.15; echo ONE' });
    const p2 = pool.run({ command: 'echo TWO' });
    const [a, b] = await Promise.all([p1, p2]);
    expect(a.stdout.trim()).toBe('ONE');
    expect(b.stdout.trim()).toBe('TWO');
    expect(b.cwd).toBe(os.homedir());
  }, 20000);

  it('SP-4 显式 cwd 参数会让该 shell 切目录并持续生效；相对 cwd 以当前目录为基准；非法路径报错', async () => {
    if (!posix) return;
    pool = createAgentShellPool();
    const proj = path.join(root, 'proj');
    const inner = path.join(proj, 'inner');
    const r1 = await pool.run({ command: 'pwd', cwd: proj });
    expect(r1.ok).toBe(true);
    expect(r1.cwd).toBe(proj);
    expect(r1.stdout.trim()).toBe(proj);
    const r2 = await pool.run({ command: 'pwd' });
    expect(r2.cwd).toBe(proj);
    const r3 = await pool.run({ command: 'pwd', cwd: 'inner' });
    expect(r3.exit_code).toBe(0);
    expect(r3.cwd).toBe(inner);
    expect(r3.stdout.trim()).toBe(inner);
    const bad = await pool.run({ command: 'pwd', cwd: '/definitely/not/here-bface' });
    expect(bad).toMatchObject({ ok: false, error: 'cwd_not_found' });
    // 校验失败不能把 shell 的 cwd 改坏
    const r4 = await pool.run({ command: 'pwd' });
    expect(r4.cwd).toBe(inner);
  }, 20000);

  it('SP-5 命令有语法错误：不杀 shell，exit_code 非 0，cwd/env 保留', async () => {
    if (!posix) return;
    pool = createAgentShellPool();
    const proj = path.join(root, 'proj');
    await pool.run({ command: 'cd ' + q(proj) + ' && export KEEP=yes' });
    const bad = await pool.run({ command: 'if true; then echo oops' });
    expect(bad.ok).toBe(true);
    expect(bad.exit_code).not.toBe(0);
    expect(bad.cwd).toBe(proj);
    const after = await pool.run({ command: 'printf "%s|%s" "$PWD" "$KEEP"' });
    expect(after.exit_code).toBe(0);
    expect(after.stdout).toBe(proj + '|yes');
  }, 20000);

  it('SP-6 exit 退出 shell：返回退出码与已有输出，下次调用自动重建新 shell（回主目录）', async () => {
    if (!posix) return;
    pool = createAgentShellPool();
    const proj = path.join(root, 'proj');
    await pool.run({ shell: 'tmp', command: 'cd ' + q(proj) });
    const ex = await pool.run({ shell: 'tmp', command: 'echo bye; exit 3' });
    expect(ex.ok).toBe(true);
    expect(ex.exit_code).toBe(3);
    expect(ex.stdout.trim()).toBe('bye');
    expect(ex.cwd).toBe(null);

    const fresh = await pool.run({ shell: 'tmp', command: 'pwd' });
    expect(fresh.ok).toBe(true);
    expect(fresh.exit_code).toBe(0);
    expect(fresh.cwd).toBe(os.homedir());
    expect(fresh.stdout.trim()).toBe(os.homedir());
  }, 20000);

  it('SP-7 超时与中止都会杀掉该 shell 并自愈；预中止不执行命令', async () => {
    if (!posix) return;
    pool = createAgentShellPool();
    const proj = path.join(root, 'proj');
    await pool.run({ command: 'cd ' + q(proj) });
    const started = Date.now();
    const timed = await pool.run({ command: 'sleep 5', timeout_ms: 200 });
    expect(timed.ok).toBe(true);
    expect(timed.timed_out).toBe(true);
    expect(timed.aborted).toBeFalsy();
    expect(timed.cwd).toBe(null);
    expect(Date.now() - started).toBeLessThan(3000);

    const fresh = await pool.run({ command: 'pwd' });
    expect(fresh.exit_code).toBe(0);
    expect(fresh.cwd).toBe(os.homedir());

    const controller = new AbortController();
    const pending = pool.run({ shell: 'ab', command: 'echo start; sleep 5' }, { signal: controller.signal });
    await wait(120);
    controller.abort();
    const aborted = await pending;
    expect(aborted.ok).toBe(true);
    expect(aborted.aborted).toBe(true);
    expect(aborted.timed_out).toBe(false);

    const pre = new AbortController();
    pre.abort();
    const preRes = await pool.run({ shell: 'ab', command: 'echo SHOULD_NOT_RUN' }, { signal: pre.signal });
    expect(preRes.aborted).toBe(true);
    expect(preRes.stdout).toBe('');
  }, 20000);

  it('SP-8 大输出落盘：文件保留供内部排查，回填 fail-closed 不暴露路径；超 4MB 截断不撑爆内存', async () => {
    if (!posix) return;
    pool = createAgentShellPool();
    const proj = path.join(root, 'proj');
    await pool.run({ command: 'cd ' + q(proj) });
    const outFile = path.join(root, 'big.out');
    const r = await pool.run({ command: 'seq 1 3000' }, { outputFile: outFile });
    expect(r.exit_code).toBe(0);
    expect(r.lines).toBe(3000);
    expect(r.output_file).toBe(outFile);
    expect(existsSync(outFile)).toBe(true);
    const msg = formatShellResult(7, r);
    expect(msg).toContain('（输出超过回填预算：共 3000 行 / ');
    expect(msg).toContain('上限 4000 字，本次未返回正文');
    expect(msg).not.toContain('… 省略 ');
    expect(msg.length).toBeLessThan(500);
    expect(msg).not.toContain('完整：');
    expect(msg).not.toContain('继续看：');
    expect(msg).not.toContain(outFile);
    const follow = await pool.run({ command: 'seq 100 159' });
    expect(follow.exit_code).toBe(0);
    expect(follow.cwd).toBe(proj);
    const lines = follow.stdout.trim().split('\n');
    expect(lines).toHaveLength(60);
    expect(lines[0]).toBe('100');
    expect(lines[lines.length - 1]).toBe('159');

    const huge = await pool.run({ command: 'seq 1 1200000' });
    expect(huge.ok).toBe(true);
    expect(huge.exit_code).toBe(0);
    expect(huge.truncated).toBe(true);
    expect(huge.stdout.length).toBeLessThanOrEqual(MAX_SHELL_SPOOL_BYTES + 1024);
    // 截断后协议仍然干净：下一条命令不受影响
    const after = await pool.run({ command: 'echo STILL_OK' });
    expect(after.stdout.trim()).toBe('STILL_OK');
    expect(after.cwd).toBe(proj);
  }, 30000);

  it('SP-9 命名校验与数量上限：非法名字报错；超过上限报 too_many_shells；已有名字仍可复用', async () => {
    if (!posix) return;
    pool = createAgentShellPool();
    const badName = await pool.run({ shell: 'bad name!', command: 'true' });
    expect(badName).toMatchObject({ ok: false, error: 'invalid_shell_name' });
    for (let i = 0; i < MAX_AGENT_SHELLS; i += 1) {
      const r = await pool.run({ shell: 's' + i, command: 'echo OK' });
      expect(r.ok).toBe(true);
      expect(r.shell).toBe('s' + i);
    }
    const over = await pool.run({ shell: 'overflow', command: 'true' });
    expect(over).toMatchObject({ ok: false, error: 'too_many_shells' });
    const reuse = await pool.run({ shell: 's0', command: 'echo STILL' });
    expect(reuse.exit_code).toBe(0);
    expect(reuse.stdout.trim()).toBe('STILL');
  }, 20000);

  it('SP-10 dispose 杀掉 shell 与后台子进程，之后调用返回 shell_pool_disposed', async () => {
    if (!posix) return;
    pool = createAgentShellPool();
    const r = await pool.run({ command: 'echo $$; sleep 30 & echo $!' });
    expect(r.exit_code).toBe(0);
    const pids = r.stdout.trim().split('\n').map(Number);
    expect(pids).toHaveLength(2);
    for (const pid of pids) expect(Number.isInteger(pid) && pid > 0 && alive(pid)).toBe(true);

    pool.dispose();
    await until(() => pids.every((pid) => !alive(pid)), 'shell and background child killed');
    const after = await pool.run({ command: 'echo NOPE' });
    expect(after).toMatchObject({ ok: false, error: 'shell_pool_disposed' });
  }, 20000);

  it('SP-11 命名 shell 的格式头：只有非 main 才追加 [名字]', () => {
    expect(formatShellResult(2, {
      ok: true, exit_code: 0, cwd: '/tmp', shell: 'dev', stdout: 'x\n', stderr: '',
      timed_out: false, aborted: false, truncated: false,
    })).toBe('[2] shell[dev] · exit=0 · cwd=/tmp\nx');
    expect(formatShellResult(3, {
      ok: false, error: 'too_many_shells', shell: 'dev', message: '最多 ' + MAX_AGENT_SHELLS + ' 个命名 shell',
    })).toBe('[3] shell[dev] 失败：too_many_shells · 最多 ' + MAX_AGENT_SHELLS + ' 个命名 shell');
  });
});