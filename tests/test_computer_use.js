// tests/test_computer_use.js — CUA MCP 适配层：只验归一和配置，不启动原生辅助程序。
import { describe, it, expect } from 'vitest';
import { normalizeComputerResult, findComputerUseCommand } from '../src/main/computer_use.js';

describe('computer-use MCP adapter', () => {
  it('CUA-1 text 与 image content 分开；image base64 不进入 text', () => {
    const r = normalizeComputerResult({
      content: [
        { type: 'text', text: 'hello' },
        { type: 'image', data: 'AAAA', mimeType: 'image/png' },
        { type: 'text', text: 'world' },
      ],
    });
    expect(r).toEqual({
      ok: true,
      text: 'hello\nworld',
      images: [{ mimeType: 'image/png', data: 'AAAA' }],
    });
  });

  it('CUA-2 MCP isError 转为 ok:false，不伪装成成功', () => {
    expect(normalizeComputerResult({ isError: true, content: [{ type: 'text', text: 'no permission' }] }))
      .toEqual({ ok: false, error: 'computer_error', text: 'no permission' });
  });

  it('CUA-3 只认显式传入的 DSH cua-mcp command；不能悄悄用一个不存在的 shell 命令', () => {
    expect(findComputerUseCommand({ AI_BROWSER_CUA_COMMAND: '/tmp/dsh-test', PATH: '' }, 'linux'))
      .toBe('/tmp/dsh-test');
    expect(findComputerUseCommand({ PATH: '/definitely/no/such/dir' }, 'linux')).toBe('');
  });
});
