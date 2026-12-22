/**
 * Update the color of an already-loaded, app-owned background document.
 * Color is state, not navigation: keep the WebContents/document identity stable.
 */
export function updateBackgroundDocument(webContents, color) {
  const value = String(color || '');
  if (!value || !webContents || typeof webContents.executeJavaScript !== 'function') {
    return false;
  }
  if (typeof webContents.isDestroyed === 'function' && webContents.isDestroyed()) {
    return false;
  }

  const script = `(() => {
    const color = ${JSON.stringify(value)};
    const root = document.documentElement;
    const body = document.body;
    if (root) root.style.backgroundColor = color;
    if (body) {
      body.style.margin = '0';
      body.style.backgroundColor = color;
    }
    return true;
  })()`;

  try {
    const pending = webContents.executeJavaScript(script);
    if (pending && typeof pending.catch === 'function') pending.catch(() => {});
    return true;
  } catch (_) {
    return false;
  }
}
