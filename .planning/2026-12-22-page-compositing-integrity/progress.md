# Progress — Page Compositing Integrity

## 2026-12-22：计划与阶段 0

### 基线
- 项目路径：`/Users/Zhuanz/Documents/trae_projects/ai-browser`
- 分支：`main`
- 计划建立前 HEAD：`82bb06d`
- 工作区原有未跟踪文件：`AGENTS.md`；本任务不触碰、不纳入提交。
- 本任务开始时本地 `main` 领先 `origin/main` 24 个提交；规划提交后领先 25；测试提交后领先 26；不推送远程。

### 已盘点
- 布局：`src/shared/panel_layout.cjs`
- 主进程：`src/main/index.js`
- 页面管理：`src/main/page_manager.js`
- 头部：`src/renderer/tab_bar.html`
- 单测：`tests/test_panel_layout.js`、`tests/test_page_manager.js`、`tests/test_page_manager_contract.js`、`tests/test_view_liveness.js`
- E2E：`e2e/layout_ws.cjs`、`e2e/flicker_ws.cjs`、`e2e/background_ws.cjs`、`e2e/paint_ws.cjs`

### 关键修正
此前分析曾提出“纯色背景不应该通过 HTML 文档导航”。这只是设计方向，不能直接作为实施结论。代码中已有 Electron 45 实测记录：裸 View 背景色不能保证产生合成帧，页面背板必须使用能实际绘制的 WebContentsView。后续必须保留这条证据，先以真实像素测试验证任何替代方案。

## 阶段 0：测试先行

### P0-U1：PageManager 页面/背板合成契约
- 文件：`tests/test_page_manager.js`
- FakeView 增加 `setBorderRadius` 观测能力。
- 新增测试覆盖：背板完整页面矩形、活动页/背板/后台页 z-order、切换活动标签后 z-order、页面和背板圆角同步。
- 命令：`PATH=/opt/homebrew/bin:$PATH node node_modules/vitest/vitest.mjs run tests/test_page_manager.js --reporter=dot`
- 结果：PASS，1 个文件、332 个测试通过（该时点）。

### P0-E2：只读视图栈诊断契约（先红后实现）
- 新增测试要求 `ui.window_bounds` 返回 tab-bar、page-backdrop、page 的有序快照，并证明重复读取不改变 children 顺序。
- 第一次运行：FAIL，333 tests 中 332 PASS / 1 FAIL；唯一失败为 `snapshot.viewStack` 是 undefined。失败精确证明现有诊断缺少完整视图栈，符合预期的测试先行红灯。
- 随后实现只读快照：只读取 `contentView.children`，按对象身份识别 page/backdrop，按 tab_bar.html 文档 URL 识别头部，记录 index、role、tabId、bounds 和已应用 frameRadius；不执行 attach/raise/invalidate，不输出网页 URL。
- 实现后重跑：PASS，1 个文件、333 个测试通过。

### P0-E1：真实窗口像素边界 E2E
- 新增 `e2e/compositing_ws.cjs` 和 `e2e/_compositing_pixels.py`。
- Fixture 在网页 viewport 顶部绘制洋红色 12px 标记；测试分析页面顶部 8px Chrome gap，检测页面标记是否泄漏。
- 覆盖初始态、导航后、窗口缩放后三个状态；同时检查真实窗口几何、视图栈、背板/活动页顺序、圆角和诊断只读性。
- JS/Python 语法检查：PASS。
- 运行命令：`PATH=/opt/homebrew/bin:$PATH node e2e/compositing_ws.cjs`
- 结果：只读运行时诊断 PASS 21 / FAIL 0，三个状态均确认 tab-bar、page-backdrop、active page 的栈关系和 bounds 稳定。
- 真实屏幕像素采集：SKIP。当前机器可用 Python 缺少 `pyobjc-framework-Quartz`，且未检测到可用的 Quartz/numpy/Pillow 组合；因此未运行录屏和像素分析。**P0-E1 尚未通过，不能报告像素边界 PASS。**
- 该 SKIP 不影响只读视图栈诊断结果，但阶段 0 不能整体关闭。

### 当前实现范围
- 生产代码目前只增加 `PageManager.windowBounds()` 的只读 `viewStack` 诊断字段。
- 没有改变页面布局、z-order、背景色、背景导航、Renderer CSS 或 surface 生命周期。
- 这项诊断用于后续异常帧归属，不是对截图问题的修复。

### 当前状态
- [x] 项目规划与治理规则提交。
- [x] P0-U1 页面/背板几何、z-order、圆角契约。
- [x] P0-E2 只读原生视图栈诊断（单测先红后实现；真实 Electron 运行时 21/21）。
- [ ] P0-E1 真实屏幕像素边界采集（SKIP，依赖缺失）。
- [ ] 阶段 1：背景表面职责与主题更新。
- [ ] 阶段 2：头部与页面原生边界契约。
- [ ] 阶段 3：状态转换和真实像素回归。
- [ ] 阶段 4：清理与最终验收。
