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
- 结果：PASS，1 个文件、332 个测试通过（初版）。

### P0-E2：只读视图栈诊断契约（先红后实现）
- 测试要求 `ui.window_bounds` 返回 tab-bar、page-backdrop、page 的有序快照，并证明重复读取不改变 children 顺序。
- 第一次运行：FAIL，333 tests 中 332 PASS / 1 FAIL；唯一失败为 `snapshot.viewStack` 是 undefined。
- 随后增加 `visible` 断言，再次运行先红，证明旧快照也缺少原生 View 可见状态。
- 根据 Electron 45 `View.getVisible()` 类型定义实现可见性读取。
- 测试提交：`8aec2ed`、`d27c540`。

### P0-E1：真实窗口像素边界 E2E
- 新增 `e2e/compositing_ws.cjs` 和 `e2e/_compositing_pixels.py`。
- Fixture 在网页 viewport 顶部绘制洋红色 12px 标记；测试分析页面顶部 8px Chrome gap，检测页面标记是否泄漏。
- 覆盖初始态、导航后、窗口缩放后三个状态；真实像素部分复用 `e2e/_win_capture.py` 的 Quartz/60fps 采集。
- JS/Python 语法检查：PASS。
- 真实屏幕像素采集：SKIP。当前机器 Python 缺少 `pyobjc-framework-Quartz`，没有可用 Quartz/numpy/Pillow 组合；因此未运行录屏和像素分析。**像素边界仍未验收。**

### P0-E2：只读视图栈诊断实现
- 位置：`src/main/page_manager.js:windowBounds()`
- 提交：`f126412 feat(diagnostics): expose read-only native view stack`
- 新增字段：`activeTab`、`viewStack[]`（role/index/tabId/bounds/visible/frameRadius）。
- 只遍历当前 contentView.children；按对象身份识别 page/backdrop，按 tab_bar.html 文档 URL 识别头部。
- 不执行 attach/raise/invalidate，不输出网页 URL。
- 测试命令：`PATH=/opt/homebrew/bin:$PATH node node_modules/vitest/vitest.mjs run tests/test_page_manager.js tests/test_page_manager_contract.js --reporter=dot`
- 结果：PASS，2 个文件、339 个测试通过。
- E2E 命令：`PATH=/opt/homebrew/bin:$PATH node e2e/compositing_ws.cjs`
- 结果：只读诊断 PASS 21 / FAIL 0；初始、导航、缩放三个状态均确认 tab-bar、page-backdrop、active page 的栈关系、bounds、圆角契约和诊断只读性。
- 像素采集仍 SKIP；E2E 没有报告像素 PASS。

### P0-E3：修正既有布局 E2E 的过期断言
- 运行原 `e2e/layout_ws.cjs` 首次结果：PASS 19 / FAIL 6。
- 失败证据：测试仍硬编码 tabBarHeight=74、页面占满内容宽度；实际产品配置为 86px 头部，页面卡片四周各留 8px 外缝（实测 page bounds：x=8、y=94、width=content-16、height=content-102）。
- 判定：这是过期测试假设，不是生产布局错误。未修改生产布局。
- 修正：E2E 从 `config.tabBarHeight` 和 `PANEL_GAP` 读取当前契约，断言页面卡片的 x/y/width/height。
- 命令：`PATH=/opt/homebrew/bin:$PATH node e2e/layout_ws.cjs`
- 结果：PASS 25 / FAIL 0，包含窗口 800×600、1100×900、900×700 缩放和导航稳定性。

### 当前实现范围
- 生产代码仅增加 `PageManager.windowBounds()` 的只读视图栈诊断字段。
- 测试维护只修正过期的 E2E 几何预期；未改变页面布局、z-order、背景色、背景导航、Renderer CSS 或 surface 生命周期。
- 诊断字段用于后续异常帧归属，不是对截图问题的修复。

### 当前状态
- [x] 项目规划与治理规则提交（`fadf060`）。
- [x] P0 页面/背板几何、z-order、圆角测试（`8aec2ed`）。
- [x] P0 可见性契约测试（`d27c540`）。
- [x] P0 只读视图栈诊断实现（`f126412`）。
- [x] P0 只读视图栈诊断运行时 21/21。
- [x] 既有布局 E2E 过期断言修正并通过 25/25。
- [ ] P0 真实屏幕像素边界采集（SKIP，依赖缺失）。
- [ ] 阶段 1：背景表面职责与主题更新。
- [ ] 阶段 2：头部与页面原生边界契约。
- [ ] 阶段 3：状态转换和真实像素回归。
- [ ] 阶段 4：清理与最终验收。
