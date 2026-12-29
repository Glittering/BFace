// tests/test_agent_shell.js — AI Agent shell：会话 cwd 探针、落盘与纯文本回填预算。
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, rmSync, existsSync, realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { formatShellResult } from '../src/main/ai_agent_protocol.js';
import { runAgentShell } from '../src/main/system_shell.js';
import {
  SHELL_RESULT_MAX_CHARS,
  SHELL_RESULT_MAX_LINE_CHARS,
} from '../src/shared/shell_limits.js';

const okResult = (over) => ({
  ok: true,
  exit_code: 0,
  cwd: null,
  stdout: '',
  stderr: '',
  timed_out: false,
  aborted: false,
  truncated: false,
  ...over,
});

describe('shell 回填格式（纯文本）', () => {
  it('F-1 小输出：头行带 exit/cwd，正文是原文，不套 JSON', () => {
    const text = formatShellResult(3, okResult({ cwd: '/Users/zhao/BFace', stdout: 'hello\nworld\n' }));
    expect(text).toBe('[3] shell · exit=0 · cwd=/Users/zhao/BFace\nhello\nworld');
    expect(text).not.toContain('"stdout"');
  });

  it('F-2 各种结束态：exit 无 cwd / 超时 / 中止 / cwd 失效 / 工具失败', () => {
    expect(formatShellResult(4, okResult({ exit_code: 3, cwd: null })))
      .toBe('[4] shell · exit=3\n（无输出）');
    expect(formatShellResult(5, okResult({ exit_code: null, timed_out: true, stdout: 'part' })))
      .toBe('[5] shell · 超时\npart');
    expect(formatShellResult(6, okResult({ exit_code: null, aborted: true })))
      .toBe('[6] shell · 已中止\n（无输出）');
    expect(formatShellResult(7, okResult({ cwd: '/Users/zhao', cwd_reset: true, stdout: 'x' })))
      .toBe('[7] shell · exit=0 · cwd=/Users/zhao · 原 cwd 已失效，回退主目录\nx');
    expect(formatShellResult(8, { ok: false, error: 'system_disabled' }))
      .toBe('[8] shell 失败：system_disabled');
    expect(formatShellResult(9, { ok: false, error: 'tool_failed', message: 'boom\nline2' }))
      .toBe('[9] shell 失败：tool_failed · boom line2');
  });

  it('F-3 stderr 单列一块，过长截到 800 字', () => {
    const text = formatShellResult(2, okResult({ stderr: 'ls: nope: No such file\n' }));
    expect(text).toBe('[2] shell · exit=0\n（无输出）\n[stderr]\nls: nope: No such file');
    const long = formatShellResult(2, okResult({ stderr: 'e'.repeat(900) }));
    expect(long).toContain('[stderr]\ne'.repeat(1));
    expect(long).toContain('…（stderr 过长已截断）');
    expect(long.length).toBeLessThan(1000);
  });

  it('F-4 超 4000 字：头重尾轻、给省略行数、落盘路径和下一条 sed 命令', () => {
    const lines = [];
    for (let i = 1; i <= 2000; i += 1) lines.push('line-' + String(i).padStart(4, '0'));
    const text = formatShellResult(18, okResult({
      stdout: lines.join('\n') + '\n',
      output_file: '/tmp/bface-agent-shell-x/18.out',
      lines: 2000,
    }));
    expect(text).toContain('line-0001');
    expect(text).toContain('line-2000');
    expect(text).not.toContain('line-1000');
    expect(text).toMatch(/\n… 省略 \d+ 行 …\n/);
    expect(text).toContain('完整：/tmp/bface-agent-shell-x/18.out');
    expect(text).toContain('（共 2000 行，显示前 ');
    const totalBody = text.length;
    // 头 2800 + 尾 800 + 头尾各多收一行 + 说明文字，远小于原始输出
    expect(totalBody).toBeLessThan(SHELL_RESULT_MAX_CHARS + 1400);
    expect(lines.join('\n').length).toBeGreaterThan(12000);

    const m = text.match(/继续看：sed -n '(\d+),(\d+)p' (\/tmp\/bface-agent-shell-x\/18\.out)/);
    expect(m).toBeTruthy();
    const start = Number(m[1]);
    const end = Number(m[2]);
    expect(start).toBeGreaterThan(1);
    expect(end).toBeLessThan(2000);
    expect(end - start + 1).toBe(60);
  });

  it('F-5 单行超 400 字截断、ANSI 与 CRLF 清洗', () => {
    const line = 'x'.repeat(1000);
    const text = formatShellResult(12, okResult({ stdout: line + '\n' }));
    expect(text).toContain('x'.repeat(SHELL_RESULT_MAX_LINE_CHARS) + ' …[行过长已截断]');
    expect(text).not.toContain('x'.repeat(SHELL_RESULT_MAX_LINE_CHARS + 1));

    const ansi = formatShellResult(13, okResult({ stdout: '\u001b[31mred\u001b[0m\r\nok\r\n' }));
    expect(ansi).toBe('[13] shell · exit=0\nred\nok');
    expect(ansi).not.toContain('\u001b');
  });

  it('F-6 没有落盘文件时（mock / 落盘失败）也照常格式化，只是不给 sed', () => {
    const lines = [];
    for (let i = 1; i <= 2000; i += 1) lines.push('line-' + String(i).padStart(4, '0'));
    const text = formatShellResult(19, okResult({ stdout: lines.join('\n') }));
    expect(text).toMatch(/… 省略 \d+ 行 …/);
    expect(text).not.toContain('完整：');
    expect(text).not.toContain('继续看：');
  });
});

describe('runAgentShell 会话 cwd 与落盘（真实 zsh）', () => {
  let root;
  const posix = process.platform !== 'win32';

  beforeAll(() => {
    root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'bface-agent-sh-')));
  });
  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('I-1 cd 后返回新 cwd，下条调用传回 cwd 时默认就在该目录；子 shell cd 不污染', async () => {
    if (!posix) return;
    const r1 = await runAgentShell({ command: 'cd ' + JSON.stringify(root) + ' && pwd' }, { cwd: os.homedir() });
    expect(r1.ok).toBe(true);
    expect(r1.exit_code).toBe(0);
    expect(r1.cwd).toBe(root);
    expect(r1.stdout.trim()).toBe(root);

    const r2 = await runAgentShell({ command: 'pwd' }, { cwd: r1.cwd });
    expect(r2.cwd).toBe(root);
    expect(r2.stdout.trim()).toBe(root);

    const r3 = await runAgentShell({ command: '(cd /tmp && pwd) && pwd' }, { cwd: root });
    expect(r3.cwd).toBe(root);
    expect(r3.stdout.trim().split('\n').pop()).toBe(root);
  }, 20000);

  it('I-2 exit 不跑探针：用进程退出码，cwd 留空沿用旧值；语法错仍有探针', async () => {
    if (!posix) return;
    const exited = await runAgentShell({ command: 'exit 3' }, { cwd: root });
    expect(exited.exit_code).toBe(3);
    expect(exited.cwd).toBe(null);

    const syntax = await runAgentShell({ command: 'if true; then echo oops' }, { cwd: root });
    expect(syntax.exit_code).not.toBe(0);
    expect(syntax.cwd).toBe(root);
  }, 20000);

  it('I-3 旧的 cwd 已不存在：回退主目录并标记 cwd_reset', async () => {
    if (!posix) return;
    const r = await runAgentShell({ command: 'pwd' }, { cwd: path.join(root, 'gone') });
    expect(r.cwd_reset).toBe(true);
    expect(r.cwd).toBe(os.homedir());
  }, 20000);

  it('I-4 大输出落盘，按回填里的 sed 提示确实能取回中间那段', async () => {
    if (!posix) return;
    const out = path.join(root, '18.out');
    const r = await runAgentShell({ command: 'seq 1 2000' }, { cwd: root, outputFile: out });
    expect(r.truncated).toBe(false);
    expect(r.lines).toBe(2000);
    expect(r.output_file).toBe(out);
    expect(existsSync(out)).toBe(true);

    const text = formatShellResult(18, r);
    const m = text.match(/继续看：sed -n '(\d+),(\d+)p' (.+)/);
    expect(m).toBeTruthy();
    const start = Number(m[1]);
    const end = Number(m[2]);
    const follow = await runAgentShell({ command: m[0].slice('继续看：'.length) }, { cwd: r.cwd });
    expect(follow.exit_code).toBe(0);
    expect(follow.stdout.trim().split('\n')).toHaveLength(end - start + 1);
    expect(follow.stdout.trim().split('\n')[0]).toBe(String(start));
    expect(follow.stdout.trim().split('\n').pop()).toBe(String(end));
  }, 30000);
});
