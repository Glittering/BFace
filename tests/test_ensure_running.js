import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ensure = require('../scripts/ensure_running.cjs');

describe('packaged app MCP self-launch', () => {
  const appRoot = '/Applications/BFace.app/Contents/Resources/app.asar';
  const appBinary = '/Applications/BFace.app/Contents/MacOS/BFace';

  it('launches the installed app binary (no app-path arg) when running inside app.asar', () => {
    expect(ensure.packagedSelfLaunch({
      root: appRoot,
      env: {},
      versions: { electron: '45.5.0' },
      execPath: appBinary,
    })).toEqual({ bin: appBinary, args: [], cwd: null });
  });

  it('does not apply to a source checkout, plain Node, or an explicit electron-bin override', () => {
    expect(ensure.packagedSelfLaunch({
      root: '/Users/z/repo', env: {}, versions: { electron: '45.5.0' }, execPath: '/x/Electron',
    })).toBe(null);
    expect(ensure.packagedSelfLaunch({
      root: appRoot, env: {}, versions: {}, execPath: '/usr/bin/node',
    })).toBe(null);
    expect(ensure.packagedSelfLaunch({
      root: appRoot,
      env: { AI_BROWSER_ELECTRON_BIN: '/custom/Electron' },
      versions: { electron: '45.5.0' },
      execPath: appBinary,
    })).toBe(null);
  });
});
