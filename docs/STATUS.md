# 项目状态（STATUS）

> **当前状态的唯一入口**（2026-12-30 建立）。历史审计与旧计划不代表当前状态；待办见 [BACKLOG.md](BACKLOG.md)，技术规格见 [SPEC.md](SPEC.md)，开发流程见 [DEVELOPMENT.md](DEVELOPMENT.md)。

- **截至日期**：2026-12-31
- **版本**：`3.5.14`（`package.json` / `src/shared/version.js` 单一来源）
- **主线**：`main`（公开仓库 `Glittering/BFace`；本地 `.planning/` 不入库）

## 最新验证基线

| 项目 | 结果 | 日期 / 命令 |
|---|---|---|
| 单元测试 | **179 测试文件 / 3053 条（3051 passed，2 skipped，0 failed）** | 2026-12-31，macOS，Node 22.23.2，Electron 45.5.0，`npx vitest run` |
| 文档一致性 | `test_docs_consistency.js` 14 条 + `test_doc_links.js` 18 条通过（工具数 / 过期说法 / 链接 / 文档索引 / Node engines / 引擎版本） | 2026-12-30，`npx vitest run tests/test_docs_consistency.js tests/test_doc_links.js` |
| CI（Ubuntu xvfb / Node 22） | 成功（run `52621736737`，commit `3e2fae4`；含 lint、syntax、全量单测、e2e-core 5 套件；此前 v3.5.10 修复提交 `aaa409e` run `52619782547` 亦绿） | 2026-12-30 |
| e2e | 核心 5 套件 120 断言 0 失败（release 闸门）；`npm run download` 36 断言 0 失败；v3.5.14 安装后 `shipped_ws` PASS=23 / FAIL=0 | 2026-12-31，证据见发布记录 |

> 测试数字随改动更新：改测试后同步本节与 [SPEC.md](SPEC.md)「测试基线」。CI 与发版门禁的强化见 [3.5.10.md](release-notes/3.5.10.md)，最新修复见 [3.5.14.md](release-notes/3.5.14.md)。

## 当前实现要点（摘要）

- 本地桌面 Electron 浏览器：Electron **45.5.0** / Chromium **156** / 内置 Node 24；主进程 ESM，preload CommonJS；页面视图使用 `WebContentsView`。
- 双接口：MCP stdio（**18** 个 `browse_*` 工具，唯一清单 `src/main/mcp_tools.js`）与本地 WebSocket JSON-RPC 2.0（`127.0.0.1:9223`）。
- 读页面以语义树 / CDP / 应用数据模型为主，截图（`browse_screenshot`）用于视觉诊断；不依赖 OCR。
- 已验收的近期能力：单一活动页面表面与圆角合成修复（v3.5.2）、Web AI 监听与工具调用、页面瞬态提示追踪、原生弹窗/页面拖窗修复（v3.5.5/3.5.6）、OOPIF 身份与 Worker 一致性（v3.5.7）、页内 AI 权限默认开启（v3.5.8）、常驻命名 shell / 预算化回填与标签长活模式（v3.5.9）。
- 2026-12-30 工程加固（v3.5.10）：ESLint 9 + syntax + 文件规模预算（`page_manager.js` 5695 行，拆分出 3 个协作模块）、CI lint/syntax/e2e-core、release 默认全量单测 + 核心 e2e 闸门、`docs/README.md` 全量文档索引与 README/README-CN/llms-install 绝对 GitHub 链接；`@glittering0717/bface@3.5.10` 与 `@glittering0717/ai-browser@3.5.10` 双包 latest=3.5.10，GitHub Release 6 资产 SHA256 一致，MCP registry 3.5.10 `isLatest=true`。
- 2026-12-30 补丁（v3.5.11）：最终验收中复现 A-44 竞态（发送后 `rememberMessageIds` 把刚出现的回复 id 记为已知锚点，虚拟滚动丢锚点时被 `knownBefore` 排除导致吞回复），修复为仅以 `expectReply` + `seen`/`chatAcks` 判定，回归 A-44 通过；双包 latest=3.5.11、GitHub Release 6 资产 SHA256 一致、MCP registry 3.5.11 `isLatest=true`、本机安装后 `shipped_ws` PASS=23。
- 2026-12-31 补丁（v3.5.12）：ChatGPT 上下文窗口满后自动点“新聊天”并追加发送待回填内容、ChatGPT DOM JSON 损坏时回源原文严格解析、shell 超 4000 字 fail-closed、网络响应体在途抓取竞态修复（NM-36），并稳定 S-7 / capabilities / multiagent M10 / focus 测试。 发布结果：`@glittering0717/bface@3.5.12` 与 `@glittering0717/ai-browser@3.5.12` 双包 latest=3.5.12；GitHub Release 6 资产均已上传（两枚 dmg、Windows 便携包 + Setup、Linux tar、SHA256SUMS）；MCP registry `io.github.Glittering/BFace@3.5.12` `isLatest=true`；本机安装并运行 3.5.12，`shipped_ws` PASS=23。
- 2026-12-31 补丁（v3.5.13）：媒体权限（麦克风/摄像头）改为 BFace 原生授权弹窗，按 origin + 设备类型在当前运行期记忆，macOS 衔接 `systemPreferences.askForMediaAccess`；`navigator.permissions.query` 仅对已允许来源返回 `granted`；支持 `AI_BROWSER_PERMISSIONS=media` 自动放行，修复豆包点击麦克风提示“尚未获得麦克风权限”。发布结果：`@glittering0717/bface@3.5.13` 与 `@glittering0717/ai-browser@3.5.13` 双包 latest=3.5.13；GitHub Release 6 资产已上传（两枚 dmg、Windows 便携包 + Setup、Linux tar、SHA256SUMS）；MCP registry `io.github.Glittering/BFace@3.5.13` `isLatest=true`；本机安装并运行 3.5.13，`shipped_ws` PASS=23。
- 2026-12-31 补丁（v3.5.14）：macOS 打包工具链在 bundle 修改后 `_CodeSignature` 清理、ad-hoc deep codesign 与校验，dmg 生成后 `hdiutil verify` + ad-hoc 签名，`verify_build` 增加 macOS app/dmg 签名硬闸门，修复 M 系列 Mac 打开 arm64 dmg 提示“镜像损坏”；`dl:open` / `dl:reveal` 改为异步返回 `{ok,error}`，macOS 定位优先 `/usr/bin/open -R` 并回落 shell，管理页/结果页失败可见；下载开始/完成通知恢复并去重，通知视图高度回填后置顶。发布结果：双 npm 包 latest=3.5.14，GitHub Release 6 资产（id 504978073）大小与本地一致，MCP registry 3.5.14 `isLatest=true`；本机安装 3.5.14（`codesign --verify --deep --strict` 通过，`shipped_ws` PASS=23）。
- 发布说明：[docs/release-notes/README.md](release-notes/README.md)（3.5.2–3.5.14 已补齐，最新 [3.5.14.md](release-notes/3.5.14.md)）。

## 当前已知限制与风险
- **诊断输出断管保护**：`src/shared/output_pipe_guard.cjs` 监听 stdout/stderr 的 `error` 事件；父进程/终端关闭管道产生 `EPIPE` 时不再进入 `uncaughtException → console.error → EPIPE` 无限循环与错误横幅刷屏（2026-12-30 修复）。

- **控制面 WebSocket 没有 token 鉴权（D-023，已决策）**：仅绑定 `127.0.0.1`，拒绝带 `Origin` 的握手，本机同用户进程可连接；不要把端口转发到不可信网络。强制 token 的触发条件见 `docs/product/DECISIONS.md` D-023，满足时另立计划。
- **浏览器身份残余差异**：内核已是 Electron 45 / Chromium 156；仍存在 `window.chrome.loadTimes` / `.csi` 为空，以及读树时向真实 DOM 写入 `data-ai-id` 属性（站点脚本可见）。
- **GitHub 历史对象清理待 Support 处理**：旧分支/tag 已重写，公开分支/tag 无 `.planning/`；但旧未引用对象缓存与 PR #9 的 pull ref 仍待 GitHub Support 工单 `#5230017` 清理（当前不可视为已彻底清除；不要公开传播旧 SHA/URL）。
- **平台验证范围**：CI 在 Ubuntu runner 跑自动化检查；Windows/macOS 真机仍依赖发布前人工/本机验收，不随每次提交自动复测。
- **macOS 签名状态**：构建产物为完整 ad-hoc 签名（修复资源树签名不一致导致的“已损坏”误报），但没有 Developer ID 证书与公证；从浏览器下载的 dmg 首次打开会被 Gatekeeper 拦截并提示“无法验证是否包含可能危害 Mac 的恶意软件”（`spctl` rejected、无装订票据）。放行方式是 系统设置 → 隐私与安全性 → 仍要打开（新版 macOS 已无右键打开绕过），用户步骤见 [docs/MACOS-FIRST-LAUNCH.md](MACOS-FIRST-LAUNCH.md)。
- **历史计划的未完成验证**：页面合成边界的 P1-E1 自动化主题像素回归已于 2026-12-30 补入 `e2e/compositing_ws.cjs`（Quartz 78 断言 0 失败，覆盖 light→dark→light 下 Chrome gap/页面圆角/Page Backdrop 像素与文档身份不变）；仍待真实已登录 Doubao/DeepSeek 站点的主题/长时 soak 验收（BACKLOG `p2-1`）；其余历史评估遗留见 `p3-*`。

## 未完成项

- 当前修复计划与待办按优先级统一列在 [BACKLOG.md](BACKLOG.md)（P1 已随 v3.5.10 收口；剩余 P2/P3）。
- 历史路线图 [product/ROADMAP.md](product/ROADMAP.md) 已标注为 2026-12-13 历史归档，不作为当前状态依据。
