// URLs handed to us by the OS (macOS open-url, Windows/Linux command line).
// Only real http(s) links are browser work; flags, files and other schemes stay ignored.

export function externalWebUrl(raw) {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!/^https?:\/\//i.test(value)) return null;
  try {
    const url = new URL(value);
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || !url.hostname) return null;
    return url.href;
  } catch (_) {
    return null;
  }
}

export function externalUrlsFromArgv(argv) {
  if (!Array.isArray(argv)) return [];
  const out = [];
  for (const arg of argv) {
    const url = externalWebUrl(arg);
    if (url && !out.includes(url)) out.push(url);
  }
  return out;
}
