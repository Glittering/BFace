# 项目状态（STATUS）

> **当前状态的唯一入口**（2026-12-30 建立）。历史审计与旧计划不代表当前状态；待办见 [BACKLOG.md](BACKLOG.md)，技术规格见 [SPEC.md](SPEC.md)，开发流程见 [DEVELOPMENT.md](DEVELOPMENT.md)。

- **截至日期**：2026-12-30
- **版本**：`3.5.9`（`package.json` / `src/shared/version.js` 单一来源）
- **主线**：`main`（公开仓库 `Glittering/BFace`；本地 `.planning/` 不入库）

## 最新验证基线

| 项目 | 结果 | 日期 / 命令 |
|---|---|---|
| 单元测试 | **176 测试文件 / 3020 条（3018 passed，2 skipped，0 failed）** | 2026-12-30，macOS，Node 22.23.2，Electron 45.5.0，`npx vitest run` |
| 文档一致性 | 14 条通过（工具数 / 过期说法 / 本地链接 / Node engines / 引擎版本） | 2026-12-30，`npx vitest run tests/test_docs_consistency.js` |
| CI（Ubuntu xvfb / Node 22） | 成功（run `52591479271`，commit `f37de49`） | 2026-12-30 |
| e2e | 29 个套件；2026-12-30 本轮尚未重跑全量 `npm run e2e:all`；最近发布验收为 v3.5.9 的 `shipped_ws` PASS=23 / FAIL=0 | 最近记录见 [3.5.9.md](release-notes/3.5.9.md) 与发布记录 |

> 测试数字随改动更新：改测试后同步本节与 [SPEC.md](SPEC.md)「测试基线」。CI 与发版门禁的强化见 BACKLOG `p1-2`。

## 当前实现要点（摘要）

- 本地桌面 Electron 浏览器：Electron **45.5.0** / Chromium **156** / 内置 Node 24；主进程 ESM，preload CommonJS；页面视图使用 `WebContentsView`。
- 双接口：MCP stdio（**18** 个 `browse_*` 工具，唯一清单 `src/main/mcp_tools.js`）与本地 WebSocket JSON-RPC 2.0（`127.0.0.1:9223`）。
- 读页面以语义树 / CDP / 应用数据模型为主，截图（`browse_screenshot`）用于视觉诊断；不依赖 OCR。
- 已验收的近期能力：单一活动页面表面与圆角合成修复（v3.5.2）、Web AI 监听与工具调用、页面瞬态提示追踪、原生弹窗/页面拖窗修复（v3.5.5/3.5.6）、OOPIF 身份与 Worker 一致性（v3.5.7）、页内 AI 权限默认开启（v3.5.8）、常驻命名 shell / 预算化回填与标签长活模式（v3.5.9）。
- 发布说明：[docs/release-notes/README.md](release-notes/README.md)（3.5.2–3.5.9 已补齐）。

## 当前已知限制与风险

- **控制面 WebSocket 没有 token 鉴权**：仅绑定 `127.0.0.1`，设计定位是本地单用户；不要把端口转发到不可信网络。该取舍的正式决策记录见 `docs/product/DECISIONS.md`（S9 补全），强制 token 需另立子计划。
- **浏览器身份残余差异**：内核已是 Electron 45 / Chromium 156；仍存在 `window.chrome.loadTimes` / `.csi` 为空，以及读树时向真实 DOM 写入 `data-ai-id` 属性（站点脚本可见）。
- **GitHub 历史对象清理待 Support 处理**：旧分支/tag 已重写，公开分支/tag 无 `.planning/`；但旧未引用对象缓存与 PR #9 的 pull ref 仍待 GitHub Support 工单 `#5230017` 清理（当前不可视为已彻底清除；不要公开传播旧 SHA/URL）。
- **平台验证范围**：CI 在 Ubuntu runner 跑自动化检查；Windows/macOS 真机仍依赖发布前人工/本机验收，不随每次提交自动复测。
- **npm 旧包名历史问题**：`@glittering0717/ai-browser` 在 3.5.9 发版时出现 staged E409 / latest 落后（公开新包 `@glittering0717/bface` 正常）；处理见 BACKLOG `p1-4`。
- **历史计划的未完成验证**：页面合成边界的真实已登录站点/主题切换/长时 soak 验收见 BACKLOG `p2-1`；其余历史评估遗留见 `p3-*`。

## 未完成项

- 当前修复计划与待办按优先级统一列在 [BACKLOG.md](BACKLOG.md)（最高优先为 `p1-1`～`p1-4`）。
- 历史路线图 [product/ROADMAP.md](product/ROADMAP.md) 已标注为 2026-12-13 历史归档，不作为当前状态依据。
