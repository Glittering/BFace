# 待办（BACKLOG）

> **当前待办的唯一入口**（2026-12-30 建立）。按优先级排序，每项带日期、验证方式与状态；完成后从本表移除并记入 [STATUS.md](STATUS.md) / [release-notes](release-notes/README.md)。
> 历史 `.planning/` 目录只是过程日志，不是待办入口。

优先级：**P1** 安全/质量门禁或公开发布阻塞；**P2** 重要收口/验证缺口；**P3** 低优先研究或历史遗留。

## P1

| ID | 主题 | 说明 | 验证方式 | 状态 |
|---|---|---|---|---|
| p1-1 | 结构债与静态检查（计划 S5） | `src/main/page_manager.js` 约 8801 行且无 lint/语法/类型/文件规模预算；需引入 ESLint flat config + `npm run lint`/syntax + 预算测试，抽取模块（内嵌脚本 / CDP 生命周期 / 快照辅助）将 `page_manager.js` 降到 ≤6800 行 | `npm run lint`、预算测试、全量 `npx vitest run` 0 失败、CI 绿 | 待办 |
| p1-2 | 发布/CI 门禁偏松（计划 S6） | `scripts/release.cjs` 默认只跑 5 个测试文件且不跑 e2e；`.github/workflows/ci.yml` 仅 Ubuntu 单测；需新增 `npm run verify`（lint + 文档一致性 + 全量单测 + 核心 e2e），CI 与 release 默认都走全量单测 + 核心 e2e（Linux 用 xvfb 或说明边界） | 破坏性测试验证门禁会红；CI 绿；发版前实测 `npm run verify` | 待办 |
| p1-3 | 文档入口与 npm 包断链（计划 S7） | 新建 `docs/README.md` 文档索引；README/README-CN 的 `docs/`、`examples/` 相对链接在 npm 页面会断（`package.json files` 不含 docs）；改为绝对 GitHub URL 或随包发布，并加链接检查 | 链接检查脚本通过；`npm pack --dry-run` 核对包内引用目标存在或为可访问绝对 URL | 待办 |
| p1-4 | 3.5.10 发布与旧 npm 包收敛（计划 S8） | v3.5.9 时旧包 `@glittering0717/ai-browser@3.5.9` 卡 staged E409、旧包 latest 仍 3.5.8；完成本轮修复后发 3.5.10，同时发布 `@glittering0717/bface` 与旧名并核对两个最新版本、npx、GitHub Release/SHA256、MCP registry、本机 App `shipped_ws` | 上述各项逐一返回预期版本/哈希/PASS | 待办 |

## P2

| ID | 主题 | 说明 | 验证方式 | 状态 |
|---|---|---|---|---|
| p2-1 | 页面合成边界验收遗留（来源：`.planning/2026-12-22-page-compositing-integrity`） | 主体修复 `d20b28e` 已随 3.5.2 发布（单一活动页面表面，单元/Quartz 像素/真实简化站点切换已验证）；仍缺 P1-E1 自动化 light→dark→light 主题像素回归（测试工具无法可靠触发主题按钮）、用户在已登录 Doubao/DeepSeek 的真实主题双向切换与长时导航/resize/全屏/音视频/弹窗/下载交叉 soak | 补自动化主题像素断言或可靠测试入口；完成真实登录站点手动/长时验收并记录证据 | 待办 |
| p2-2 | WS 鉴权决策收口（计划 S9） | 默认维持本地 `127.0.0.1` 无 token 取舍（已接受风险）；需补 `docs/product/DECISIONS.md` 决策记录（loopback + 拒绝带 Origin 握手 + 风险边界），五处文档口径一致，并把 `security` e2e 纳入闸门 | 文档一致性测试覆盖；`npm run security` 通过并纳入 `npm run verify` | 待办 |
| p2-3 | 公开仓库旧对象缓存清理跟进 | GitHub Support 工单 `#5230017`（open，2 条评论）请求清理 unreachable objects 与 PR #9 `refs/pull/9/head` 中的旧 `.planning/` 引用；在 Support 处理前旧 SHA/raw URL 仍可能返回 200 | 查看工单回复；用全新 `git clone --mirror` 与旧 SHA API 验证 404/无 `.planning`；若需删库重建须先获用户明确确认 | 待处理 |

## P3

| ID | 主题 | 说明 | 验证方式 | 状态 |
|---|---|---|---|---|
| p3-1 | 后台页面宿主替代方案评估遗留（来源：`.planning/2026-12-22-background-page-host-evaluation`） | 已决定默认保留 A（attached + hidden，不迁移 WebContents）；B–F / underlay 未做完整长时、特殊能力（音视频/WebRTC/下载/崩溃恢复）与 Windows/Linux 矩阵；仅在将来重启宿主架构评估时补 | 新开独立评估计划并复跑对照矩阵 | 暂缓（不阻塞当前） |
| p3-2 | Docker Web Desktop 历史手动验收（来源：`.planning/2026-12-13-product-roadmap`） | 历史冻结范围已由 [product/DOCKER-CLOSEOUT-REPORT.md](product/DOCKER-CLOSEOUT-REPORT.md) 收口；仍缺 native macOS 拼音候选 UI、物理硬件键盘、完整保留快捷键矩阵、Windows 客户端、长时 soak 与更广回归 | 若继续维护 Docker Viewer，再做真机手动验收并记录 | 暂缓（历史） |

## 已收口（不再列为待办）

- 2026-10-30 审计旧快照已归档到 `docs/archive/2026-10-30-audit/`；[PLAN_REMEDIATION.md](PLAN_REMEDIATION.md) 已标注为历史计划。
- `.planning` 中 DSM 硬化（`2026-12-14-ai-browser-dsm-hardening`）、焦点/输入归属（`2026-12-25-focus-input-ownership`）、面板改名（`2026-12-22-bface-panel-labels`）、Web AI 阶段一（`2026-12-20-web-ai-browser-agent-phase1`，computer-use 采用 BFace 自建 helper）和 v3.5.6 发布（S4 偶发问题由 3.5.9 修复，`shipped_ws` 23/23）均已归档，详见本地 `.planning/` 各目录头部收口说明。
