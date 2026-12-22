# P0 验收标准：页面合成边界取证

## 目的
不改变生产渲染行为，建立可以回答“页面内容是否出现在 Chrome 背景缝隙、异常帧发生时视图树是什么状态”的诊断测试。

## 自动化用例

### P0-U1 PageManager 几何与 z-order
- 页面背板 bounds 等于页面卡片完整矩形。
- 活动页紧邻背板上方。
- 所有后台页低于背板。
- 活动标签变化后仍满足以上顺序。
- 页面与背板圆角同步变化。
- 命令：`PATH=/opt/homebrew/bin:$PATH node node_modules/vitest/vitest.mjs run tests/test_page_manager.js`

### P0-E1 真实窗口 Chrome 缝隙像素
- 使用本地 fixture，网页 viewport 顶部绘制高对比度洋红色标记带。
- 从 macOS 实际屏幕以固定 60fps 录制 BFace 窗口。
- 录制区域必须按当前 Quartz 窗口位置和 App 实际 content bounds 计算，禁止硬编码屏幕坐标。
- 只分析页面卡片顶部 8px Chrome gap；该区域不得出现 fixture 洋红标记。
- 测试必须检查窗口在屏幕上、采集到足量帧、帧内容有变化；不满足则 FAIL 或 SKIP，禁止 PASS。
- 输出每轮帧数、异常帧数量、标记像素比例、页面 view bounds 和窗口几何。
- 至少覆盖：初次加载稳定态、导航切换后的稳定态、窗口缩放后的稳定态。

### P0-E2 运行时视图栈快照
- 能识别页面视图、Page Backdrop、头部/其他辅助视图在 contentView.children 中的顺序。
- 对每个视图记录 bounds；对页面和背板记录圆角（若 API 可读）。
- 对每个状态记录 activeTab、page view、backdrop 和 tabBar 的挂载/可见性。
- 在初始态、导航、标签切换、窗口缩放、全屏状态各取一次快照。
- 诊断快照不能改变视图层级或触发重绘。

## 验收条件
- P0-U1 全部 PASS。
- P0-E1 在真实 Mac 前台窗口上至少连续 3 轮有效采集，所有 gap 区域异常帧数为 0。
- P0-E2 能在异常发生时给出明确的视图栈/边界证据；若问题无法复现，报告“未复现”，不得推断已修复。
- 无真实屏幕采集依赖时，P0-E1 标记 SKIP；不能用单元测试替代真实像素验收。
- 本阶段不得修改生产渲染行为。新增诊断 API 若确有必要，必须先有对应契约测试，且只读、无副作用。

## 非目标
- 不在本阶段修复背景更新导航问题。
- 不删除 WebContentsView 或 Page Backdrop。
- 不改变 PANEL_GAP / PANEL_RADIUS / TAB_BAR_HEIGHT。
