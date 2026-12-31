# 待办（BACKLOG）

> **当前待办的唯一入口**（2026-12-30 建立）。按优先级排序，每项带日期、验证方式与状态；完成后从本表移除并记入 [STATUS.md](STATUS.md) / [release-notes](release-notes/README.md)。
> 历史 `.planning/` 目录只是过程日志，不是待办入口。

优先级：**P1** 安全/质量门禁或公开发布阻塞；**P2** 重要收口/验证缺口；**P3** 低优先研究或历史遗留。

## P1

| ID | 主题 | 说明 | 验证方式 | 状态 |
|---|---|---|---|---|
> P1 暂无：`p1-1`～`p1-4` 已随 v3.5.10 收口（见「已收口」）。

## P2

| ID | 主题 | 说明 | 验证方式 | 状态 |
|---|---|---|---|---|
| p2-1 | 页面合成边界验收遗留（来源：`.planning/2026-12-22-page-compositing-integrity`） | 主体修复 `d20b28e` 已随 3.5.2 发布（单一活动页面表面，单元/Quartz 像素/真实简化站点切换已验证）；2026-12-30 已补 P1-E1 自动化 light→dark→light 主题像素回归：`e2e/compositing_ws.cjs` 通过 CDP 点击生产主题按钮，Quartz 断言 Chrome gap/页面圆角/Page Backdrop 表面像素与文档身份/URL/timeOrigin 不变，套件 78 断言 0 失败；仍缺用户在已登录 Doubao/DeepSeek 的真实主题双向切换与长时导航/resize/全屏/音视频/弹窗/下载交叉 soak | 完成真实登录站点手动/长时验收并记录证据（录屏/日志/像素或 DOM 断言记录）；自动化运行需 `AIB_PYTHON` 指向含 pyobjc-framework-Quartz/numpy/Pillow 的 Python | 部分完成（P1-E1 自动化已完成；真实登录 soak 待办） |
| p2-3 | 公开仓库旧对象缓存清理跟进 | GitHub Support 工单 `#5230017`（open，2 条评论）请求清理 unreachable objects 与 PR #9 `refs/pull/9/head` 中的旧 `.planning/` 引用；在 Support 处理前旧 SHA/raw URL 仍可能返回 200 | 查看工单回复；用全新 `git clone --mirror` 与旧 SHA API 验证 404/无 `.planning`；若需删库重建须先获用户明确确认 | 待处理 |

## P3

| ID | 主题 | 说明 | 验证方式 | 状态 |
|---|---|---|---|---|
| p3-1 | 后台页面宿主替代方案评估遗留（来源：`.planning/2026-12-22-background-page-host-evaluation`） | 已决定默认保留 A（attached + hidden，不迁移 WebContents）；B–F / underlay 未做完整长时、特殊能力（音视频/WebRTC/下载/崩溃恢复）与 Windows/Linux 矩阵；仅在将来重启宿主架构评估时补 | 新开独立评估计划并复跑对照矩阵 | 暂缓（不阻塞当前） |
| p3-2 | Docker Web Desktop 历史手动验收（来源：`.planning/2026-12-13-product-roadmap`） | 历史冻结范围已由 [product/DOCKER-CLOSEOUT-REPORT.md](product/DOCKER-CLOSEOUT-REPORT.md) 收口；仍缺 native macOS 拼音候选 UI、物理硬件键盘、完整保留快捷键矩阵、Windows 客户端、长时 soak 与更广回归 | 若继续维护 Docker Viewer，再做真机手动验收并记录 | 暂缓（历史） |

## 已收口（不再列为待办）

- - 2026-12-31 v3.5.12 补丁：ChatGPT 上下文满续接、DOM JSON 损坏回源、shell 回填 fail-closed、网络抓包响应体在途竞态修复（NM-36）；全量单测 177 文件 / 3036 条（3034 passed / 2 skipped / 0 failed），核心 e2e 通过；双包 npm latest=3.5.12、GitHub Release 6 资产、MCP registry isLatest=true、本机 shipped_ws PASS=23。
2026-12-30 S10 最终总检 + v3.5.11 补丁：复现并修复 Web AI 监听 A-44 竞态（`src/main/ai_agent.js`），`npm run verify` 全绿、CI run `52621736737` 绿；发布 3.5.11（npm 新/旧包 latest、GitHub Release 6 资产 SHA256、MCP registry isLatest=true、本机 shipped_ws PASS=23）。
- 2026-12-30 S9：`docs/product/DECISIONS.md` 新增 D-023（本地 WS 只绑 loopback + 拒绝带 Origin 握手、无 token 的边界/证据/触发条件）；README/README-CN/SPEC/DEVELOPMENT/llms-install 五处口径统一；`security` 套件已含在 `npm run verify`、CI 与发版闸门。
- 2026-12-30 S5–S8（v3.5.10）：ESLint 9/syntax/文件规模预算与 `page_manager.js` 拆分、CI lint/syntax/e2e-core 与 release 全量+核心 e2e 闸门、`docs/README.md` 索引与 npm 链接可达性、双 npm 包 3.5.10 / GitHub Release / MCP registry 3.5.10 / 本机 shipped_ws 验收全部完成。
- 2026-10-30 审计旧快照已归档到 `docs/archive/2026-10-30-audit/`；[PLAN_REMEDIATION.md](PLAN_REMEDIATION.md) 已标注为历史计划。
- `.planning` 中 DSM 硬化（`2026-12-14-ai-browser-dsm-hardening`）、焦点/输入归属（`2026-12-25-focus-input-ownership`）、面板改名（`2026-12-22-bface-panel-labels`）、Web AI 阶段一（`2026-12-20-web-ai-browser-agent-phase1`，computer-use 采用 BFace 自建 helper）和 v3.5.6 发布（S4 偶发问题由 3.5.9 修复，`shipped_ws` 23/23）均已归档，详见本地 `.planning/` 各目录头部收口说明。
