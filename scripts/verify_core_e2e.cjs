#!/usr/bin/env node
// scripts/verify_core_e2e.cjs — 统一跑核心 e2e 套件（CI / release 闸门 / npm run verify）。
//
// 复用 e2e/run_all.cjs：每套件独立端口与可信摘要，任何失败/无摘要/端口被占
// 都以非零退出（fail-closed）。第一个位置参数可覆盖套件列表（逗号分隔），
// 默认 smoke,interact,upload,security,contract。
'use strict';

const { spawnSync } = require('node:child_process');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const argSuites = process.argv[2] && !process.argv[2].startsWith('-') ? process.argv[2] : '';
const suites = argSuites || process.env.E2E_SUITES || 'smoke,interact,upload,security,contract';
const env = {
  ...process.env,
  SUITES: suites,
  BASE_PORT: process.env.BASE_PORT || '9450',
};
delete env.ELECTRON_RUN_AS_NODE;
delete env.NODE_OPTIONS;
if (process.platform === 'linux' && !env.ELECTRON_DISABLE_SANDBOX) env.ELECTRON_DISABLE_SANDBOX = '1';

console.log(`[core-e2e] suites=${suites} basePort=${env.BASE_PORT} platform=${process.platform}`);
const r = spawnSync(process.execPath, [path.join(ROOT, 'e2e', 'run_all.cjs')], {
  cwd: ROOT,
  stdio: 'inherit',
  env,
});
if (r.error) {
  console.error(`[core-e2e] 无法启动：${r.error.message}`);
  process.exit(1);
}
process.exit(r.status === 0 ? 0 : 1);
