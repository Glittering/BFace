# Progress — Page Compositing Integrity

## 2026-12-22：计划与阶段 0

### 基线
- 项目路径：`/Users/Zhuanz/Documents/trae_projects/ai-browser`
- 分支：`main`
- 计划建立前 HEAD：`82bb06d`
- 工作区原有未跟踪文件：`AGENTS.md`；本任务不触碰、不纳入提交。
- 本任务开始时本地 `main` 领先 `origin/main` 24 个提交；当前不推送远程。

### 关键架构证据
- `src/shared/panel_layout.cjs` 是页面/侧栏几何的单一来源，暂不重写。
- 项目已有 Electron 45 实测记录：裸 View 的 `setBackgroundColor` 不保证产生合成帧，Page Backdrop 使用一次性 data URL WebContentsView 有其历史原因；不能直接删除。
- `setBackdropBackground()`、`ensureChromeBase()`、`syncChromeBaseColor()` 通过 data URL 导航更新背景，属于待测候选风险，不是已确认根因。

## 阶段 0：测试先行

### P0-U1：PageManager 页面/背板合成契约
- 文件：`tests/test_page_manager.js`
- 新增测试覆盖：背板完整页面矩形、活动页/背板/后台页 z-order、切换活动标签后 z-order、页面和背板圆角同步。
- 运行：`PATH=/opt/homebrew/bin:$PATH node node_modules/vitest/vitest.mjs run tests/test_page_manager.js --reporter=dot`
- 结果：PASS，1 个文件、332 个测试通过（初版）。

### P0-E2：只读视图栈诊断契约（先红后实现）
- 新增测试要求 `ui.window_bounds` 返回 tab-bar、page-backdrop、page 的有序快照，并证明重复读取不改变 children 顺序。
- 第一次运行：FAIL，333 tests 中 332 PASS / 1 FAIL；唯一失败为 `snapshot.viewStack` 是 undefined，证明旧诊断缺少完整视图栈。
- 后续补充可见性字段测试：再一次先红，实际快照缺少 `visible`；依据 Electron 45 `View.getVisible()` 类型定义，将可见性纳入契约。
- 测试提交：`8aec2ed`（视图栈诊断测试与像素测试框架）。

### P0-E1：真实窗口像素边界 E2E
- 新增 `e2e/compositing_ws.cjs` 和 `e2e/_compositing_pixels.py`。
- Fixture 在网页 viewport 顶部绘制洋红色 12px 标记；测试分析页面顶部 8px Chrome gap，检测页面标记是否泄漏。
- 覆盖初始态、导航后、窗口缩放后三个状态；真实像素部分复用 `e2e/_win_capture.py` 的 Quartz/60fps 采集。
- JS/Python 语法检查：PASS。
- 运行：`PATH=/opt/homebrew/bin:$PATH node e2e/compositing_ws.cjs`
- 只读视图栈诊断：PASS 21 / FAIL 0，三个状态均确认 tab-bar、page-backdrop、active page 的栈关系、bounds 和圆角一致。
- 真实屏幕像素采集：SKIP。当前机器 Python 缺少 `pyobjc-framework-Quartz`，没有可用 Quartz/numpy/Pillow 组合；因此未运行录屏和像素分析。**像素边界仍未验收。**

### P0-E2 诊断实现（待提交）
- 位置：`src/main/page_manager.js:windowBounds()`
- 新增只读字段：`activeTab`、`viewStack[]`（role/index/tabId/bounds/visible/frameRadius）。
- 只遍历当前 contentView.children；按对象身份识别 page/backdrop，按 tab_bar.html 文档 URL 识别头部。
- 不执行 attach/raise/invalidate，不输出网页 URL。
- 运行：`PATH=/opt/homebrew/bin:$PATH node node_modules/vitest/vitest.mjs run tests/test_page_manager.js tests/test_page_manager_contract.js --reporter=dot`
- 结果：PASS，2 个文件、339 个测试通过。
- 运行 E2E：只读诊断 21/21 PASS；像素采集 SKIP（原因见上）。

### 当前实现范围
- 生产代码仅增加 `PageManager.windowBounds()` 的只读视图栈诊断字段。
- 未改变页面布局、z-order、背景色、背景导航、Renderer CSS 或 surface 生命周期。
- 这项诊断用于后续异常帧归属，不是对截图问题的修复。

### 当前状态
- [x] 项目规划与治理规则提交（`fadf060`）。
- [x] P0 页面/背板几何、z-order、圆角测试提交（`8aec2ed`）。
- [x] P0 视图栈诊断测试先红后实现。
- [x] P0 运行时只读视图栈诊断 21/21。
- [ ] P0 真实屏幕像素边界采集（SKIP，依赖缺失）。
- [ ] 阶段 1：背景表面职责与主题更新。
- [ ] 阶段 2：头部与页面原生边界契约。
- [ ] 阶段 3：状态转换和真实像素回归。
- [ ] 阶段 4：清理与最终验收。
