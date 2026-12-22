import { describe, it, expect } from 'vitest';
import {
  windowsBrowserRegistration,
  linuxDesktopEntry,
  linuxDesktopFilePath,
  WINDOWS_BROWSER_PROG_ID,
} from '../src/shared/default_browser.js';
import { windowsRegistryAddArgs, registerLinuxDefaultBrowser } from '../src/main/default_browser.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function valueOf(entries, key, valueName) {
  const hit = entries.find((e) => e.key === key && e.valueName === valueName);
  return hit ? hit.value : undefined;
}

describe('Windows 默认浏览器注册描述', () => {
  it('WB-01 声明 BFace 为 Web 浏览器，并把 http/https 关联到 ProgID', () => {
    const entries = windowsBrowserRegistration('C:\\Program Files\\BFace\\BFace.exe');
    expect(valueOf(entries, 'Software\\RegisteredApplications', 'BFace'))
      .toBe('Software\\Clients\\StartMenuInternet\\BFace\\Capabilities');
    expect(valueOf(entries, 'Software\\Clients\\StartMenuInternet\\BFace\\Capabilities', 'ApplicationName')).toBe('BFace');
    expect(valueOf(entries, 'Software\\Clients\\StartMenuInternet\\BFace\\Capabilities\\URLAssociations', 'http'))
      .toBe(WINDOWS_BROWSER_PROG_ID);
    expect(valueOf(entries, 'Software\\Clients\\StartMenuInternet\\BFace\\Capabilities\\URLAssociations', 'https'))
      .toBe(WINDOWS_BROWSER_PROG_ID);
  });

  it('WB-02 打开命令是带引号的 exe + "%1"，并注册 BFaceHTML 类', () => {
    const exe = 'C:\\Program Files\\BFace\\BFace.exe';
    const entries = windowsBrowserRegistration(exe);
    const command = '"' + exe + '" "%1"';
    expect(valueOf(entries, 'Software\\Clients\\StartMenuInternet\\BFace\\shell\\open\\command', null)).toBe(command);
    expect(valueOf(entries, 'Software\\Classes\\BFaceHTML\\shell\\open\\command', null)).toBe(command);
    expect(valueOf(entries, 'Software\\Classes\\BFaceHTML', 'URL Protocol')).toBe('');
    expect(valueOf(entries, 'Software\\Clients\\StartMenuInternet\\BFace\\DefaultIcon', null)).toBe(exe + ',0');
  });

  it('WB-03 reg.exe 参数：有名字用 /v，默认值用 /ve', () => {
    const entries = windowsBrowserRegistration('C:\\BFace\\BFace.exe');
    expect(windowsRegistryAddArgs(entries.find((e) => e.valueName === 'BFace')))
      .toEqual(['add', 'HKCU\\Software\\RegisteredApplications', '/v', 'BFace', '/t', 'REG_SZ', '/d',
        'Software\\Clients\\StartMenuInternet\\BFace\\Capabilities', '/f']);
    expect(windowsRegistryAddArgs(entries.find((e) => e.key === 'Software\\Clients\\StartMenuInternet\\BFace' && e.valueName === null)))
      .toEqual(['add', 'HKCU\\Software\\Clients\\StartMenuInternet\\BFace', '/ve', '/t', 'REG_SZ', '/d', 'BFace', '/f']);
  });
});

describe('Linux .desktop 默认浏览器声明', () => {
  it('LX-01 声明 http/https MIME handler，且不宣称处理本地 html 文件', () => {
    const text = linuxDesktopEntry('/opt/BFace/BFace');
    expect(text).toContain('Type=Application');
    expect(text).toContain('Exec="/opt/BFace/BFace" %u');
    expect(text).toContain('Categories=Network;WebBrowser;');
    expect(text).toContain('MimeType=x-scheme-handler/http;x-scheme-handler/https;');
    expect(text).not.toContain('text/html');
  });

  it('LX-02 路径含空格/引号/美元符号时 Exec 参数按 Desktop Entry 规则转义', () => {
    const text = linuxDesktopEntry('/opt/B Face/$app');
    expect(text).toContain('Exec="/opt/B Face/\\$app" %u');
  });

  it('LX-03 用户 XDG_DATA_HOME 优先，默认 ~/.local/share', () => {
    expect(linuxDesktopFilePath({ XDG_DATA_HOME: '/custom/data' }, '/home/me'))
      .toBe('/custom/data/applications/bface.desktop');
    expect(linuxDesktopFilePath({}, '/home/me')).toBe('/home/me/.local/share/applications/bface.desktop');
  });

  it('LX-04 写入临时 XDG_DATA_HOME，下一次同路径同内容不重写', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bface-default-browser-'));
    try {
      const r1 = await registerLinuxDefaultBrowser('/opt/BFace/BFace', { XDG_DATA_HOME: root }, '/tmp/unused-home');
      expect(r1.path).toBe(path.join(root, 'applications', 'bface.desktop'));
      expect(fs.readFileSync(r1.path, 'utf8')).toContain('Exec="/opt/BFace/BFace" %u');
      const r2 = await registerLinuxDefaultBrowser('/opt/BFace/BFace', { XDG_DATA_HOME: root }, '/tmp/unused-home');
      expect(r2.changed).toBe(false);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
