'use strict';

const { execFile } = require('node:child_process');

// Reveal a file in the OS file manager and report whether the call could be made.
// macOS uses `open -R` (Finder foregrounds even when launched from an accessory app),
// falling back to Electron shell.showItemInFolder. Dependencies are injectable for tests.
function revealFileInFolder(fullPath, opts = {}) {
  const platform = opts.platform || process.platform;
  const run = opts.run || execFile;
  let shell = opts.shell;
  if (!shell) {
    try { shell = require('electron').shell; } catch (_) { shell = null; }
  }
  return new Promise((resolve) => {
    const fail = (error) => resolve({
      ok: false,
      error: String((error && error.message) || error || 'reveal_failed'),
    });
    if (platform === 'darwin' && typeof run === 'function') {
      run('/usr/bin/open', ['-R', fullPath], { timeout: 5000 }, (err) => {
        if (!err) return resolve({ ok: true });
        try {
          if (!shell || typeof shell.showItemInFolder !== 'function') return fail(err);
          shell.showItemInFolder(fullPath);
          resolve({ ok: true });
        } catch (e) {
          fail(err || e);
        }
      });
      return;
    }
    try {
      if (!shell || typeof shell.showItemInFolder !== 'function') return fail(new Error('shell_unavailable'));
      shell.showItemInFolder(fullPath);
      resolve({ ok: true });
    } catch (e) {
      fail(e);
    }
  });
}

module.exports = { revealFileInFolder };
