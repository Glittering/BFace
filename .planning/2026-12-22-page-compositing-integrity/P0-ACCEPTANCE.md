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
- 使用 Quartz `CGWindowListCreateImage` 按目标 BFace Window ID 捕获窗口本身，避免全屏录制被其他应用遮挡。
- 测试显式激活 fixture 标签并显示 E2E 窗口；窗口必须在屏幕上。
- 根据页面 view bounds 和窗口 backing scale，分别分析页面顶部标记带与其上方 8px Chrome gap。
- 必须同时检测到页面标记；页面标记缺失时 FAIL，禁止把“没有采到内容”误判为“没有泄漏”。
- 输出窗口 ID、图像尺寸、backing scale、页面标记比例和 gap 标记比例。
- 至少覆盖：初次加载稳定态、导航切换后的稳定态、窗口缩放后的稳定态。

### P0-E2 运行时视图栈快照
- 能识别页面视图、Page Backdrop、头部/其他辅助视图在 contentView.children 中的顺序。
- 对每个视图记录 bounds；对页面和背板记录圆角（若 API 可读）。
- 对每个状态记录 activeTab、page view、backdrop 和 tabBar 的挂载/可见性。
- 在初始态、导航、窗口缩放状态各取一次快照；标签切换的 z-order 由 PageManager 单测覆盖，全屏边界留给阶段 2。
- 诊断快照不能改变视图层级或触发重绘。

## 验收条件
- P0-U1 全部 PASS。
- P0-E1 在真实 Mac 上至少连续 3 轮有效窗口采集；每轮页面标记均可见，所有 gap 区域标记比例均为 0。
- P0-E2 能在初始、导航、缩放状态给出明确的视图栈/边界证据；若原始问题无法复现，报告“未复现”，不得推断已修复。
- 无真实屏幕采集依赖时，P0-E1 标记 SKIP；不能用单元测试替代真实像素验收。
- 本阶段不得修改生产渲染行为。新增诊断 API 若确有必要，必须先有对应契约测试，且只读、无副作用。

## 非目标
- 不在本阶段修复背景更新导航问题。
- 不删除 WebContentsView 或 Page Backdrop。
- 不改变 PANEL_GAP / PANEL_RADIUS / TAB_BAR_HEIGHT。
