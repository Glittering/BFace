#!/usr/bin/env node
'use strict';
// Clone the live BFace profile for a read-only-on-source stress instance.
// The source browser stays open: we copy persistent website state, skip
// regenerable caches/singletons, and take a consistent sqlite snapshot of
// every Cookies DB (a plain file copy while Chromium is writing is not safe).
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const SOURCE = path.resolve(process.argv[2] || path.join(process.env.HOME, '.ai-browser'));
const TARGET = path.resolve(process.argv[3] || '');
if (!process.argv[3]) throw new Error('usage: clone_userdata.cjs <source> <new-target>');
if (!fs.statSync(SOURCE).isDirectory()) throw new Error('source is not a directory');
if (fs.existsSync(TARGET)) throw new Error('target already exists: ' + TARGET);
const rel = path.relative(SOURCE, TARGET);
if (rel === '' || (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel))) {
  throw new Error('target must be outside source');
}
fs.mkdirSync(path.dirname(TARGET), { recursive: true });

const EXCLUDES = [
  'Cache/', 'Code Cache/', 'GPUCache/', 'DawnGraphiteCache/', 'DawnWebGPUCache/',
  'GraphiteDawnCache/', 'Singleton*', 'DevToolsActivePort', 'logs/', 'downloads/',
  'computer-use/', '.update-check.json', 'Crashpad/', '*.log', '*.dmp',
];
const rsyncArgs = ['-a'];
for (const pattern of EXCLUDES) rsyncArgs.push('--exclude=' + pattern);
rsyncArgs.push(SOURCE + '/', TARGET + '/');
try {
  execFileSync('/usr/bin/rsync', rsyncArgs, { stdio: 'pipe' });
} catch (e) {
  // 24 = some files vanished while being copied; everything else is fatal.
  if (e.status !== 24) throw e;
}

function findCookies(dir, depth, out, prefix) {
  if (depth < 0) return;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    const r = path.join(prefix, ent.name);
    if (ent.isFile() && ent.name === 'Cookies') out.push(r);
    else if (ent.isDirectory() && depth > 0) findCookies(p, depth - 1, out, r);
  }
}
const cookieDbs = [];
findCookies(SOURCE, 4, cookieDbs, '');

function q(s) { return '"' + s.replace(/"/g, '""') + '"'; }
let cookieRows = 0;
for (const r of cookieDbs) {
  const src = path.join(SOURCE, r);
  const dst = path.join(TARGET, r);
  for (const suffix of ['', '-journal', '-wal', '-shm']) {
    try { fs.rmSync(dst + suffix, { force: true }); } catch {}
  }
  if (src === SOURCE || src) {
    try {
      execFileSync('/usr/bin/sqlite3', [src, '.timeout 5000', '.backup ' + q(dst)], { stdio: 'pipe' });
    } catch (e) {
      throw new Error('cookie snapshot failed for ' + r + ': ' + String(e.message || e));
    }
  }
  const n = execFileSync('/usr/bin/sqlite3', [dst, 'select count(*) from cookies;'], { encoding: 'utf8' }).trim();
  cookieRows += Number(n);
  console.log('cookie snapshot', r, 'rows=' + n);
}

// Never leave the source's singleton markers in the clone.
for (const ent of fs.readdirSync(TARGET)) {
  if (ent.startsWith('Singleton') || ent === 'DevToolsActivePort') {
    fs.rmSync(path.join(TARGET, ent), { recursive: true, force: true });
  }
}
console.log(JSON.stringify({
  source: SOURCE,
  target: TARGET,
  cookie_dbs: cookieDbs.length,
  cookie_rows: cookieRows,
}, null, 2));
