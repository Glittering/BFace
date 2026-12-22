import { describe, it, expect, vi } from 'vitest';
import { updateBackgroundDocument } from '../src/shared/background_surface.js';

describe('background surface document updates', () => {
  it('updates the existing document root and body without navigation', () => {
    const webContents = {
      executeJavaScript: vi.fn(() => Promise.resolve(true)),
      loadURL: vi.fn(),
    };

    expect(updateBackgroundDocument(webContents, '#1D181A')).toBe(true);

    expect(webContents.loadURL).not.toHaveBeenCalled();
    expect(webContents.executeJavaScript).toHaveBeenCalledTimes(1);
    const script = webContents.executeJavaScript.mock.calls[0][0];
    expect(script).toContain('document.documentElement');
    expect(script).toContain('document.body');
    expect(script).toContain('#1D181A');
  });

  it('serializes the color as a JavaScript string literal', () => {
    const webContents = { executeJavaScript: vi.fn(() => Promise.resolve(true)) };
    const color = '");window.__injected=true;//';

    expect(updateBackgroundDocument(webContents, color)).toBe(true);
    expect(webContents.executeJavaScript.mock.calls[0][0]).toContain(JSON.stringify(color));
  });

  it('contains synchronous failures and asynchronous renderer rejection', async () => {
    expect(updateBackgroundDocument(null, '#000000')).toBe(false);
    expect(updateBackgroundDocument({
      isDestroyed: () => true,
      executeJavaScript: vi.fn(),
    }, '#000000')).toBe(false);
    expect(updateBackgroundDocument({ executeJavaScript: () => { throw new Error('destroyed'); } }, '#000000')).toBe(false);

    const webContents = { executeJavaScript: vi.fn(() => Promise.reject(new Error('renderer gone'))) };
    expect(updateBackgroundDocument(webContents, '#000000')).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
});
