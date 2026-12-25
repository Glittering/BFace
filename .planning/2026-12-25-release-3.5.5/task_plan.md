# v3.5.5 全平台打包、安装与发布

## 目标

1. 以 `main@304baaa` 为内容发布 v3.5.5：本次包含窗口拖动/原生弹窗修复与提示通知
   生命周期补全。
2. 全平台产物：`darwin-arm64`、`darwin-x64`、`win32-x64`、`linux-x64`，逐平台
   `verify_build` 通过后上传 GitHub Release（+ SHA256SUMS）。
3. `@glittering0717/bface` 与旧包名 `@glittering0717/ai-browser` 发布到 npm；
   发布 MCP registry。
4. 本机安装到 `/Applications/BFace.app`，运行 shipped-app 验收；保留用户数据与登录态。
5. 所有证据落盘；最终把发布记录提交并推送。

## 发布前状态（2026-12-25 22:34）

- 当前版本 3.5.4，计划 bump 到 3.5.5；工作区干净，HEAD `304baaa`。
- 用户正在运行的 dev 实例：pid 24219，port 9223，user-data `~/.ai-browser`，
  5 个标签（active 是本地小游戏）。它持有 same-profile 的 single-instance lock。
  不能在其运行时直接完成安装后启动；本轮先用 `--no-install` 发布，等远端发布完成
  后再有序退出 dev 实例并执行 `install_app.cjs` + 技能同步 + shipped 验收，避免
  把它在 30+ 分钟的发布过程中提前关掉，也避免安装后的新实例被 single-instance
  lock 挡掉。
- 凭据：`gh` 已登录 Glittering；`npm whoami` = glittering0717；`mcp-publisher`
  位于 `/opt/homebrew/bin/mcp-publisher`（旧 JWT 可能过期，必要时需重新 device flow）。
- Rosetta 不可用（`arch -x86_64 /usr/bin/true` exit 1），NSIS 安装器预计无法生成；
  发版脚本按设计降级为只发 Windows 便携 zip（v3.5.4 同样是 4 平台 + SHA256，
  无 Setup.exe）。
- 发布脚本：`scripts/release.cjs`，见其头部注释。`--platforms` 必须显式列全，
  否则只打当前平台。

## 测试证据（发布前）

- `npx vitest run` 全量（本轮改动后）：165 files 中 164 通过、2832 passed；
  唯一 `tests/test_system_shell.js` 的 S-5..S-7 在 165 文件并发下超时失败，
  单独跑该文件 8/8 通过（本轮未改 system_shell），见 `full-vitest.log`。
- 真实 Chromium observation e2e：`node e2e/observation_ws.cjs`（隔离 port 9247、
  隔离 user data）→ PASS=16 FAIL=0（含 document_token / 300ms toast / notice 阻断动作，
  以及导航后旧 token 拒绝），见 `observation-e2e.log`。

## 步骤

1. 提交本计划 + 发版说明（release notes 文件），保持工作区干净。
2. 后台运行 `node scripts/release.cjs patch --platforms=darwin-arm64,darwin-x64,win32-x64,linux-x64 --notes=.planning/2026-12-25-release-3.5.5/release-notes.md --no-install`，完整日志写本目录 `release.log`。
3. 中途若失败按脚本输出的补救/`--resume` 续跑；不重复 bump。
4. 远端核对：gh release 资产齐全 uploaded、npm 两个包名、MCP registry 版本；
   若 MCP registry 因旧 JWT 失败，尝试 device flow 或记录为唯一剩余项。
5. 退出用户 dev 实例（先确保 profile 落盘）→ `node scripts/install_app.cjs`
   → `node scripts/skill.cjs install` → `AI_BROWSER_PORT=9233 node e2e/shipped_ws.cjs`；
   核对 `/Applications/BFace.app` 的 CFBundleShortVersionString=3.5.5。
   恢复用户原来的标签（profile 自动恢复；若丢失则按发版前保存的标题/URL回开）。
6. 把结果/证据写入 `progress.md` / `findings.md`，git commit 并 push。

## 验收标准

- 4 个平台产物构建成功且 `verify_build` 通过；GitHub Release v3.5.5 非 draft/pre，
  所有资产 `uploaded` + SHA256SUMS 存在。
- npm registry 可读到两个包名的 3.5.5。
- MCP registry 显示 `io.github.Glittering/BFace@3.5.5` active；若被外部凭据阻塞，
  给出确切错误与补救命令。
- `/Applications/BFace.app` 版本 3.5.5，shipped_ws PASS>0 且 FAIL=0；用户标签恢复。
- 发布记录 commit 已 push，工作区干净。
