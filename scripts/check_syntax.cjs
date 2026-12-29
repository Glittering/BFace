#!/usr/bin/env node
// scripts/check_syntax.cjs — 对所有 src/**/*.{js,cjs}、scripts/**/*.cjs、bin/**/*.cjs 跑 `node --check`。
// 2026-12-30 加入（S5：语法检查门禁，跨平台，不依赖 shell glob）。
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const roots = [
  { dir: 'src', exts: ['.js', '.cjs'] },
  { dir: 'scripts', exts: ['.cjs'] },
  { dir: 'bin', exts: ['.cjs'] },
];

function walk(dir, exts, out) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full, exts, out);
    else if (exts.includes(path.extname(ent.name))) out.push(full);
  }
}

const files = [];
for (const { dir, exts } of roots) {
  const base = path.join(ROOT, dir);
  if (fs.existsSync(base)) walk(base, exts, files);
}
files.sort();
let failed = 0;
for (const file of files) {
  const r = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (r.status !== 0) {
    failed++;
    console.error(`SYNTAX FAIL: ${path.relative(ROOT, file)}\n${r.stderr}`);
  }
}
console.log(`syntax check: ${files.length} files, ${failed} failed`);
process.exit(failed ? 1 : 0);
