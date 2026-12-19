# Findings — 证据

## F1 运行身份把源码哈希当硬门槛（共享被切断）

- `src/shared/runtime_identity.cjs:14` `BUILD_ROOTS = ['bin','scripts','skills','src']`；
  `:68` `buildId()` 对 package.json + 这些目录全部文件做 sha256；`:110` 放进运行身份。
- `:140` 比较字段为 `['version','build_id','protocol_version','user_data_id']`；
  `src/main/ws_server.js:219-227` 任一不一致即 `runtime_mismatch`；
  `:333-343` 该连接后续所有请求都被 `-32002` 拦下。
- 客户端同样硬失败：`src/main/mcp_ws.js:109-115`、`scripts/cli_call.cjs` 的 hello 分支。
- 实测：并发会话 00:57 改了 package.json 后，旧的两个 dev 浏览器（9224/9233）
  `bface status` 返回 `runtime_mismatch`；而 9223（重启后/当前身份）正常。
  这不是安全边界，而是把“改一行脚本 / 升级一个补丁版本 / 不同安装源”都变成不能共享。
- 该门槛来自 9d9b9f5 (2026-12-14, “harden runtime identity”)；旧 ai-browser 时期没有，
  所以以前多个 agent 都能接同一个浏览器。

## F2 生命周期归客户端所有

- `src/main/mcp_tools.js:413-418` 公开 `browse_quit`；`src/main/mcp_server.js:523-527`
  任意 MCP 调用 `ui.quit`。
- `src/main/ws_server.js:1585-1587` 注释明说 “The agent owns the browser lifecycle”。
- 一个 agent 退出会把所有 agent 和人的共用窗口干掉，下一个 agent 只能由 `ensureRunning`
  重新起一个：现象就是“每个 agent 一个浏览器”，且会打断别人/人的登录现场。
- `README.md:639-640`、`llms-install.md:237,249` 还在教 agent “task finished 时 quit”。

## F3 DSH 当前 MCP 是临时源码桥，而且已经失效

- `~/.dsh/profiles/desktop/cordis.patch.yml:337-352` 的 `dsh-ai-browser-readonly`
  指向 `/Users/Zhuanz/.local/share/dsh-requested/browser-readonly.cjs`，
  `NODE_PATH=/Applications/AI Browser.app/...`，而该 App 已改名为 BFace 不存在。
- 该 helper `browser-readonly.cjs:8-22` 用 `readFileSync(app + '/src/main/mcp_tools.js')`
  正则 `eval` 出三个只读工具 schema；强依赖内部源码布局，不是稳定 API。
- 实测该 entry 不在 `cordis_inspect Config.listConfigs` 中（未挂载），当前工具表也没有
  任何 `browse_*`：所以 agent 只能退回源码 CLI，正是“脱离不了源码”。

## F4 Skill 装不到 DSH，留下 2.9.5 旧手册

- `scripts/skill.cjs:45-50` TARGETS 只有 WorkBuddy / Claude Code / Codex / Trae CN；
  DSH 读取的 `~/.agents/skills` 不在其中。
- 本机 `~/.agents/skills/ai-browser/.ai-browser-skill` 与 content-publish 的 marker
  仍是 `ai-browser 2.9.5 ...`；包已是 3.5.0 (并改名 bface)，DSH 技能目录仍是旧说明。
- `scripts/skill.cjs:125-136 removeOrphans` 会删带托管 marker 的旧名目录（若目标被识别），
  所以把 `~/.agents/skills` 加进 TARGETS 即可迁移 `ai-browser` → `bface`。

## F5 文档里还挂“每 Agent 一个独立 Worker”为已批准

- `docs/product/DECISIONS.md` D-016 (ACCEPTED) 写 “每个 Agent 一个独立 Worker 容器”；
  `docs/product/STATE.json` 还有 `implementation_authorization:
  AUTHORIZED_FOR_PER_AGENT_DOCKER_WORKERS_AND_SECURE_REMOTE_MCP`，但同文件
  `current_operational_scope` 与 ROADMAP 又写单实例、暂停 per-Agent Worker。
- 自动 per-Agent 浏览器不在普通代码里（多 agent 的 e2e 共享一个），但产品口径会引导继续扩建。

## F6 已安装 App 的 MCP 在浏览器没开时无法自行拉起（源码依赖）

- `scripts/ensure_running.cjs:146-151` 在未设 `AI_BROWSER_ELECTRON_BIN` 时调
  `resolveElectronBinary()`，后者 `require.resolve('electron/package.json')`；
  安装包构建有意剔除 `node_modules/electron`（`scripts/build_dmg.cjs` ignore），
  app.asar 内又有 `scripts/ensure_running.cjs` 可被 Electron-as-Node 的 MCP server 调用。
- 结果：从已安装 App 启动 MCP（`ELECTRON_RUN_AS_NODE=1 /Applications/BFace.app/... mcp_server.js`）
  在浏览器没运行时永远找不到 electron（提示 npm install），调用等待 60s/120s 后超时。
  用户被迫把 MCP 指向源码 checkout 或另外跑一个 npm 包 —— 这就是“系统脱离不了源码”。
- 修复：在 asar 内运行时直接以 `process.execPath`（已安装 App 二进制）无参启动，
  不传 app 路径、不设 cwd=asar、删 `ELECTRON_RUN_AS_NODE`；LaunchServices 兜底同样不传 `--args root`。
  实测从重建后的 App 的 MCP 自动拉起成功（隔离端口 9336）。

## F7 `~/.agents/skills` 迁移结果与 /Applications 更新

- 修复后 DSH 技能目录为 `bface, content-publish, read-webpage`（3.5.0），旧 `ai-browser` 已删除。
- DSH profile patch 中旧 bridge 行从未被 `insert`（普通 id 覆盖不存在条目 = 无效），所以之前
  `cordis_inspect Config.listConfigs` 根本没有它；改成 `- insert:` 后被 DSH HMR 挂载。
- 安装新 App 后 MCP server 从新 app.asar 重启，DSH 广播的 on-demand 工具已从 18 个（含
  browse_quit）变成 17 个（无 browse_quit）。

## F8 其他客户端也还固定在源码路径

- `~/.claude.json` 的 `mcpServers.ai-browser`：`command: node`, args 指向
  `/Users/Zhuanz/Documents/trae_projects/ai-browser/src/main/mcp_server.js`。
- `~/.codex/config.toml` 的 `[mcp_servers.ai-browser]` 同样指向该源码路径。
- `~/.hermes/config.yaml` 的 `mcp_servers.ai-browser` 同样；Hermes 的旧 client 进程 pid 29018
  一直从源码运行。
- 已全部切到 `/Applications/BFace.app/Contents/MacOS/BFace` +
  `/Applications/BFace.app/Contents/Resources/app.asar/src/main/mcp_server.js` +
  `ELECTRON_RUN_AS_NODE=1`。Hermes 的 `hermes mcp add` 有 argparse 坑：`--env` 必须放在
  `--args` 前面，否则 `--args nargs='+'` 会吞掉 `--env ELECTRON_RUN_AS_NODE=1` 变参数，
  导致以 GUI 主进程启动并打印 “another BFace instance is already running”；按正确顺序
  重加后显示 “Connected! Found 17 tool(s)”，进程 55689 走 App。Claude/Codex 的配置已
  改成同样形式（Claude JSON 验证通过；Codex TOML 为合法 `[mcp_servers.ai-browser.env]`）。

## F9 install_app 换包竞态（复审后修）

- 旧 `scripts/install_app.cjs`：退出旧 App 后把旧包 rename 走，然后 `ditto src → /Applications/BFace.app`。
  但 DSH/Hermes 的 stdio MCP 子进程会在退出后自动重生，若复制开始前/中途从 TARGET 路径
  又起了进程，macOS 会拒绝写入正在运行的 bundle：实测 `ditto: ... Operation not permitted`，
  并留下不完整的 `/Applications/BFace.app`。
- 修复：`ditto` 先复制到 `/Applications` 同卷的隐藏 staging 目录（不是可启动 `.app` 路径），
  成功后才 rename 旧包到备份、再把 staged `.app` rename 成 TARGET；失败时旧包原样保留/自动恢复，
  staging 在 finally 清理。启动不再用会被同 bundle 的 MCP 子进程挡住的 `open -g`，
  改为直接 spawn App 二进制并带 `AI_BROWSER_LAUNCHED_BY_AGENT=1`（showInactive，不抢焦点），
  清掉 `ELECTRON_RUN_AS_NODE`。
- 验证：重建 dist 后 `node scripts/install_app.cjs --force` 成功；/Applications/BFace.app
  新 build_id 7729fd… 运行于 9223（pid 68996），无残留 `.BFace-install-*` staging，
  窗口可见且不抢焦点。

## F10 DSH 只读模式的决定（复审后）

- 旧 `browser-readonly.cjs` 是上一轮为绕过“没有官方可用的 DSH MCP 配置”手写的临时桥
  （名字/注释是只读意图，实际因配置没 insert 未挂载 = 0 个工具；并没有形成可依赖的只读契约）。
- 本轮结论：**不新增 DSH 专用只读层/不恢复源码桥**。DSH 是通用 agent，应该用正式 MCP；
  通用权限/审批/沙箱已由 DSH 自己管理；更细的 per-tool 限制是宿主策略，不该塞进 BFace
  （DSH 有通用 `ctx.tools.restrict(filter)` 能力，需要时由 preset/plugin 做，不需要复制一个桥）。
- 若以后产品明确要“只读浏览”，应先有真正的需求/威胁模型，再在正式 MCP 上做通用 allowlist，
  不手写读取 app.asar 源码 schema 的桥。

## F11 BUG7-2 是陈旧判据，不是产品回退

- `tests/test_bug7_nav_state_cleanup.js` 的 BUG7-2 对所有 NAV_EVENTS 禁止 index.js 出现任意
  `wc.on('<event>', …)`；但 08c06896 为“标签栏加载圈 / 音频标记立即刷新”在
  `pageManager.onTabCreated` 里挂了 `refreshTabChrome` 到 did-start/stop-loading
  （`src/main/index.js:1717-1720`）。这是独立副作用，不写地址栏状态、不经过 navFollower。
- 所以改了测试而不是回退 UI：BUG7-1 加强为必须 `createNavFollower({ push: pushNavState })`；
  BUG7-2 只豁免 `wc.on(..., refreshTabChrome)` 的行（按 handler 名过滤，不是整段跳过），
  其余 NAV_EVENTS 的 wc.on 仍由 nav_follow 独占。`test_nav_follow` 的行为判据（幂等、
  A→B→A 监听数=1）不变且已通过。复跑 bug7 + nav_follow：10/10 通过。

## 运行现场（只读观测）

- 9223: `/Applications/BFace.app` pid 49883，`~/.ai-browser`，正在被用户使用；
- 9224: 源码 `npm start` pid 27358，`~/.ai-browser-dev2`（测试遗留）；
- 9233: 源码 ensure 启动 pid 28187，`~/.ai-browser-dev3`（测试遗留）；
- 后两个目前 `runtime_mismatch`，是过去测试留下的，不是用户要的架构。
