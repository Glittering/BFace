# BFace 文档总入口

本目录是仓库全部文档的唯一索引入口。状态字段含义：**当前权威** = 与当前代码/流程同步、冲突时以此为准；**参考** = 仍有效但非首要口径（含迁移、设计契约、部署手册、发布记录）；**历史归档** = 仅供追溯，可能已过时，不得当作现状依据。

- 最后核对日期：2026-12-31
- 当前权威文档：`docs/DEVELOPMENT.md`、`docs/STATUS.md`、`docs/BACKLOG.md`、`docs/SPEC.md`、`docs/TEST_SPEC.md`、`docs/product/DECISIONS.md`
- 文档覆盖校验：`tests/test_doc_links.js` 会断言本文件覆盖 `docs/**/*.md` 全部文件，并检查 README/README-CN/llms-install/技能文档的链接可达性。

## 当前权威文档（阅读顺序）

| 路径 | 作用 | 状态 | 最后核对日期 |
| --- | --- | --- | --- |
| [docs/DEVELOPMENT.md](DEVELOPMENT.md) | 开发哲学、开发规范、调试日志规范、开发手册地图 | 当前权威 | 2026-12-30 |
| [docs/STATUS.md](STATUS.md) | 当前项目状态、版本基线、已知限制与验收记录 | 当前权威 | 2026-12-30 |
| [docs/BACKLOG.md](BACKLOG.md) | 真实仍开放的后续待办 | 当前权威 | 2026-12-30 |
| [docs/SPEC.md](SPEC.md) | 当前技术规格（权威口径） | 当前权威 | 2026-12-30 |
| [docs/TEST_SPEC.md](TEST_SPEC.md) | 测试规范与测试基线说明 | 当前权威 | 2026-12-30 |
| [docs/product/DECISIONS.md](product/DECISIONS.md) | 产品与技术决策记录（ADR/决策台账） | 当前权威 | 2026-12-30 |
| [docs/README.md](README.md) | 文档总入口与索引（本文件） | 当前权威 | 2026-12-30 |

## 顶层文档

| 路径 | 作用 | 状态 | 最后核对日期 |
| --- | --- | --- | --- |
| [docs/AGENT_OPERABILITY_FEEDBACK.md](AGENT_OPERABILITY_FEEDBACK.md) | Agent 可观测性复盘与改进方案 | 历史归档 | 2026-12-30 |
| [docs/AGENT-REFERENCE.md](AGENT-REFERENCE.md) | Agent 深入参考：回执契约 · effect_state · browse_diff · browse_capabilities · Canvas · 读取边界（原 README 深入章节） | 参考 | 2026-12-31 |
| [docs/AUDIT-2026-10-30.md](AUDIT-2026-10-30.md) | 代码与缺陷评估 — 2026-10-30（v2.4.4 基线） | 历史归档 | 2026-12-30 |
| [docs/AUDIT-VERIFY-2026-10-31.md](AUDIT-VERIFY-2026-10-31.md) | 复核报告：另一会话的审计（2026-10-30）是否成立 | 历史归档 | 2026-12-30 |
| [docs/CANVAS_AGENT_PIPELINE.md](CANVAS_AGENT_PIPELINE.md) | Canvas Agent Pipeline | 参考 | 2026-12-30 |
| [docs/COMPARE_TENCENT_BROWSERSKILL.md](COMPARE_TENCENT_BROWSERSKILL.md) | 与腾讯浏览器 Agent 的方案对照 | 参考 | 2026-12-30 |
| [docs/DEPENDENCY_AND_DISTRIBUTION_AUDIT.md](DEPENDENCY_AND_DISTRIBUTION_AUDIT.md) | 依赖与分发方案评估（2026-10-18） | 历史归档 | 2026-12-30 |
| [docs/MACOS-FIRST-LAUNCH.md](MACOS-FIRST-LAUNCH.md) | macOS 首次打开说明（Gatekeeper 拦截与「仍要打开」放行步骤） | 参考 | 2026-12-31 |
| [docs/MIGRATION_V2.md](MIGRATION_V2.md) | 从 1.x 升级到 2.0 | 参考 | 2026-12-30 |
| [docs/MIGRATION_V3.md](MIGRATION_V3.md) | 从 2.x 升级到 3.0 | 参考 | 2026-12-30 |
| [docs/PLAN_APP_MODEL.md](PLAN_APP_MODEL.md) | Figma / Miro / Notion 这类站点：从「读不到」到「读到并能验证」 | 历史归档 | 2026-12-30 |
| [docs/PLAN_ARCHITECTURE.md](PLAN_ARCHITECTURE.md) | AI Browser 架构方案（v2） | 历史归档 | 2026-12-30 |
| [docs/PLAN_CANVAS_MEANING.md](PLAN_CANVAS_MEANING.md) | canvas 类站点的可用性：按「意义落在哪一层」分类，而不是按「是不是 canvas」 | 历史归档 | 2026-12-30 |
| [docs/PLAN_CANVAS_NETWORK.md](PLAN_CANVAS_NETWORK.md) | Canvas 语义化与 Network 抓包方案 | 历史归档 | 2026-12-30 |
| [docs/PLAN_GRAPHICAL_SURFACE_RUNTIME.md](PLAN_GRAPHICAL_SURFACE_RUNTIME.md) | Graphical Surface Runtime — 待支持能力规划 | 历史归档 | 2026-12-30 |
| [docs/PLAN_PRODUCT.md](PLAN_PRODUCT.md) | AI Browser 产品方案（v3 · 收窄版） | 历史归档 | 2026-12-30 |
| [docs/PLAN_REMEDIATION.md](PLAN_REMEDIATION.md) | AI Browser 整改计划（v2.5 → v2.7） | 历史归档 | 2026-12-30 |
| [docs/PLAN_RUNTIME_EFFICIENCY_AND_GAME_CONTROL.md](PLAN_RUNTIME_EFFICIENCY_AND_GAME_CONTROL.md) | AI Browser：Docker 效率、Canvas 与低延迟游戏控制执行规划 | 历史归档 | 2026-12-30 |
| [docs/PLAN_SKILL_API_V2.md](PLAN_SKILL_API_V2.md) | 技能与 API 面优化方案（v2） | 历史归档 | 2026-12-30 |
| [docs/PLAN_STRUCTURAL_REFACTOR.md](PLAN_STRUCTURAL_REFACTOR.md) | 结构化重构规划（评审后第一轮） | 历史归档 | 2026-12-30 |
| [docs/PLAN_TAB_RESOURCE_BUDGET.md](PLAN_TAB_RESOURCE_BUDGET.md) | 标签资源预算：后台标签的节流与挂载策略 | 历史归档 | 2026-12-30 |
| [docs/POSTMORTEM_FRAME_VISIBILITY.md](POSTMORTEM_FRAME_VISIBILITY.md) | 复盘：某高校教学平台学习页 —— "内容看不见"的四个 bug，以及为什么这个项目还不够稳 | 历史归档 | 2026-12-30 |
| [docs/PROFILE-ACCEPTANCE.md](PROFILE-ACCEPTANCE.md) | 身份池（profile）验收标准 | 参考 | 2026-12-30 |
| [docs/PROFILE-IMPLEMENTATION-PLAN.md](PROFILE-IMPLEMENTATION-PLAN.md) | 身份池（profile）实现流程 | 参考 | 2026-12-30 |
| [docs/PROFILE-VERIFICATION.md](PROFILE-VERIFICATION.md) | 身份池（profile）验收报告 | 参考 | 2026-12-30 |
| [docs/PROFILE.md](PROFILE.md) | 身份池（profile）：一个浏览器里多份登录态 | 参考 | 2026-12-30 |
| [docs/READ_COVERAGE_INVARIANT.md](READ_COVERAGE_INVARIANT.md) | 读能力不变量（read coverage invariant） | 参考 | 2026-12-30 |
| [docs/STATIC_TEST_AUDIT.md](STATIC_TEST_AUDIT.md) | 静态测试断言审计（S4，2026-12-17） | 历史归档 | 2026-12-30 |
| [docs/WHITEPAPER.md](WHITEPAPER.md) | AI Browser — 架构白皮书 v1.0 | 参考 | 2026-12-30 |
| [docs/test_plan_blackbox_whitebox.md](test_plan_blackbox_whitebox.md) | AI-Browser 黑盒 + 白盒测试文档 | 历史归档 | 2026-12-30 |

## product/

| 路径 | 作用 | 状态 | 最后核对日期 |
| --- | --- | --- | --- |
| [docs/product/DOCKER-CLOSEOUT-REPORT.md](product/DOCKER-CLOSEOUT-REPORT.md) | Docker Web Desktop 收尾报告 | 历史归档 | 2026-12-30 |
| [docs/product/EXECUTION-GOVERNANCE.md](product/EXECUTION-GOVERNANCE.md) | Docker Web Desktop 实施约束 | 历史归档 | 2026-12-30 |
| [docs/product/MULTI-WORKER-CLOSEOUT-REPORT.md](product/MULTI-WORKER-CLOSEOUT-REPORT.md) | Multi-Worker Docker + Remote MCP — Closeout Report | 历史归档 | 2026-12-30 |
| [docs/product/REMOTE-DEPLOYMENT-BASELINE.md](product/REMOTE-DEPLOYMENT-BASELINE.md) | Remote Deployment Baseline — Multi-Agent Workers (Historical Acceptanc | 历史归档 | 2026-12-30 |
| [docs/product/ROADMAP.md](product/ROADMAP.md) | AI Browser 产品路线图 | 历史归档 | 2026-12-30 |
| [docs/product/SYNOLOGY-SINGLE-INSTANCE-GUIDE.md](product/SYNOLOGY-SINGLE-INSTANCE-GUIDE.md) | AI Browser 群晖单机 Docker 部署与使用手册 | 参考 | 2026-12-30 |

## operations/

| 路径 | 作用 | 状态 | 最后核对日期 |
| --- | --- | --- | --- |
| [docs/operations/README.md](operations/README.md) | 冷启动运营：目录说明与既有资料索引（规划中） | 参考 | 2026-12-31 |
| [docs/operations/COLD_START_PLAN.md](operations/COLD_START_PLAN.md) | 冷启动总计划：定位/宣传语、Demo、内容、分发、指标 | 参考 | 2026-12-31 |
| [docs/operations/OPEN_QUESTIONS.md](operations/OPEN_QUESTIONS.md) | 冷启动待拍板决策点清单 | 参考 | 2026-12-31 |

## refactor/

| 路径 | 作用 | 状态 | 最后核对日期 |
| --- | --- | --- | --- |
| [docs/refactor/app-model-discovery-contract.md](refactor/app-model-discovery-contract.md) | App Model Discovery / Read / Verification Contract | 参考 | 2026-12-30 |
| [docs/refactor/element-pipeline/ARCHITECTURE.md](refactor/element-pipeline/ARCHITECTURE.md) | Architecture — Accepted First-phase Design | 参考 | 2026-12-30 |
| [docs/refactor/element-pipeline/CHARTER.md](refactor/element-pipeline/CHARTER.md) | Project Charter — Element Pipeline Refactor | 参考 | 2026-12-30 |
| [docs/refactor/element-pipeline/CONTRACTS.md](refactor/element-pipeline/CONTRACTS.md) | Contracts — Accepted Observation Preservation Register | 参考 | 2026-12-30 |
| [docs/refactor/element-pipeline/CONTROL_PROTOCOL.md](refactor/element-pipeline/CONTROL_PROTOCOL.md) | Engineering Control Protocol | 参考 | 2026-12-30 |
| [docs/refactor/element-pipeline/public/ER-013-PUBLIC-ENGINEERING-SUMMARY-01.md](refactor/element-pipeline/public/ER-013-PUBLIC-ENGINEERING-SUMMARY-01.md) | ER-013 — Public Engineering Acceptance Summary | 历史归档 | 2026-12-30 |
| [docs/refactor/interaction-hit-test-auth-context.md](refactor/interaction-hit-test-auth-context.md) | Interaction Hit Test and Authentication Surface Contract | 参考 | 2026-12-30 |
| [docs/refactor/page-observation-change-journal.md](refactor/page-observation-change-journal.md) | Page Observation Version and Change Journal | 参考 | 2026-12-30 |

## release-notes/

| 路径 | 作用 | 状态 | 最后核对日期 |
| --- | --- | --- | --- |
| [docs/release-notes/2.1.19.md](release-notes/2.1.19.md) | v2.1.19 — 把"加载时缩一下"钉成回归用例 | 参考 | 2026-12-30 |
| [docs/release-notes/2.1.20.md](release-notes/2.1.20.md) | v2.1.20 — 把并行线并进产物（启动布局修正 + Windows 打包） | 参考 | 2026-12-30 |
| [docs/release-notes/2.1.21.md](release-notes/2.1.21.md) | v2.1.21 — 点「证书下载」不再卡在「正在打开…」 | 参考 | 2026-12-30 |
| [docs/release-notes/2.2.0.md](release-notes/2.2.0.md) | v2.2.0 — 多 agent 并行，窗口可以不出现 | 参考 | 2026-12-30 |
| [docs/release-notes/2.3.0.md](release-notes/2.3.0.md) | v2.3.0 — 每个 agent 一块自己的地方 | 参考 | 2026-12-30 |
| [docs/release-notes/2.3.1.md](release-notes/2.3.1.md) | v2.3.1 — 修 2.3.0 的打包版事故：新标签页停在「正在打开…」 | 参考 | 2026-12-30 |
| [docs/release-notes/2.4.0.md](release-notes/2.4.0.md) | v2.4.0 — canvas 应用终于可验证了；窗口显示的自述不再撒谎 | 参考 | 2026-12-30 |
| [docs/release-notes/2.4.1.md](release-notes/2.4.1.md) | v2.4.1 —— 输入路径的三处静默故障 | 参考 | 2026-12-30 |
| [docs/release-notes/2.4.2.md](release-notes/2.4.2.md) | v2.4.2 | 参考 | 2026-12-30 |
| [docs/release-notes/2.4.3.md](release-notes/2.4.3.md) | v2.4.3 | 参考 | 2026-12-30 |
| [docs/release-notes/2.4.4.md](release-notes/2.4.4.md) | v2.4.4 — 复核后补齐：监听幂等 / 监听失败可观测 / 打包闸门 | 参考 | 2026-12-30 |
| [docs/release-notes/2.4.5.md](release-notes/2.4.5.md) | v2.4.5 — 评估后一次性优化：能力静默失效 / 清理机制化 / 错误不许撒谎 | 参考 | 2026-12-30 |
| [docs/release-notes/2.4.6.md](release-notes/2.4.6.md) | v2.4.6 — 文档：`chat` 不存在，浏览器也不会「用完自动关闭」 | 参考 | 2026-12-30 |
| [docs/release-notes/2.5.0.md](release-notes/2.5.0.md) | v2.5.0 — 安全：堵死「页面 → 宿主」与「页面 → 控制面」两条链 | 参考 | 2026-12-30 |
| [docs/release-notes/2.5.1.md](release-notes/2.5.1.md) | v2.5.1 — 把复核报告里"该修的"补完 | 参考 | 2026-12-30 |
| [docs/release-notes/2.5.2.md](release-notes/2.5.2.md) | v2.5.1 → v2.5.2 — 文档：把「沙箱默认关闭」这件事写清楚 | 参考 | 2026-12-30 |
| [docs/release-notes/2.5.5.md](release-notes/2.5.5.md) | v2.5.4 → v2.5.5 — 白屏：GPU 级联后不再永久白着；崩溃第一次能查到原因 | 参考 | 2026-12-30 |
| [docs/release-notes/3.3.0.md](release-notes/3.3.0.md) | v3.3.0 — 无痕组不限量、首屏抓包不丢、输入法回车修复、版本号与更新检测 | 参考 | 2026-12-30 |
| [docs/release-notes/3.4.0.md](release-notes/3.4.0.md) | v3.4.0 — BFace（双面）品牌升级、标签组大页面与悬停预览 | 参考 | 2026-12-30 |
| [docs/release-notes/3.5.0.md](release-notes/3.5.0.md) | v3.5.0 — 项目全面更名 BFace（双面），旧名 ai-browser 保持兼容 | 参考 | 2026-12-30 |
| [docs/release-notes/3.5.1.md](release-notes/3.5.1.md) | v3.5.1 — 共享浏览器边界修复、脱离源码运行与多客户端验证 | 参考 | 2026-12-30 |
| [docs/release-notes/3.5.2.md](release-notes/3.5.2.md) | v3.5.2 — 页面合成边界修复、操作面板改版与后台标签输入恢复 | 参考 | 2026-12-30 |
| [docs/release-notes/3.5.3.md](release-notes/3.5.3.md) | v3.5.3 — Web AI 多步 batch 与监听稳定性 | 参考 | 2026-12-30 |
| [docs/release-notes/3.5.4.md](release-notes/3.5.4.md) | v3.5.4 — 后台媒体持续播放、按 tab 节流与 CDP 抓包内存治理 | 参考 | 2026-12-30 |
| [docs/release-notes/3.5.5.md](release-notes/3.5.5.md) | v3.5.5 — 瞬态提示可追踪，窗口拖动与原生弹窗修复 | 参考 | 2026-12-30 |
| [docs/release-notes/3.5.6.md](release-notes/3.5.6.md) | v3.5.6 — 瞬态提示可追踪，窗口拖动与原生弹窗修复 | 参考 | 2026-12-30 |
| [docs/release-notes/3.5.7.md](release-notes/3.5.7.md) | v3.5.7 — Windows 中文输出、OOPIF 身份与 Turnstile / Epic 登录修复 | 参考 | 2026-12-30 |
| [docs/release-notes/3.5.8.md](release-notes/3.5.8.md) | v3.5.8 — 页内 AI 权限默认开启、元宝适配与 Windows 打包修复 | 参考 | 2026-12-30 |
| [docs/release-notes/3.5.9.md](release-notes/3.5.9.md) | v3.5.9 — AI Agent 常驻命名 shell / 预算化回填、标签页长活模式与操作能力补强 | 参考 | 2026-12-30 |
| [docs/release-notes/3.5.10.md](release-notes/3.5.10.md) | v3.5.10 — 工程加固：静态质量门禁、发版闸门、CI 全覆盖与文档入口 | 参考 | 2026-12-30 |
| [docs/release-notes/3.5.11.md](release-notes/3.5.11.md) | v3.5.11 — 修复 Web AI 监听发送后的消息锚点竞态 | 参考 | 2026-12-30 |
| [docs/release-notes/3.5.12.md](release-notes/3.5.12.md) | v3.5.12 — ChatGPT 上下文续接、原文兜底与抓包/回填稳定性修复 | 参考 | 2026-12-31 |
| [docs/release-notes/3.5.13.md](release-notes/3.5.13.md) | v3.5.13 — 麦克风/摄像头权限改为 BFace 原生授权弹窗 | 参考 | 2026-12-31 |
| [docs/release-notes/3.5.14.md](release-notes/3.5.14.md) | v3.5.14 — macOS 打包完整 ad-hoc 签名、下载定位反馈与开始/完成提醒修复 | 参考 | 2026-12-31 |
| [docs/release-notes/README.md](release-notes/README.md) | 历史版本发布说明索引 | 参考 | 2026-12-30 |

## marketing/

| 路径 | 作用 | 状态 | 最后核对日期 |
| --- | --- | --- | --- |
| [docs/marketing/ACCOUNT_CHECKLIST.md](marketing/ACCOUNT_CHECKLIST.md) | D-Day 账号自查清单（约 10 分钟，D-3 前完成） | 历史归档 | 2026-12-30 |
| [docs/marketing/CHANNEL_POSTS.md](marketing/CHANNEL_POSTS.md) | D+1~D+3 渠道发帖包（即取即用） | 历史归档 | 2026-12-30 |
| [docs/marketing/CONTENT_CANVAS_DEMO.md](marketing/CONTENT_CANVAS_DEMO.md) | 内容包：Canvas 杀手场景（CONTENT_CANVAS_DEMO） | 历史归档 | 2026-12-30 |
| [docs/marketing/DEMO_VIDEO_STORYBOARD.md](marketing/DEMO_VIDEO_STORYBOARD.md) | 演示视频分镜与剪辑规划（85 秒三案例成片 + 首屏循环动图） | 参考 | 2026-12-31 |
| [docs/marketing/COPY_51CTO.md](marketing/COPY_51CTO.md) | 51CTO 成稿（实践向 · 约 1400 字） | 历史归档 | 2026-12-30 |
| [docs/marketing/COPY_51CTO2.md](marketing/COPY_51CTO2.md) | COPY_51CTO2 — 51CTO 第二篇（运维/开发实践向 · canvas 读取） | 历史归档 | 2026-12-30 |
| [docs/marketing/COPY_51CTO3.md](marketing/COPY_51CTO3.md) | COPY_51CTO3 — 51CTO 第三篇（Agent 多平台自动运营 · 落地实践向） | 历史归档 | 2026-12-30 |
| [docs/marketing/COPY_CSDN.md](marketing/COPY_CSDN.md) | CSDN 正稿（SEO 长尾向 · 可直接发） | 历史归档 | 2026-12-30 |
| [docs/marketing/COPY_CSDN3.md](marketing/COPY_CSDN3.md) | COPY_CSDN3 — CSDN 第三篇（SEO 长尾 · 方案对比与选型） | 历史归档 | 2026-12-30 |
| [docs/marketing/COPY_CSDN4.md](marketing/COPY_CSDN4.md) | COPY_CSDN4 — CSDN 第四篇（SEO 长尾 · 富文本编辑器自动化） | 历史归档 | 2026-12-30 |
| [docs/marketing/COPY_CSDN5.md](marketing/COPY_CSDN5.md) | COPY_CSDN5 — CSDN 第五篇（MCP 排障 · SEO + 精准人群） | 历史归档 | 2026-12-30 |
| [docs/marketing/COPY_CSDN6.md](marketing/COPY_CSDN6.md) | COPY_CSDN6 — CSDN 第六篇（Agent 多平台自动运营 · SEO 向） | 历史归档 | 2026-12-30 |
| [docs/marketing/COPY_CSDN9.md](marketing/COPY_CSDN9.md) | COPY_CSDN9 — CSDN 第九篇（告别 XPath · 稳定 ID 定位 · SEO 向） | 历史归档 | 2026-12-30 |
| [docs/marketing/COPY_EDITORIAL.md](marketing/COPY_EDITORIAL.md) | 投稿级成稿（InfoQ / 少数派） | 历史归档 | 2026-12-30 |
| [docs/marketing/COPY_JIANSHU.md](marketing/COPY_JIANSHU.md) | 换个思路：让它看结构 | 历史归档 | 2026-12-30 |
| [docs/marketing/COPY_JIANSHU3.md](marketing/COPY_JIANSHU3.md) | COPY_JIANSHU3 — 简书第三篇（Agent 多平台自动运营 · 随笔归档） | 历史归档 | 2026-12-30 |
| [docs/marketing/COPY_JUEJIN.md](marketing/COPY_JUEJIN.md) | 一、三条路线，三种抽象层 | 历史归档 | 2026-12-30 |
| [docs/marketing/COPY_JUEJIN3.md](marketing/COPY_JUEJIN3.md) | COPY_JUEJIN3 — 掘金第三篇（Dogfooding 实录 · 挂「AI 编程」话题） | 历史归档 | 2026-12-30 |
| [docs/marketing/COPY_JUEJIN4.md](marketing/COPY_JUEJIN4.md) | COPY_JUEJIN4 — 掘金第四篇（A/B 测试 · 挂「AI 编程」话题） | 历史归档 | 2026-12-30 |
| [docs/marketing/COPY_JUEJIN5.md](marketing/COPY_JUEJIN5.md) | COPY_JUEJIN5 — 浏览器自动化，别把截图喂给 Agent | 历史归档 | 2026-12-30 |
| [docs/marketing/COPY_JUEJIN6.md](marketing/COPY_JUEJIN6.md) | COPY_JUEJIN6 — AI 点不动网页按钮？八成是它根本"看不见"页面 | 历史归档 | 2026-12-30 |
| [docs/marketing/COPY_JUEJIN7.md](marketing/COPY_JUEJIN7.md) | COPY_JUEJIN7 — 浏览器自动化三剑客：MCP、Skill、裸脚本，我怎么选 | 历史归档 | 2026-12-30 |
| [docs/marketing/COPY_JUEJIN8.md](marketing/COPY_JUEJIN8.md) | COPY_JUEJIN8 — 为什么浏览器自动化 Demo 个个惊艳，一到真实业务就开始失控？ | 历史归档 | 2026-12-30 |
| [docs/marketing/COPY_OSCHINA.md](marketing/COPY_OSCHINA.md) | 给 Agent 的浏览器为什么要"可见"：一个 Electron + MCP 的实现 | 历史归档 | 2026-12-30 |
| [docs/marketing/COPY_OSCHINA3.md](marketing/COPY_OSCHINA3.md) | COPY_OSCHINA3 — 开源中国第三篇（Agent 多平台自动运营 · 开源语境） | 历史归档 | 2026-12-30 |
| [docs/marketing/COPY_OSCHINA_DONGTAN.md](marketing/COPY_OSCHINA_DONGTAN.md) | COPY_OSCHINA_DONGTAN — 开源中国「动弹」预热（100 字内） | 历史归档 | 2026-12-30 |
| [docs/marketing/COPY_OTHERS.md](marketing/COPY_OTHERS.md) | 其余平台成稿（可直接发 / 投稿大纲） | 历史归档 | 2026-12-30 |
| [docs/marketing/COPY_SEGMENTFAULT1.md](marketing/COPY_SEGMENTFAULT1.md) | COPY_SEGMENTFAULT1 — SegmentFault 首篇（纯踩坑 · 零推广） | 历史归档 | 2026-12-30 |
| [docs/marketing/COPY_TIER2.md](marketing/COPY_TIER2.md) | 第二梯队成稿（简书 / OSChina / 51CTO） | 历史归档 | 2026-12-30 |
| [docs/marketing/COPY_TOUTIAO2.md](marketing/COPY_TOUTIAO2.md) | 头条版（重写稿，非翻译复用） | 历史归档 | 2026-12-30 |
| [docs/marketing/COPY_ZHIHU2.md](marketing/COPY_ZHIHU2.md) | COPY_ZHIHU2 — 知乎第二答（原理向 · 富文本编辑器自动化角度） | 历史归档 | 2026-12-30 |
| [docs/marketing/COPY_ZHIHU3.md](marketing/COPY_ZHIHU3.md) | COPY_ZHIHU3 — 知乎第三篇（Agent 多平台自动运营 · 专栏文章） | 历史归档 | 2026-12-30 |
| [docs/marketing/COPY_ZHIHU4.md](marketing/COPY_ZHIHU4.md) | COPY_ZHIHU4 — 知乎回答#3（AIAgent 省时间了吗 · Dogfooding 实录） | 历史归档 | 2026-12-30 |
| [docs/marketing/COPY_ZHIHU5.md](marketing/COPY_ZHIHU5.md) | COPY_ZHIHU5 — 知乎回答#4（同一任务分配不同模型 · 三级路由） | 历史归档 | 2026-12-30 |
| [docs/marketing/COPY_ZHIHU6.md](marketing/COPY_ZHIHU6.md) | COPY_ZHIHU6 — 知乎回答#5（深度研究 vs AI agent · 自主性的信任结构） | 历史归档 | 2026-12-30 |
| [docs/marketing/DATA_LOG.md](marketing/DATA_LOG.md) | DATA_LOG — ai-browser 推广数据日志 | 历史归档 | 2026-12-30 |
| [docs/marketing/DISCUSSIONS_SEED.md](marketing/DISCUSSIONS_SEED.md) | DISCUSSIONS_SEED — GitHub Discussions 自问自答种子（3 条） | 历史归档 | 2026-12-30 |
| [docs/marketing/FARM_COMMENTS.md](marketing/FARM_COMMENTS.md) | 养号评论草稿（HN / Reddit，D-3 ~ D-1 执行） | 历史归档 | 2026-12-30 |
| [docs/marketing/LAUNCH_PLAN.md](marketing/LAUNCH_PLAN.md) | ai-browser 发布运营方案（v1，2026-10-13） | 历史归档 | 2026-12-30 |
| [docs/marketing/OPS_REVIEW_2026-10-19.md](marketing/OPS_REVIEW_2026-10-19.md) | ai-browser 运营复盘：为什么发了这么多篇，还是 4 个 Star | 历史归档 | 2026-12-30 |
| [docs/marketing/OPS_WEEKLY_2026-10-21.md](marketing/OPS_WEEKLY_2026-10-21.md) | ai-browser 运营周报 · 2026-10-21（国内平台专场） | 历史归档 | 2026-12-30 |
| [docs/marketing/OPS_WEEKLY_2026-10-29.md](marketing/OPS_WEEKLY_2026-10-29.md) | ai-browser 运营周报 · W1 复盘（2026-10-22 → 2026-10-28） | 历史归档 | 2026-12-30 |
| [docs/marketing/OUTREACH.md](marketing/OUTREACH.md) | 定向邀请包（10+ 个高匹配触点，全部附即用话术） | 历史归档 | 2026-12-30 |
| [docs/marketing/PER_PLATFORM_PLAYBOOK.md](marketing/PER_PLATFORM_PLAYBOOK.md) | 逐平台写稿规范（PER_PLATFORM_PLAYBOOK） | 历史归档 | 2026-12-30 |
| [docs/marketing/PLATFORM_FACTS.md](marketing/PLATFORM_FACTS.md) | 平台事实卡（PLATFORM_FACTS） | 历史归档 | 2026-12-30 |
| [docs/marketing/PLATFORM_STRATEGY.md](marketing/PLATFORM_STRATEGY.md) | ai-browser 各平台运营方向（战略切换：0→1 种子用户 · 2026-10-28 重定） | 历史归档 | 2026-12-30 |
| [docs/marketing/PROMO_CN.md](marketing/PROMO_CN.md) | AI Browser — 人类看像素，AI 看语义树 | 历史归档 | 2026-12-30 |
| [docs/marketing/PR_BILIBILI.md](marketing/PR_BILIBILI.md) | B站软文（视频）— 《给 AI 装上"手和眼睛"》 | 历史归档 | 2026-12-30 |
| [docs/marketing/PR_JUEJIN.md](marketing/PR_JUEJIN.md) | 不用截图和 OCR：给 Agent 喂"语义树"的浏览器是怎么设计的 | 历史归档 | 2026-12-30 |
| [docs/marketing/PR_TOUTIAO.md](marketing/PR_TOUTIAO.md) | AI 装了这个浏览器工具，从"啥也打不开"变成"啥都会干" | 历史归档 | 2026-12-30 |
| [docs/marketing/PR_ZHIHU.md](marketing/PR_ZHIHU.md) | 给 Agent 装一个"眼睛"：一个 2 线 Star 的宝藏项目，让 AI 从"睁眼瞎"变成"无所不能" | 历史归档 | 2026-12-30 |
| [docs/marketing/README.md](marketing/README.md) | docs/marketing/ | 历史归档 | 2026-12-30 |
| [docs/marketing/READY_TO_POST.md](marketing/READY_TO_POST.md) | 明日待发成稿包（READY_TO_POST） | 历史归档 | 2026-12-30 |
| [docs/marketing/REGISTRY_SYNC_RUNBOOK.md](marketing/REGISTRY_SYNC_RUNBOOK.md) | REGISTRY_SYNC_RUNBOOK — MCP Registry 同步操作手册 | 历史归档 | 2026-12-30 |
| [docs/marketing/RELEASE_v1.2.0.md](marketing/RELEASE_v1.2.0.md) | AI Browser v1.2.0 | 历史归档 | 2026-12-30 |
| [docs/marketing/SHOW_HN.md](marketing/SHOW_HN.md) | SHOW_HN | 历史归档 | 2026-12-30 |
| [docs/marketing/SUBMISSIONS.md](marketing/SUBMISSIONS.md) | 周刊/日报投稿 issue 终稿（已按各刊真实模板） | 历史归档 | 2026-12-30 |
| [docs/marketing/SUPPORT_ACTIONS.md](marketing/SUPPORT_ACTIONS.md) | GitHub Support 工单：请求解除账号级 Actions 禁用 | 历史归档 | 2026-12-30 |
| [docs/marketing/V2EX_PUBLISH_RUNBOOK.md](marketing/V2EX_PUBLISH_RUNBOOK.md) | V2EX 发帖执行手册（Runbook） | 历史归档 | 2026-12-30 |

## archive/ · audit/ · evidence/

| 路径 | 作用 | 状态 | 最后核对日期 |
| --- | --- | --- | --- |
| [docs/archive/2026-10-30-audit/TODO.md](archive/2026-10-30-audit/TODO.md) | TODO — 内存分析 & 崩溃待办 | 历史归档 | 2026-12-30 |
| [docs/archive/2026-10-30-audit/findings.md](archive/2026-10-30-audit/findings.md) | Findings（审计证据与发现） | 历史归档 | 2026-12-30 |
| [docs/archive/2026-10-30-audit/progress.md](archive/2026-10-30-audit/progress.md) | Progress | 历史归档 | 2026-12-30 |
| [docs/archive/2026-10-30-audit/task_plan.md](archive/2026-10-30-audit/task_plan.md) | 任务计划：AI Browser 全模块代码审计（只读，不改代码） | 历史归档 | 2026-12-30 |
| [docs/audit/pm-2026-10-30/00-overview.md](audit/pm-2026-10-30/00-overview.md) | M0 · 总报告：产品、架构与 30 天路线图 | 历史归档 | 2026-12-30 |
| [docs/audit/pm-2026-10-30/01-entry-lifecycle.md](audit/pm-2026-10-30/01-entry-lifecycle.md) | M1 · 入口 / 进程 / 窗口 / 生命周期 | 历史归档 | 2026-12-30 |
| [docs/audit/pm-2026-10-30/02-transport-protocol.md](audit/pm-2026-10-30/02-transport-protocol.md) | M2 · 传输与协议（WS / JSON-RPC / MCP / CLI） | 历史归档 | 2026-12-30 |
| [docs/audit/pm-2026-10-30/03-tabs-views.md](audit/pm-2026-10-30/03-tabs-views.md) | M3 · 标签 / 视图 / 布局 / 崩溃恢复 | 历史归档 | 2026-12-30 |
| [docs/audit/pm-2026-10-30/04-read-layer.md](audit/pm-2026-10-30/04-read-layer.md) | M4 · 语义树读层（默认 DOM / AX / 帧 / 覆盖率） | 历史归档 | 2026-12-30 |
| [docs/audit/pm-2026-10-30/05-act-layer.md](audit/pm-2026-10-30/05-act-layer.md) | M5 · 操作层（受信输入 / 兜底 / 效果判定） | 历史归档 | 2026-12-30 |
| [docs/audit/pm-2026-10-30/06-observability.md](audit/pm-2026-10-30/06-observability.md) | M6 · 观测层（网络 / Canvas / 下载 / 错误日志 / 能力探针 / Diff） | 历史归档 | 2026-12-30 |
| [docs/audit/pm-2026-10-30/07-crosscutting-preload.md](audit/pm-2026-10-30/07-crosscutting-preload.md) | M7 · 横切库与 preload 安全边界 | 历史归档 | 2026-12-30 |
| [docs/audit/pm-2026-10-30/08-test-quality.md](audit/pm-2026-10-30/08-test-quality.md) | M8 · 测试与质量体系 | 历史归档 | 2026-12-30 |
| [docs/audit/pm-2026-10-30/09-build-release-docs.md](audit/pm-2026-10-30/09-build-release-docs.md) | M9 · 构建 / 发布 / 分发 / 文档与产品一致性 | 历史归档 | 2026-12-30 |
| [docs/audit/pm-2026-10-30/README.md](audit/pm-2026-10-30/README.md) | AI Browser 全模块审计（PM / 架构视角）· 2026-10-30 | 历史归档 | 2026-12-30 |
| [docs/evidence/docker-baseline-arm64-20261216/README.md](evidence/docker-baseline-arm64-20261216/README.md) | ARM64 Docker baseline evidence — 2026-12-16 | 历史归档 | 2026-12-30 |
| [docs/evidence/docker-baseline-arm64-20261216/build-context-filtering.md](evidence/docker-baseline-arm64-20261216/build-context-filtering.md) | Docker build-context filtering evidence — 2026-12-16 | 历史归档 | 2026-12-30 |
| [docs/evidence/synology-d1-arm64-20261216/README.md](evidence/synology-d1-arm64-20261216/README.md) | Synology D1 ARM64 candidate validation — blocked | 历史归档 | 2026-12-30 |
