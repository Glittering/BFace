// tests/test_computer_use.js — BFace 电脑操作助手的 JS 侧桥（不调用真实桌面）。
import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createComputerUseSession, resolveComputerHelperPath } from '../src/main/computer_use.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bface-computer-use-test-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('computer-use helper 桥', () => {
  it('CU-1 显式 helper 路径优先；非 macOS 不自带 helper', () => {
    expect(resolveComputerHelperPath({ AI_BROWSER_COMPUTER_HELPER: '/tmp/x' }, 'darwin')).toBe('/tmp/x');
    expect(resolveComputerHelperPath({ PATH: '' }, 'linux')).toBe('');
  });

  it('CU-2 一行请求 → 一行结果；id 不能被 payload 覆盖', async () => {
    const helper = path.join(tmp, 'fake-helper.cjs');
    fs.writeFileSync(helper, [
      '#!/usr/bin/env node',
      "const readline = require('node:readline');",
      'readline.createInterface({ input: process.stdin }).on(\'line\', (line) => {',
      '  const q = JSON.parse(line);',
      "  if (q.action === 'ping') console.log(JSON.stringify({ id: q.id, ok: true, result: { pong: q.text, id: q.id } }));",
      "  else console.log(JSON.stringify({ id: q.id, ok: false, error: 'nope' }));",
      '});',
    ].join('\n'));
    fs.chmodSync(helper, 0o755);
    const session = createComputerUseSession({ helperPath: helper });
    const ok = await session.call({ action: 'ping', text: 'hi', id: 999999 });
    expect(ok.ok).toBe(true);
    expect(ok.pong).toBe('hi');
    expect(ok.id).not.toBe(999999);
    const bad = await session.call({ action: 'unknown' });
    expect(bad).toEqual({ ok: false, error: 'nope' });
    session.close();
  });
});
