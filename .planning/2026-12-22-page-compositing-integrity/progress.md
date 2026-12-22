# Progress — Page Compositing Integrity

## 2026-12-22：计划建立

### 基线
- 项目路径：`/Users/Zhuanz/Documents/trae_projects/ai-browser`
- 分支：`main`
- 计划建立前 HEAD：`82bb06d`
- 计划建立前工作区：存在用户已有未跟踪文件 `AGENTS.md`；本任务不触碰、不纳入提交。
- 分支状态：本任务开始时本地 `main` 领先 `origin/main` 24 个提交；规划提交后领先 25 个提交；本任务不推送远程。

### 已盘点
- 布局：`src/shared/panel_layout.cjs`
- 主进程：`src/main/index.js`
- 页面管理：`src/main/page_manager.js`
- 头部：`src/renderer/tab_bar.html`
- 现有测试：`tests/test_panel_layout.js`、`tests/test_page_manager.js`、`tests/test_page_manager_contract.js`、`tests/test_view_liveness.js`
- 现有 E2E：`e2e/layout_ws.cjs`、`e2e/flicker_ws.cjs`、`e2e/background_ws.cjs`、`e2e/paint_ws.cjs`

### 关键修正
此前分析曾提出“纯色背景不应该通过 HTML 文档导航”。这只是设计方向，不能直接作为实施结论。代码中已有 Electron 45 实测记录：裸 View 背景色不能保证产生合成帧，页面背板必须使用能实际绘制的 WebContentsView。后续必须保留这条证据，先以真实像素测试验证任何替代方案。

## 阶段 0：测试先行进展

### 0A：PageManager 页面/背板合成契约（测试已增加）
- 修改：`tests/test_page_manager.js`
- FakeView 增加 `setBorderRadius` 观测能力。
- 新增测试：
  1. 页面背板覆盖完整页面卡片矩形；
  2. 活动页位于背板上方，后台页位于背板下方；
  3. 切换活动标签后，背板仍紧邻活动页下方；
  4. 所有页面视图与背板同步使用相同圆角，且可恢复为 0。
- 测试命令：`PATH=/opt/homebrew/bin:$PATH node node_modules/vitest/vitest.mjs run tests/test_page_manager.js --reporter=dot`
- 结果：PASS，1 个测试文件、332 个测试通过。
- 说明：这是当前正确行为的 characterization/contract test，不代表已证明用户截图问题已复现或已修复；本步骤没有改生产代码。
- 工具环境：Remote Arc 进程的 PATH 默认不包含 Homebrew，直接 `npx` 失败（command not found）；显式加入 `/opt/homebrew/bin` 后测试正常执行。后续命令沿用显式 PATH。

### 当前状态
- [x] 项目规划和治理规则建立并提交。
- [x] 阶段 0A：PageManager 页面/背板几何、z-order、圆角契约测试。
- [ ] 阶段 0B：真实窗口像素边界测试和运行时视图树取证。
- [ ] 阶段 1：背景表面职责与主题更新。
- [ ] 阶段 2：头部与页面原生边界契约。
- [ ] 阶段 3：状态转换和真实像素回归。
- [ ] 阶段 4：清理与最终验收。
