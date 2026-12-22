import { describe, it, expect } from 'vitest';
import { externalWebUrl, externalUrlsFromArgv } from '../src/shared/external_url.js';
import macosBrowserInfo from '../scripts/lib/macos_browser_info.cjs';

describe('系统交给 BFace 的外部链接', () => {
  it('EX-01 只接受 http/https，并规范化 URL', () => {
    expect(externalWebUrl('https://Example.com/a?x=1')).toBe('https://example.com/a?x=1');
    expect(externalWebUrl(' http://example.com/ ')).toBe('http://example.com/');
    expect(externalWebUrl('file:///tmp/a.html')).toBeNull();
    expect(externalWebUrl('javascript:alert(1)')).toBeNull();
    expect(externalWebUrl('--flag')).toBeNull();
    expect(externalWebUrl(null)).toBeNull();
  });

  it('EX-02 从 argv 只提取链接，忽略应用路径、开关与重复项', () => {
    expect(externalUrlsFromArgv([
      '/Applications/BFace.app/Contents/MacOS/BFace',
      '--inspect=9229',
      'https://example.com/a',
      'http://example.com/b?x=1',
      'https://example.com/a',
      '/tmp/local.html',
    ])).toEqual(['https://example.com/a', 'http://example.com/b?x=1']);
  });

  it('EX-03 非数组与非法链接不抛异常', () => {
    expect(externalUrlsFromArgv(null)).toEqual([]);
    expect(externalUrlsFromArgv(['not a url', 'https://'])).toEqual([]);
  });
});

describe('macOS 默认浏览器声明', () => {
  it('MB-01 CFBundleURLTypes 声明 http 和 https', () => {
    expect(macosBrowserInfo.BROWSER_URL_TYPES).toHaveLength(1);
    const item = macosBrowserInfo.BROWSER_URL_TYPES[0];
    expect(item.CFBundleURLName).toBe('Web site URL');
    expect(item.CFBundleURLSchemes).toEqual(['http', 'https']);
  });
});
