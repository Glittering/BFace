#!/usr/bin/env node
// scripts/install_app.cjs — 把 dist 里的 .app 装到 /Applications，替换旧版本。
//
// # 为什么需要这一步而不是"让用户自己拖"
//
// 本机验证链条是：改代码 → npm/GitHub/MCP 发布 → **桌面 App**。前三步都在
// 自动化里，最后一步靠人手拖拽，于是就有了 2026-10-24 那次事故——所有渠道
// 都是 v2.1.4，用户桌面上的 App 还是 10-19 打的 v1.3.1，看到的现象是"你根本
// 没修好"。只要"装应用"还是一次手工操作，这个漂移就会重复发生。
//
// # 安全约束
//
//   · 不删除任何东西：旧 .app 用 mv 移到临时目录（可回滚），不 rm。
//   · 不碰用户数据：~/.ai-browser（登录态、history）完全不动，所以换版本后
//     仍然是登录状态。
//   · 先退出旧进程再替换，否则 ditto 会写进正在运行的文件里。
//
// 用法：
//   node scripts/install_app.cjs            # 装当前 dist 产物
//   node scripts/install_app.cjs --dry      # 只打印会做什么
'use strict';

const { spawn, spawnSync, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const pkg = require(path.join(ROOT, 'package.json'));
const APP_NAME = pkg.productName || 'BFace';
const TARGET = path.join('/Applications', `${APP_NAME}.app`);
// 改名前的历史安装路径：同 bundle id，不迁走会与 /Applications/BFace.app 撞车。
const LEGACY_TARGETS = ['AI Browser.app', 'bi-browser.app']
  .filter((name) => name !== `${APP_NAME}.app`)
  .map((name) => path.join('/Applications', name));
const dry = process.argv.includes('--dry');

const ok = (m) => console.log(`\x1b[32m✓\x1b[0m ${m}`);
const warn = (m) => console.log(`\x1b[33m!\x1b[0m ${m}`);
const fail = (m) => { console.log(`\x1b[31m✗\x1b[0m ${m}`); process.exit(1); };

function plistVersion(appPath) {
  try {
    return execFileSync('/usr/libexec/PlistBuddy',
      ['-c', 'Print :CFBundleShortVersionString', path.join(appPath, 'Contents', 'Info.plist')],
      { encoding: 'utf8' }).trim();
  } catch { return null; }
}

// ---- 找源 .app -------------------------------------------------------------
const distDir = path.join(ROOT, 'dist');
if (!fs.existsSync(distDir)) fail('dist/ 不存在，先 node scripts/build_dmg.cjs');
let mountedDir = null;
function cleanupMount() {
  if (!mountedDir) return;
  spawnSync('hdiutil', ['detach', mountedDir, '-quiet'], { encoding: 'utf8' });
  try { fs.rmSync(mountedDir, { recursive: true, force: true }); } catch { /* 可留待系统清理 */ }
  mountedDir = null;
}
process.on('exit', cleanupMount);

let srcApp = null;
// 装到本机的产物必须与当前机器架构一致：多平台发版同时打出 arm64 和 x64
// 两份 dmg，Intel Mac 上装 arm64 根本启动不了（不能赌 Rosetta 反向支持）。
const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
const rootDirName = fs.readdirSync(distDir).find((n) => n.endsWith(`-darwin-${arch}`));
if (rootDirName) {
  const candidate = path.join(distDir, rootDirName, `${APP_NAME}.app`);
  if (fs.existsSync(candidate)) srcApp = candidate;
}
if (!srcApp) {
  // 多平台发版最后一步会把 dist/ 重写成 Linux 产物，只把最终 dmg 拷回来；
  // 此时直接挂载对应架构的 dmg 取 .app，不再要求用户重新打一遍 macOS 包。
  const dmg = path.join(distDir, `BFace-${pkg.version}-${arch}.dmg`);
  if (!fs.existsSync(dmg)) fail(`dist/ 里没有 *-darwin-${arch} 目录，也没有 ${path.basename(dmg)}`);
  mountedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bface-dmg-'));
  const m = spawnSync('hdiutil', ['attach', dmg, '-nobrowse', '-readonly', '-mountpoint', mountedDir], { encoding: 'utf8' });
  if (m.status !== 0) fail(`挂载 dmg 失败：${(m.stderr || '').trim()}`);
  const entry = fs.readdirSync(mountedDir).find((n) => n.endsWith('.app'));
  if (!entry) fail(`dmg 里没有 .app：${dmg}`);
  srcApp = path.join(mountedDir, entry);
  console.log(`从 dmg 读取安装源：${dmg}`);
}

const srcVer = plistVersion(srcApp);
if (srcVer !== pkg.version) {
  fail(`dist 里的 app 是 ${srcVer}，package.json 是 ${pkg.version} —— 先重新打包`);
}

// ---- 退出旧进程 -----------------------------------------------------------
// 用 osascript 优雅退出（会 flush profile）；不走 kill -9，避免 SQLite 里的
// 会话/cookie 写一半。
const legacyInstalled = LEGACY_TARGETS.filter((p) => fs.existsSync(p));
if (fs.existsSync(TARGET)) {
  const oldVer = plistVersion(TARGET);
  console.log(`当前已安装：${oldVer || '未知版本'} → 目标：${srcVer}`);
  if (oldVer === srcVer && legacyInstalled.length === 0 && !process.argv.includes('--force')) {
    ok(`已安装的就是 ${srcVer}，无需替换（--force 可强制）`);
    process.exit(0);
  }
  if (dry) { warn('--dry：将退出 App、移走旧包、装新包'); process.exit(0); }
  spawnSync('osascript', ['-e', `tell application "${APP_NAME}" to quit`], { encoding: 'utf8' });
  // 给它 3 秒落盘；仍在跑就按端口找到的进程再等一轮
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 3000);
  try {
    execFileSync('pkill', ['-f', `${TARGET}/Contents/MacOS`]);
  } catch { /* 已经退了 */ }
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1500);
} else if (legacyInstalled.length > 0) {
  const oldVer = plistVersion(legacyInstalled[0]);
  console.log(`检测到旧名称安装：${legacyInstalled[0]}（${oldVer || '未知版本'}）→ 目标：${srcVer}`);
  if (dry) { warn('--dry：将退出旧 App、移走旧包、装新包'); process.exit(0); }
  const oldName = path.basename(legacyInstalled[0], '.app');
  spawnSync('osascript', ['-e', `tell application "${oldName}" to quit`], { encoding: 'utf8' });
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 3000);
  for (const legacy of legacyInstalled) {
    try { execFileSync('pkill', ['-f', `${legacy}/Contents/MacOS`]); } catch { /* 已经退了 */ }
  }
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1500);
}

// ---- 替换 ----------------------------------------------------------------
// ⚠️ 不要 ditto 到活的 TARGET：MCP 客户端会在退出后重连，从 TARGET 路径重生
// 一个 BFace 子进程，复制到一半就会得到 "Operation not permitted" 和半截 .app。
// 先把新包完整复制到 /Applications 同卷的隐藏 staging（不是 .app 名，不会
// 被 LaunchServices 当作一个可启动 bundle），成功后才两次 rename 完成切换。
// 失败时旧包还在，或者从备份恢复；不会留下半截安装。
let backupPath = null;
const stageDir = fs.mkdtempSync(path.join(path.dirname(TARGET), `.${APP_NAME}-install-`));
const stageApp = path.join(stageDir, `${APP_NAME}.app`);
let installError = null;
try {
  const r = spawnSync('ditto', [srcApp, stageApp], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ditto 失败：${(r.stderr || '').trim()}`);
  if (fs.existsSync(TARGET)) {
    // 备份必须以 .bak 结尾，不能留成 .app。原因见原注释：同 bundle id 的备份
    // 会被 LaunchServices 登记，Dock / Finder 可能解析到旧图标那份。
    backupPath = path.join(os.tmpdir(), `${APP_NAME}-${plistVersion(TARGET) || 'old'}-${Date.now()}.app.bak`);
    fs.renameSync(TARGET, backupPath);
  }
  try {
    fs.renameSync(stageApp, TARGET);
  } catch (e) {
    if (backupPath && fs.existsSync(backupPath)) {
      try {
        fs.renameSync(backupPath, TARGET);
        backupPath = null;
      } catch (restoreError) {
        const wrapped = new Error(`${e.message}; 恢复旧包也失败: ${restoreError.message}`);
        wrapped.cause = restoreError;
        throw wrapped;
      }
    }
    throw e;
  }
  if (backupPath) console.log(`旧包已移到 ${backupPath}（可回滚，未被删除；改回 .app 结尾即可）`);
} catch (e) {
  installError = e;
} finally {
  try { fs.rmSync(stageDir, { recursive: true, force: true }); } catch { /* 临时目录可留待系统清理 */ }
}
if (installError) {
  const oldState = backupPath && !fs.existsSync(TARGET)
    ? `旧包备份在 ${backupPath}`
    : '旧包未改动或已恢复';
  fail(`安装失败（${oldState}）：${installError.message}`);
}
if (mountedDir) cleanupMount();
ok(`已安装 ${srcVer} → ${TARGET}`);

// 改名前的旧 .app 与目标是同一个 bundle id，移走避免 LaunchServices 分辨出两份。
for (const legacy of legacyInstalled) {
  if (!fs.existsSync(legacy)) continue;
  const backup = path.join(os.tmpdir(), `${path.basename(legacy, '.app')}-${plistVersion(legacy) || 'old'}-${Date.now()}.app.bak`);
  fs.renameSync(legacy, backup);
  console.log(`旧名称包已移到 ${backup}（可回滚，未被删除；改回 .app 结尾即可）`);
}

// 让 LaunchServices 认准新装这份 —— dist 里那份构建产物已由 build_dmg 注销，
// 这里显式登记 /Applications 的正式副本，避免同 id 解析到别处的旧图标。
spawnSync('/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister',
  ['-f', TARGET], { encoding: 'utf8' });

// ---- 启动 ----------------------------------------------------------------
if (!process.argv.includes('--no-open')) {
  // 不用 `open -g TARGET`：DSH/Hermes 刚从同一路径重生的 MCP 子进程会让
  // LaunchServices 认为 App 已在运行，open 直接返回却不启动 GUI。
  // 直接 spawn App 二进制，带 agent 标志让窗口 showInactive（不抢焦点）。
  // 环境里的 ELECTRON_RUN_AS_NODE 必须清掉，否则又变成 Node 而不是 GUI。
  const env = { ...process.env, AI_BROWSER_LAUNCHED_BY_AGENT: '1' };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(path.join(TARGET, 'Contents', 'MacOS', APP_NAME), [], {
    detached: true,
    stdio: 'ignore',
    env,
  });
  child.unref();
  ok('已启动（不抢前台：要切过去点一下 Dock 图标）');
}
