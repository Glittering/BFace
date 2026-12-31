// tests/test_file_reveal.js — mac 上「在文件夹中显示」的调用与失败回报
import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { revealFileInFolder } = require('../src/main/file_reveal.cjs');

describe('revealFileInFolder', () => {
  it('mac 上调用 /usr/bin/open -R 并在成功时返回 ok', async () => {
    const run = vi.fn((cmd, args, opts, cb) => cb(null));
    const shell = { showItemInFolder: vi.fn() };
    const r = await revealFileInFolder('/tmp/a.dmg', { platform: 'darwin', run, shell });
    expect(r).toEqual({ ok: true });
    expect(run).toHaveBeenCalledWith('/usr/bin/open', ['-R', '/tmp/a.dmg'], { timeout: 5000 }, expect.any(Function));
    expect(shell.showItemInFolder).not.toHaveBeenCalled();
  });

  it('mac 上 open -R 失败时回落 shell.showItemInFolder', async () => {
    const run = vi.fn((cmd, args, opts, cb) => cb(new Error('open failed')));
    const shell = { showItemInFolder: vi.fn() };
    const r = await revealFileInFolder('/tmp/a.dmg', { platform: 'darwin', run, shell });
    expect(r).toEqual({ ok: true });
    expect(shell.showItemInFolder).toHaveBeenCalledWith('/tmp/a.dmg');
  });

  it('mac 上 open -R 失败且没有可用的 shell 回落时返回错误', async () => {
    const run = vi.fn((cmd, args, opts, cb) => cb(new Error('open failed')));
    const r = await revealFileInFolder('/tmp/a.dmg', { platform: 'darwin', run, shell: {} });
    expect(r).toEqual({ ok: false, error: 'open failed' });
  });

  it('非 mac 走 shell.showItemInFolder，同步抛错转换为 ok:false', async () => {
    const shell = { showItemInFolder: vi.fn(() => { throw new Error('boom'); }) };
    const r = await revealFileInFolder('C:\\a.dmg', { platform: 'win32', shell });
    expect(shell.showItemInFolder).toHaveBeenCalledWith('C:\\a.dmg');
    expect(r).toEqual({ ok: false, error: 'boom' });
  });
});
