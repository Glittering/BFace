// tests/test_text_surface.js — 文本表面 value 规范化纯函数（S2）
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('../src/shared/text_surface.cjs');
const vc = require('../src/shared/value_contract.cjs');

const NB = '\u00a0';
const PAD_LINES = [
  'root@box:/# ls /feiyue',
  'README.md  leap  leap.json  wireproxy  wireproxy.log',
  'root@box:/# /feiyue/leap status',
  'running: hk-x953.appfra.com  proxy=127.0.0.1:7890  allow=lan!',
];
function dsmRaw() {
  const rows = Array.from({ length: 27 }, () => NB.repeat(81));
  rows[2] = PAD_LINES[0] + NB.repeat(81 - PAD_LINES[0].length);
  rows[5] = PAD_LINES[1] + NB.repeat(81 - PAD_LINES[1].length);
  rows[20] = PAD_LINES[2] + NB.repeat(81 - PAD_LINES[2].length);
  rows[24] = PAD_LINES[3] + NB.repeat(81 - PAD_LINES[3].length);
  return rows.join('\n');
}

describe('text_surface 规范化（单一权威）', () => {
  it('TS-N-1 DSM 27×81 网格（2213 码点、4 行有效）→ 169 字、无空行、无 NBSP', () => {
    const raw = dsmRaw();
    expect(raw.length).toBe(2213);
    const norm = ts.normalizeTextSurface(raw);
    expect(norm).toBe(PAD_LINES.join('\n'));
    expect(vc.codePointLength(norm)).toBe(169);
    expect(norm.includes(NB)).toBe(false);
    expect(norm.startsWith('\n')).toBe(false);
    expect(norm).not.toMatch(/\n\s*\n/);
  });

  it('TS-N-2 行尾 NBSP/空白裁剪、内部缩进保留、CRLF 归一、空行丢弃', () => {
    const raw = '  indented  ' + NB + '\r\n' + NB + NB + '\r\n\tnext\t \r\n\r\n';
    expect(ts.normalizeTextSurface(raw)).toBe('  indented\n\tnext');
    expect(ts.normalizeTextSurface('a\r\n\r\nb')).toBe('a\nb');
  });

  it('TS-N-3 全空白输入 → 空串', () => {
    expect(ts.normalizeTextSurface(NB.repeat(100) + '\n ' + NB + '\n')).toBe('');
    expect(ts.normalizeTextSurface('')).toBe('');
    expect(ts.normalizeTextSurface(null)).toBe('');
  });

  it('TS-N-4 超 200 码点时按 code point 截断，不产生孤立 surrogate', () => {
    const lines = [];
    for (let i = 0; i < 5; i++) lines.push(('line' + i + '😀').padEnd(60, 'x') + NB);
    const raw = lines.join('\n');
    const norm = ts.normalizeTextSurface(raw);
    const total = vc.codePointLength(norm);
    expect(total).toBe(5 * 59 + 4);
    const cut = vc.truncateNodeValue(norm, 'e:1', 200);
    expect(vc.codePointLength(cut.value)).toBe(200);
    expect(cut.value_truncated).toBe(true);
    expect(cut.value_full_length).toBe(total);
    expect(cut.value).toContain('😀');
    const last = cut.value.charCodeAt(cut.value.length - 1);
    expect(last >= 0xD800 && last <= 0xDBFF).toBe(false);
  });

  it('TS-N-5 surfaceTailPreview 复用规范化文本，单行仍返回空串', () => {
    expect(ts.surfaceTailPreview('single line', 60)).toBe('');
    const p = ts.surfaceTailPreview(dsmRaw(), 60);
    expect(p.startsWith('\u2026')).toBe(true);
    expect(p).toContain('allow=lan');
    expect(vc.codePointLength(p)).toBeLessThanOrEqual(60);
    expect(p.includes(NB)).toBe(false);
  });
});
