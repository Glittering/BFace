# 任务计划：恢复“一个共享 BFace”，并让 MCP / Skill 脱离源码运行

## 目标

1. 多个 agent / 多次会话 / 多个 MCP 进程默认只连同一个 BFace 浏览器；各自用标签组 / profile 隔离，**不各开浏览器**。
2. 使用方式不依赖 git checkout：安装的 App / npm 包 / 已安装 Skill 就能提供 MCP 与操作手册。
3. 先定位，再按第一性原理改根因，不用“多开”绕过问题。

## 不变边界

- 不改坏其他并发会话的工作区改动（尤其是当前未提交的 `package.json`、`src/main/*` 绘制修复）。
- 不杀用户正在使用的 9223 生产浏览器 / 不关用户标签。
- 验证用隔离端口 / 隔离 userData；不把测试浏览器留在后台。
- 不把“每个 agent 一个独立浏览器/容器”作为默认架构；需要时仍可用现有显式隔离能力。

## 已知根因（证据见 findings.md）

- F1 运行身份把**整棵源码内容哈希**（含 package.json）当硬门槛；任何编辑/升级/不同安装源都 `runtime_mismatch`，共享被切断。
- F2 `browse_quit` / `ui.quit` 把共享浏览器生命周期交给任意一个客户端；一个 agent 退出，下一个只能再拉起一个。
- F3 DSH 的 MCP 仍是临时 `browser-readonly.cjs` + 不存在的 `/Applications/AI Browser.app` + 读 app.asar 内源码正则；改名/升级即失效，且只读。
- F4 `bface skill install` 不认 DSH 的 `~/.agents/skills`，那里还留着 2.9.5 旧技能；新会话读到的说明与当前版本脱节。
- F5 产品文档 / 状态里仍把“每 Agent 独立 Worker”标为已批准目标，与当前“单实例共享”事实冲突。
- F6 已安装 App 的 MCP 在浏览器没开时找不到 `electron` 包（安装包刻意剔除），无法自行拉起，仍依赖源码/npm。

## 阶段

| # | 阶段 | 状态 |
|---|---|---|
| P1 | 复现与定位：多实例来源、身份门槛、退出路径、DSH 配置、技能漂移 | complete |
| P2 | 设计最小根因修复：身份兼容契约 + 生命周期所有权 + 安装/技能入口 | complete |
| P3 | 先写失败测试，再改代码（identity 兼容、quit 所有权、skill 目标/迁移、packaged 自启动） | complete |
| P4 | 修复本机 DSH：移除临时桥，用正式 MCP + 新技能（不依赖仓库） | complete |
| P5 | 回归：目标单测 + 真实多 MCP 进程共享一个浏览器的验收 | complete |
| P6 | 清理测试实例、更新文档/决策、记录证据 | complete |
| P7 | 跟进：修 install_app 的换包竞态（同卷 staging，再 rename） | complete |
| P8 | 跟进：判定 DSH 是否需要独立只读模式 | complete（结论：不新增，见 findings） |
| P9 | 发布：提交全部改动 → 版本 bump → 全平台打包 → npm / MCP registry / GitHub Release → 本机安装验收 | in_progress |

## 验收标准

- 两个独立 MCP 客户端进程（不同进程、不同 cwd）可同时连到同一个浏览器，各有自己的 tag group，互不干扰；不新增浏览器进程。
- 仅源码/`package.json` 变化（bump 之外）不再导致已有浏览器拒绝连接；只有协议不兼容才拒绝，并给出可执行错误。
- agent/MCP 默认无法关闭共享浏览器；需要停浏览器时走人类显式动作。
- DSH 仅用已安装的 BFace MCP（npx/全局包）+ `~/.agents/skills` 中当前版本技能即可工作；不引用 `/Users/.../trae_projects/ai-browser` 或临时 helper。
- `bface skill install` 会更新 `~/.agents/skills`，并清掉旧的 `ai-browser` 托管副本。
- 从已安装 App 的 MCP server、浏览器未开时也能自行用 App 二进制拉起（不要求 electron npm 包 / 源码）。

## 错误记录

| 错误 | 尝试 | 处理 |
|---|---|---|
| 并发会话在 00:57 改了 `package.json`（删了 scripts/devDependencies）；`npm test` 不可用且 build_id 变了 | - | 不覆盖对方改动；测试用 `npx vitest` / `node` 直接跑，最终再协调 |
| zstd 全量扫描 session 很慢 | 1 | 改为只读近期 session / 用浏览器日志解析验证 |
