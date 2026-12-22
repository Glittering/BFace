// System registration for choosing BFace as the default web browser.
//
// Windows and Linux both discover browsers from per-user registration data, not
// from a command-line switch:
//   * Windows: HKCU\Software\RegisteredApplications + the browser capability
//     block under Software\Clients\StartMenuInternet\BFace;
//   * Linux: an XDG .desktop entry whose MimeType claims x-scheme-handler/http
//     and x-scheme-handler/https.
//
// Keep the formats pure so they can be unit-tested on every platform. The main
// process only writes them on the platform they belong to.

export const WINDOWS_BROWSER_KEY = 'Software\\Clients\\StartMenuInternet\\BFace';
export const WINDOWS_BROWSER_CAPABILITIES_KEY = WINDOWS_BROWSER_KEY + '\\Capabilities';
export const WINDOWS_BROWSER_PROG_ID = 'BFaceHTML';
export const LINUX_DESKTOP_ID = 'bface.desktop';

function requireExecutable(exePath) {
  if (typeof exePath !== 'string' || !exePath.trim()) {
    throw new TypeError('exePath is required');
  }
  return exePath;
}

/**
 * Values that make BFace appear in Windows Settings → Default apps → Web browser.
 * A `valueName` of null means the key's (Default) value. `reg.exe add` can
 * create each nested key; no elevation is needed because everything lives in HKCU.
 */
export function windowsBrowserRegistration(exePath) {
  const exe = requireExecutable(exePath);
  const icon = exe + ',0';
  const openCommand = '"' + exe + '" "%1"';
  const progKey = 'Software\\Classes\\' + WINDOWS_BROWSER_PROG_ID;
  const out = [];
  const add = (key, valueName, value) => out.push({ key, valueName, value });

  add('Software\\RegisteredApplications', 'BFace', WINDOWS_BROWSER_CAPABILITIES_KEY);
  add(WINDOWS_BROWSER_KEY, null, 'BFace');
  add(WINDOWS_BROWSER_CAPABILITIES_KEY, 'ApplicationName', 'BFace');
  add(WINDOWS_BROWSER_CAPABILITIES_KEY, 'ApplicationDescription', 'BFace（双面）——人和 AI 双面共用的浏览器');
  add(WINDOWS_BROWSER_CAPABILITIES_KEY, 'ApplicationIcon', icon);
  add(WINDOWS_BROWSER_CAPABILITIES_KEY + '\\URLAssociations', 'http', WINDOWS_BROWSER_PROG_ID);
  add(WINDOWS_BROWSER_CAPABILITIES_KEY + '\\URLAssociations', 'https', WINDOWS_BROWSER_PROG_ID);
  add(WINDOWS_BROWSER_CAPABILITIES_KEY + '\\StartMenu', 'StartMenuInternet', 'BFace');
  add(WINDOWS_BROWSER_KEY + '\\DefaultIcon', null, icon);
  add(WINDOWS_BROWSER_KEY + '\\shell\\open\\command', null, openCommand);

  add(progKey, null, 'BFace HTML');
  add(progKey, 'URL Protocol', '');
  add(progKey + '\\Application', 'AppUserModelId', 'BFace');
  add(progKey + '\\Application', 'ApplicationName', 'BFace');
  add(progKey + '\\Application', 'ApplicationIcon', icon);
  add(progKey + '\\DefaultIcon', null, icon);
  add(progKey + '\\shell\\open\\command', null, openCommand);
  return out;
}

/**
 * Quote one Exec argument per the XDG Desktop Entry specification.
 * Desktop files are plain text; paths with spaces/quotes/backticks/$ need the
 * specified escaping or launchers split them into impossible arguments.
 */
function desktopExecArg(value) {
  return '"' + String(value)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/`/g, '\\`')
    .replace(/\$/g, '\\$')
    .replace(/%/g, '%%') + '"';
}

export function linuxDesktopEntry(exePath) {
  const exe = requireExecutable(exePath);
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Version=1.0',
    'Name=BFace',
    'GenericName=Web Browser',
    'Comment=BFace（双面）——人和 AI 双面共用',
    'Exec=' + desktopExecArg(exe) + ' %u',
    'Terminal=false',
    'Categories=Network;WebBrowser;',
    // Only URL handlers, not text/html: BFace currently accepts http(s) URLs,
    // so it must not claim local .html files that it would drop on the floor.
    'MimeType=x-scheme-handler/http;x-scheme-handler/https;',
    'NoDisplay=false',
    '',
  ].join('\n');
}

export function linuxDesktopFilePath(env = process.env, home = '') {
  const dataHome = env && env.XDG_DATA_HOME
    ? env.XDG_DATA_HOME
    : (home || env.HOME || '') + '/.local/share';
  return dataHome + '/applications/' + LINUX_DESKTOP_ID;
}
