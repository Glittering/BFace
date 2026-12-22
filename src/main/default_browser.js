// Platform side-effects for the "Default web browser" entry points. The values
// themselves live in src/shared/default_browser.js and are unit-tested there.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  windowsBrowserRegistration,
  linuxDesktopEntry,
  linuxDesktopFilePath,
} from '../shared/default_browser.js';

const execFileAsync = promisify(execFile);

export function windowsRegistryAddArgs(entry) {
  const args = ['add', 'HKCU\\' + entry.key];
  if (entry.valueName === null) args.push('/ve');
  else args.push('/v', entry.valueName);
  args.push('/t', 'REG_SZ', '/d', entry.value, '/f');
  return args;
}

/**
 * Register BFace as a candidate Web browser for the current Windows user.
 * Deliberately writes HKCU only (no elevation) and does not change the user's
 * existing http/https choice: Windows Settings → Default apps lets them choose.
 */
export async function registerWindowsDefaultBrowser(exePath = process.execPath) {
  const entries = windowsBrowserRegistration(exePath);
  let failed = 0;
  let firstError = null;
  for (const entry of entries) {
    const args = windowsRegistryAddArgs(entry);
    try {
      await execFileAsync('reg.exe', args, { windowsHide: true, timeout: 5000 });
    } catch (e) {
      failed += 1;
      if (!firstError) firstError = e;
    }
  }
  return { platform: 'win32', entries: entries.length, failed, error: firstError };
}

/**
 * Write the per-user XDG desktop entry so the desktop's default-browser picker
 * can see BFace. The file name is stable, so a later launch after the portable
 * directory moved refreshes the Exec path without losing the user's selection.
 */
export async function registerLinuxDefaultBrowser(exePath = process.execPath, env = process.env, home = os.homedir()) {
  const target = linuxDesktopFilePath(env, home);
  const dir = path.dirname(target);
  const content = linuxDesktopEntry(exePath);
  await fs.promises.mkdir(dir, { recursive: true });
  let previous = null;
  try { previous = await fs.promises.readFile(target, 'utf8'); } catch (_) { /* first run */ }
  if (previous !== content) await fs.promises.writeFile(target, content, { mode: 0o644 });
  // Refresh the desktop database where the helper exists. Loss of this cache
  // only affects discovery; it is not required to keep the .desktop file.
  try { await execFileAsync('update-desktop-database', [dir], { timeout: 3000 }); } catch (_) {}
  return { platform: 'linux', path: target, changed: previous !== content };
}

export async function registerSystemDefaultBrowser(platform = process.platform, exePath = process.execPath) {
  if (platform === 'win32') return registerWindowsDefaultBrowser(exePath);
  if (platform === 'linux') return registerLinuxDefaultBrowser(exePath);
  return null;
}
