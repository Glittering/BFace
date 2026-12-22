# 发版前状态（2026-12-23 00:02）

- `HEAD`：`69fb5b0`（main），`origin/main` 落后 80 个提交（`0 80`），remote `origin=github.com:Glittering/BFace.git`。
- 已有 tag：`v3.5.1`（远端 tag 存在）；`package.json` version 3.5.1，npm latest 3.5.1；下一个 patch = 3.5.2。
- 认证：`gh` 已登录 Glittering（repo/workflow 等 scope），`npm whoami` = glittering0717，`mcp-publisher` 在 `/opt/homebrew/bin/mcp-publisher`。
- 关键问题：release.cjs 前置检查 `git status --porcelain` 必须为空；工作区有未跟踪 `AGENTS.md` 和 3 个本地 e2e 探针（不属于本次提交），将用 `.git/info/exclude` 仅本地排除。
- 发版脚本：`scripts/release.cjs`：bump 5 处版本 → 发版闸门/全量测试 → commit/tag → push main/dev/tag → gh release → 全平台打包+verify_build → 上传 Release 资产 → npm publish → MCP registry → mac 安装 → 技能同步 → 已安装 App e2e。
- `--platforms=darwin-arm64,darwin-x64,win32-x64,linux-x64` 是四平台列表；win NSIS installer 若本机无 Rosetta 可跳过，只发 portable zip。
- 发版前保存了 7 个用户页签到 `/tmp/bface-release-3.5.2-tabs-before.json`：tab3 ChatGPT active、4/6 空白新标签、5 DeepSeek、7-9 东方财富三页。
- `npm test` 上次结果（v3.5.2 变更后）162 files / 2741 passed；e2e:all 还需本轮实跑。
- 现行 e2e：`npm run e2e:all`，自起隔离端口（BASE_PORT 9410），包含 29+ 套件（smoke、capabilities、network、canvas、modeldiff、audit、nav、focus、interact、upload、view、readcov、window_open、dialog、wrapper、paint、layout、shot、download、multiagent、background、input_routing、icon、app_model、security、contract、lifecycle、profile 等）。
