// Vitest globalSetup：确保 build/icon.png 存在。
// 正常 `npm test` 由 pretest 生成；但直接 `npx vitest run` 不会触发 pretest，
// tests/test_icon_geometry.js 的 ICON-04..05 会因缺少产物而失败（2026-12-30 修复）。
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PNG = path.join(ROOT, 'build', 'icon.png');
const DOCK = path.join(ROOT, 'build', 'icon-dock.png');

export default function ensureIconArtifacts() {
  if (fs.existsSync(PNG) && fs.existsSync(DOCK)) return;
  if (!fs.existsSync(PNG)) {
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'render_icon.cjs'), '--png-only'], {
      cwd: ROOT,
      stdio: 'inherit',
      env,
    });
  }
  if (!fs.existsSync(PNG)) {
    throw new Error('build/icon.png 生成失败：请先运行 `npm run icons -- --png-only`');
  }
  if (!fs.existsSync(DOCK)) {
    throw new Error('build/icon-dock.png 缺失：请运行 `npm run icons` 重建图标产物');
  }
}
