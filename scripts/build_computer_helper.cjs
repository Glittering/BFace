#!/usr/bin/env node
// Build only the small native macOS helper used by main/computer_use.js.
// Kept separate from npm-start so Electron packaging can place the binary
// outside app.asar (a binary inside an asar archive cannot be executed).
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const source = path.join(root, 'native', 'computer_use_macos.swift');
const output = path.join(root, 'build', 'computer-use-helper');

function buildComputerHelper(options = {}) {
  const platform = options.platform || process.platform;
  const arch = options.arch || process.arch;
  if (platform !== 'darwin') return false;
  if (!fs.existsSync(source)) throw new Error('missing ' + source);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  const temp = output + '.' + process.pid + '.tmp';
  const target = arch === 'x64' ? 'x86_64-apple-macos13.0' : `${arch}-apple-macos13.0`;
  const result = spawnSync('xcrun', [
    'swiftc', '-O', '-target', target, '-o', temp, source,
  ], { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    try { fs.rmSync(temp, { force: true }); } catch (_) { /* 编译失败临时文件 */ }
    throw new Error('swiftc exited with ' + result.status);
  }
  fs.chmodSync(temp, 0o755);
  fs.renameSync(temp, output);
  return true;
}

module.exports = { buildComputerHelper, source, output };

if (require.main === module) {
  const arg = process.argv.indexOf('--arch');
  const arch = arg >= 0 ? process.argv[arg + 1] : process.arch;
  if (buildComputerHelper({ arch })) console.log('[build:computer] ' + output);
}
