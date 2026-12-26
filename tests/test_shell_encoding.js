// tests/test_shell_encoding.js — Windows shell 输出字节解码：UTF-8 优先、按行回退控制台代码页。
import { describe, it, expect } from 'vitest';
import { decodeShellOutput, parseConsoleCodePage } from '../src/main/system_shell.js';

const hex = (text) => Buffer.from(text.replace(/\s+/g, ''), 'hex');

describe('Windows shell 输出解码', () => {
  it('E-1 CP936（cmd 中文 Windows 默认）字节解为中文', () => {
    expect(decodeShellOutput(hex('D6 D0 CE C4'), { codePage: 936 })).toBe('中文');
  });

  it('E-2 合法 UTF-8 原样通过（含 BOM、换行、emoji）', () => {
    const text = '\uFEFF第一行 😀\r\nsecond\n';
    expect(decodeShellOutput(Buffer.from(text, 'utf8'), { codePage: 936 })).toBe(text);
  });

  it('E-3 同一 stdout 中 GBK 行与 UTF-8 行各自正确，CRLF 保留', () => {
    const buf = Buffer.concat([
      hex('D6 D0 CE C4 0D 0A'),
      Buffer.from('UTF-8 行 😀\r\n', 'utf8'),
      hex('C4 E3 BA C3 0A'),
    ]);
    expect(decodeShellOutput(buf, { codePage: 936 })).toBe('中文\r\nUTF-8 行 😀\r\n你好\n');
  });

  it('E-4 无 codePage / 65001 / 未知 codePage 时保持旧的 UTF-8 解码', () => {
    const gbk = hex('D6 D0 CE C4');
    expect(decodeShellOutput(gbk)).toBe(gbk.toString('utf8'));
    expect(decodeShellOutput(gbk, { codePage: 65001 })).toBe(gbk.toString('utf8'));
    expect(decodeShellOutput(gbk, { codePage: 12345 })).toBe(gbk.toString('utf8'));
    expect(decodeShellOutput(gbk, { codePage: 0 })).toBe(gbk.toString('utf8'));
    expect(decodeShellOutput(Buffer.alloc(0), { codePage: 936 })).toBe('');
  });

  it('E-5 其他 OEM/ANSI 代码页可解（CP437/CP850/CP1252）', () => {
    expect(decodeShellOutput(Buffer.from([0x82]), { codePage: 437 })).toBe('é');
    expect(decodeShellOutput(Buffer.from([0x81]), { codePage: 850 })).toBe('ü');
    expect(decodeShellOutput(Buffer.from([0x80]), { codePage: 1252 })).toBe('€');
  });

  it('E-6 截断切在 UTF-8 多字节字符中间时丢掉不完整尾字节，不误判为 GBK', () => {
    const cutMid = Buffer.from('中文', 'utf8').subarray(0, 4); // 中 + E6
    expect(decodeShellOutput(cutMid, { codePage: 936, truncated: true })).toBe('中');
    expect(decodeShellOutput(cutMid, { codePage: 936, truncated: false })).not.toBe('中');
    const mixed = Buffer.concat([Buffer.from('中文\n', 'utf8'), cutMid]);
    expect(decodeShellOutput(mixed, { codePage: 936, truncated: true })).toBe('中文\n中');
  });

  it('E-7 截断时合法 GBK 尾行仍按 CP936 解，不因尾部残缺而丢失', () => {
    expect(decodeShellOutput(hex('D6 D0 CE C4 0A C4 E3'), { codePage: 936, truncated: true }))
      .toBe('中文\n你');
    expect(decodeShellOutput(hex('D6 D0'), { codePage: 936, truncated: true })).toBe('中');
  });

  it('E-8 chcp 输出解析（英文/中文系统、65001、非法/缺失）', () => {
    expect(parseConsoleCodePage('Active code page: 936\r\n')).toBe(936);
    expect(parseConsoleCodePage('活动代码页: 936\r\n')).toBe(936);
    expect(parseConsoleCodePage('Active code page: 65001\r\n')).toBe(65001);
    expect(parseConsoleCodePage('Active code page: 99999')).toBe(0);
    expect(parseConsoleCodePage('chcp: not recognized')).toBe(0);
    expect(parseConsoleCodePage('')).toBe(0);
  });
});
