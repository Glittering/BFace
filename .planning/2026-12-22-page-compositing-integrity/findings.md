# Findings — Page Compositing Integrity

## F-001：用户截图异常尚无运行时归属证据
- 状态：OPEN
- 证据：2026-12-22 用户提供截图，地址栏下方与页面主体之间出现疑似页面内容的残留图案。
- 已知：该区域按布局设计应属于 Chrome 背景。
- 未知：实际绘制该像素的 native view、surface、z-order、bounds、可见性和具体帧时间。
- 结论：不能把异常直接归因于 CSS 透明、页面越界或合成器残帧。

## F-002：布局模型集中，暂不应重写
- 状态：SUPPORTED
- 位置：`src/shared/panel_layout.cjs`。
- 证据：页面/侧栏布局由 `computePanels()` 统一计算，PageManager 通过 inset 派生页面 bounds。
- 决策：保留布局模型；阶段 0 验证计算结果是否正确落实到原生视图。

## F-003：裸 View 背景色不保证产生合成帧
- 状态：SUPPORTED BY EXISTING PROJECT EXPERIMENT
- 位置：`src/main/index.js` 页面背板创建处，约 1839 行附近。
- 代码注释记录：Electron 45 上裸 View 的 `setBackgroundColor` 不产生合成帧；页面背板曾在 bounds/z-order 正确时仍露出上一页，改用一次性 data URL WebContentsView 后解决。
- 决策：不删除页面背板 WebContentsView，不把“少一个 WebContentsView”作为目标。任何替代方案必须先通过真实像素测试。

## F-004：背景主题更新会触发文档导航
- 状态：CANDIDATE DESIGN DEFECT; CAUSAL LINK UNPROVEN
- 位置：
  - `src/main/page_manager.js:setBackdropBackground()`
  - `src/main/index.js:ensureChromeBase()`
  - `src/main/index.js:syncChromeBaseColor()`
- 现象：Page Backdrop 的主题更新同时调用 `setBackgroundColor` 和 `webContents.loadURL(data:...)`；Chrome base 的颜色变化也通过主窗口 webContents 的 data URL 导航更新。
- 风险：将颜色状态变化耦合到导航生命周期，可能产生旧帧/导航竞争或改变主窗口 webContents 的预期状态。
- 重要限制：项目注释同时说明这些 WebContentsView 的存在是为了确保实际合成帧。因此不能简单删除导航/视图；必须先测试固定文档内更新或其他替代机制的真实像素结果。
- 决策：阶段 0 先采证，阶段 1 测试先行。

## F-005：头部存在两套相关状态
- 状态：RISK IDENTIFIED
- 位置：`src/main/index.js` 的原生 tabBarView bounds；`src/renderer/tab_bar.html` 的 `html.is-fullscreen #canopy { transform: translateY(-100%) }`。
- 风险：主进程控制原生视图几何，Renderer 控制内部元素 transform；两者时间/状态不一致时可能出现短暂视觉差异。
- 决策：不直接移除动画。阶段 2 建立原生 bounds 与 renderer transform 的边界测试。

## F-006：已有真实帧采集资产可复用
- 状态：SUPPORTED
- 位置：`e2e/flicker_ws.cjs`、`e2e/_win_capture.py`。
- 证据：现有测试使用 60fps avfoundation、Quartz 实时窗口 rect 和采集有效性检查；避免固定坐标和变帧率采集造成假阴性。
- 决策：优先扩展/复用，避免另造一套屏幕采集系统。

## F-007：测试覆盖存在分层缺口
- 状态：SUPPORTED BY INVENTORY
- 现有：`tests/test_panel_layout.js`、`tests/test_page_manager.js`、`tests/test_page_manager_contract.js`、`tests/test_view_liveness.js`、`e2e/layout_ws.cjs`、`e2e/flicker_ws.cjs`、`e2e/background_ws.cjs`。
- 缺口：尚未发现一套将视图树契约、真实屏幕像素区域和状态转换帧统一起来的专项验收。
- 决策：阶段 0 建立边界契约，复用现有 E2E 采集能力。

## F-008：window_bounds 缺少完整视图栈，已补只读诊断
- 状态：IMPLEMENTED; UNIT + E2E DIAGNOSTIC VERIFIED
- 证据：测试先运行时失败，先后证明缺少 `viewStack` 和原生 View 可见状态；补齐后测试通过。
- 位置：`src/main/page_manager.js:windowBounds()`
- 提交：`f126412`
- 新字段：`activeTab`、`viewStack[]`（role/index/tabId/bounds/visible/frameRadius）。
- 只读约束：遍历当前 contentView.children；不调用 attach/raise/invalidate，不输出网页 URL。
- 运行时验证：`e2e/compositing_ws.cjs` 在初始、导航、缩放三个状态通过 21 项诊断检查。
- 限制：真实屏幕像素录制因当前机器缺少 Quartz Python 依赖而 SKIP；不能据此宣布绘制边界正确。

## F-009：既有 layout E2E 的几何断言已过期
- 状态：TEST FIXED; RUNTIME VERIFIED
- 证据：原测试硬编码头部 74px、页面视图铺满内容区；实际产品配置为头部 86px，卡片外缝 8px。真实窗口读取到 page bounds 为 x=8、y=94、width=content-16、height=content-102。
- 位置：`e2e/layout_ws.cjs`
- 修正：测试从 `config.tabBarHeight` 和 `PANEL_GAP` 读取当前布局契约，不修改生产布局。
- 结果：窗口 800×600、1100×900、900×700 缩放及导航测试 PASS 25 / FAIL 0。
- 含义：此前 6 个 FAIL 是旧测试断言与当前设计不一致，不是页面布局回归。

## 当前禁止的未经证实结论
- “透明头部就是根因”。
- “Chrome base / Page Backdrop 的 loadURL 一定是根因”。
- “Electron compositor 一定保留了旧 surface”。
- “PANEL_RADIUS / PANEL_GAP 计算错误”。
- “删除某个 WebContentsView 就能解决”。
## F-010：原像素 E2E 的采集对象不可靠，已修正
- 状态：TEST HARNESS DEFECT; FIXED
- 证据：
  - `ui.new_tab` 在有活动页面时默认返回 `shown:false`，这是保护用户当前页面的产品契约；旧测试没有显式激活 fixture。
  - avfoundation 全屏录制再按窗口矩形裁切时，其他桌面窗口可遮挡 BFace，造成裁切内容并非目标页面。
  - 旧分析器只检查 gap 无标记，没有强制证明页面标记存在，存在“什么都没采到却 PASS”的假阳性。
- 修正：
  - 测试显式调用 `ui.set_active_tab` 和 `ui.window({visible:true, focus:true})`。
  - 使用 Quartz `CGWindowListCreateImage` 按目标进程的 Window ID 捕获窗口本身。
  - 页面标记缺失时 FAIL；只有页面标记存在且 gap 标记比例低于阈值才 PASS。
  - 按实际 Quartz 输出校准颜色容差，避免把 RGB 色彩空间转换误判成未采到标记。
- 位置：`e2e/compositing_ws.cjs`、`e2e/_compositing_pixels.py`。

## F-011：当前稳定态页面像素边界通过，原始异常仍未复现
- 状态：STABLE-STATE PIXEL CONTRACT VERIFIED; ORIGINAL REPORT OPEN
- 测试：`e2e/compositing_ws.cjs` 连续三轮，每轮 PASS 33 / FAIL 0。
- 覆盖：初始、导航后、窗口缩放后三个稳定态。
- 每个状态均检测到页面标记（pageMarkerRatio=1.0），页面上方 8px Chrome gap 标记比例为 0。
- 视图栈、活动页/背板顺序、圆角一致、诊断只读性均通过。
- 限制：没有覆盖所有异步状态转换帧；用户最初截图中的异常尚未复现。不能据此声称原问题已修复。
- 决策：进入阶段 1 前，保留 F-004 背景 data URL 导航作为待验证设计风险；不直接删除 Page Backdrop 或 Chrome base。

## F-012：Page Backdrop 主题更新曾重复导航固定文档
- 状态：DESIGN DEFECT CONFIRMED; FIX IMPLEMENTED; ORIGINAL SCREENSHOT CAUSALITY UNPROVEN
- 证据：`PageManager.setBackdropBackground()` 每次收到颜色时都会 `loadURL(data:text/html,...)`，即使颜色与当前值相同；`applyWindowBackdrop()` 在主题状态推送时会调用该方法。
- 影响：颜色状态变化被错误表达为文档导航；同色重复推送也会重置 WebContents/surface。此设计不符合背板“固定、不移动、只绘制纯色”的职责。
- 修正：相同颜色严格 no-op；颜色变化使用 `updateBackgroundDocument()` 更新同一文档的 html/body 背景 CSS，不再导航。
- 验证：PageManager 主题更新契约测试覆盖 no-op、light/dark 多次切换、WebContents 身份不变；相关单测通过。
- 限制：真实 Electron light → dark → light 像素验收尚未完成；不能宣称原始截图由此问题导致。
## F-013：Chrome base 主题更新也曾重新导航主窗口 WebContents
- 状态：DESIGN DEFECT CONFIRMED; FIX IMPLEMENTED; PIXEL TRANSITION VERIFICATION PENDING
- 证据：`syncChromeBaseColor()` 在颜色变化时调用 `mainWindow.webContents.loadURL(chromeBaseDataUrl(color))`；`ensureChromeBase()` 已负责首次固定文档加载。
- 修正：首次 `ensureChromeBase()` 仍加载一次 data URL；后续 `syncChromeBaseColor()` 使用共享 `updateBackgroundDocument()` 改写现有文档背景，不重新导航。
- 共享 helper 同时更新 documentElement/body，安全序列化颜色，并处理销毁/同步异常/异步 rejection。
- 验证：helper 单测 3 PASS；PageManager 与 imports 单测通过；稳定态布局和像素 E2E 无回归。
- 限制：真实窗口主题切换后的 Chrome base / Page Backdrop 像素变化仍待验收。

## F-014：黑色页面圆角处的灰白弧线来自 BFace 原生合成边界，不是网页 DOM
- 状态：NATIVE COMPOSITING ARTIFACT CONFIRMED; PRECISE MECHANISM NARROWED; FIX NOT YET PROVEN
- 复现对象：独立源码测试窗口 PID 82090；Doubao tab 2 与 DeepSeek tab 3。两者均可观察到页面卡片左上圆角处的灰白点状弧线。
- 决定性对照：同一 DeepSeek tab、同一时段，`ui.screenshot(source='cdp')` 的 Chromium 页面截图没有弧线；Quartz `CGWindowListCreateImage` 捕获的真实原生窗口截图有弧线。故弧线不是页面 DOM/CSS/canvas 绘制，而是在 Chromium 页面帧输出之后、Electron/AppKit 原生视图合成阶段引入。
- 视图栈证据：`ui.window_bounds` 显示 6 个页面 WebContentsView 全部 attached/visible，bounds 完全重叠为 `{x:8,y:94,width:1264,height:698}`，每个 `frameRadius=12`；Page Backdrop 也有相同 bounds 和 radius=12，位于活动页下方。活动页通过 raise 决定最上层。
- 代码证据：`PageManager._applyFrameRadius()` 将同一圆角分别设置到每一个页面 WebContentsView 和 Page Backdrop；`_layoutAllViews()` 让每层使用相同页面矩形；`newTab()` 无条件将每个页面 WebContentsView 的背景设为 `#FFFFFF`（`src/main/page_manager.js:5345`）。但暗色主题的 Page Backdrop 使用 `pageSurfaceColor() = #0F0F13`（`src/main/index.js:1094`）。
- 根因判断：架构把页面卡片的圆角裁剪分散到多个重叠的原生 WebContentsView，而不是由一个共同的父级表面负责；每个 surface 自己做圆角边缘抗锯齿/透明合成。再叠加页面 view 固定白色 backing 与暗色 page backdrop 不一致，边缘像素可能混入错误的 matte，黑色页面上形成高对比灰白弧线。前半（原生合成层引入）已被 CDP/Quartz 对照证明；白色 matte 是强嫌疑因素，尚需 A/B 验证其像素因果。
- 这也解释了为何黑色页面更显眼、不同网站都可能出现、CDP 页面截图看不到、出现概率可能受表面创建/首帧/合成时序影响。
- 不应把问题归咎于站点 CSS，也不应继续只调整 Chrome base/Page Backdrop 颜色。F-012/F-013 的主题文档更新缺陷与本问题是不同故障层。
- 下一步测试先行：① 用纯黑/纯白/透明根页面固定夹具，逐像素比较 CDP 页面帧与 Quartz 原生窗口帧；② A/B 将页面 WebContentsView 的 backing 从硬编码白色改为与 Page Backdrop 一致的主题 pageSurfaceColor，观察圆弧颜色/覆盖率；③ A/B 将圆角从每个 WebContentsView 移到单一父级页面容器，页面与背板子视图不再分别裁圆角；④ 覆盖导航、切 tab、主题切换、resize、全屏和透明页面，防止修复旧的透明页串画问题。
- 架构方向（待测试验证，不是已实施决定）：一个 page-surface host 负责 bounds、背景和唯一圆角裁剪；活动页/背板在 host 内按矩形表面绘制，z-order 仅决定内容层，不再让每个 tab 自己拥有一份相同圆角 clip。不得在 A/B 前直接删除 Page Backdrop 或白色 fallback。
- 证据文件：`/tmp/deepseek-native.png` 与 `/tmp/deepseek-cdp.png`（测试机器临时文件）；真实窗口仍保持打开。

## F-015：圆角外沿白色 matte 泄漏已由固定 fixture 像素复现
- 状态：REPRODUCED; BACKING MATTE IS A STRONG CAUSAL CANDIDATE; CLIP-OWNER FIX NOT YET TESTED
- 新增诊断：`e2e/corner_compositing_probe.cjs` + `e2e/_corner_compositing_pixels.py`。连接既有独立测试窗口，不关闭/重启窗口；临时创建黑/白/透明 fixture 标签，采集 Quartz 原生窗口像素，最后恢复原活动标签并关闭临时标签。
- fixture 内容确认：黑页 computed background 为 rgb(0,0,0)，白页为 rgb(255,255,255)，透明页为 rgba(0,0,0,0)。三者中心原生像素分别为 [0,0,0]、[255,255,255]、[255,255,255]，证明透明页面依赖白色 backing 且不能简单取消。
- 页面原生几何：x=8,y=94，frameRadius=12，backing scale=2。以理想圆角外沿外侧 0–2 physical px 为采样环，局部周围表面基准 RGB=[28,24,26]，偏差阈值 12。
- 黑页：53 个外沿采样点中 10 个偏离周围背景，最大通道偏差 52；黑色页面中心像素仍为纯黑。白页/透明页外沿也存在像素差异，但视觉上与白色内容连续，因此黑页对比最明显。
- 该测试按预期 FAIL（检测到黑页 halo）；不是生产回归测试通过。它证明当前实现可被稳定量化，并为 backing-color A/B 和 clip-owner A/B 提供基线。
- 限制：目前只完成单轮完整 fixture 采样；需要重复采样确认稳定性，并分别隔离 backing 色与裁剪 owner。
## F-016：白色 backing matte 是圆角白线的直接贡献因素，但不能单独改深色
- 状态：A/B CAUSAL CONTRIBUTION CONFIRMED; SIMPLE COLOR CHANGE REJECTED AS FINAL FIX
- 实验隔离：在独立 detached worktree `/tmp/bface-corner-ab`、独立用户数据和端口 19224 中，只把新建 WebContentsView 的 backing 从 `#FFFFFF` 改为 PageManager 当前 `_backdropColor`（暗色主题 `#0F0F13`）；原测试窗口 PID 82090 未关闭/重启，原 main 工作树未改生产代码。
- 同一角落像素测试结果：黑页 halo 从基线 10/53 降到 0/53；最大 ring delta 从 52 降到 10。黑页中心仍为 [0,0,0]。这确认白色 backing matte 参与了黑页圆角外沿的亮像素合成。
- 白页中心仍为 [255,255,255]；透明页中心由原来的 [255,255,255] 变为 [15,15,19]。因此将所有页面 backing 直接改为 pageSurfaceColor 虽消除了黑页白线，却破坏了透明页面当前不透明白色 fallback 语义。
- 决策：不接受“所有 WebContentsView backing 改成暗色”作为最终修复。下一步只测试 clip owner：让单一 parent page-surface host 负责 radius，页面和背板子视图保持矩形，同时 backing 继续白色；只有它能消除外沿 halo 且透明页仍为白色，才接受此架构。
- 证据：`/tmp/bface-corner-e2e/`（基线）和 `/tmp/bface-corner-ab-results/`（A/B）。
## F-017：Electron View 父级圆角不会裁剪子 WebContentsView
- 状态：PARENT-CLIP APPROACH REJECTED BY LIVE PIXEL TEST
- 实验在独立 worktree `/tmp/bface-corner-ab` 中完成：新增 `pageSurfaceHost: View`，将 Page Backdrop 和页面 WebContentsView 作为子视图挂入 host；host bounds 为页面卡片 `{x:8,y:94,w:1264,h:698}`、radius=12；子视图均为矩形、radius=0；原始白色 backing 保持不变。
- `ui.window_bounds` 运行时证实 host attached=true、radius=12；backdrop/page parentRole 均为 page-surface-host，子视图 radius=0。
- 真实 Quartz 像素：黑/白/透明 fixture 的 53 个圆角采样点全部偏离周围表面；黑页角落直接以矩形黑色覆盖圆角外区域（ring delta=28），白/透明页同样矩形覆盖（delta=231）。因此 Electron `View.setBorderRadius(12)` 只裁剪父 View 自身绘制，不裁剪子 WebContentsView 原生表面。
- 结论：单纯增加通用 View 父容器不是可行的 clipping host。实验仅在 detached worktree，未进入主分支；已停止实验实例，原用户测试窗口 PID 82090 / port 19223 继续运行。
- 架构调整：保留 WebContentsView 自身圆角能力；减少无效的重复裁剪（只让活动页拥有页面 radius，后台页为 0），并确保活动页 backing matte 与 Page Backdrop 一致。对透明页面仍保留白色 backing。
## F-018：页面 native backing 是圆角 fallback 的实际 owner；动态更换 backing 会破坏透明页圆角
- 状态：PRIMARY WHITE-FRINGE SOURCE CONFIRMED; SAFE REPLACEMENT LIFECYCLE NOT YET PROVEN
- B3/B13 实验：把不透明页面 WebContentsView 的 backing 从 `#FFFFFF` 改为主题 page surface 后，黑色 fixture 的亮边检测从基线 10/53 降为 0/53；透明 fixture 中心仍为白色。但透明 fixture 的圆角外采样 53/53 变成白色，出现方形白色 backing。说明单纯动态换色并不能保留圆角表面。
- B14：在 backing 更新后立即及 50ms 后重新调用 `setBorderRadius`，方角仍存在。B16：先 detach、再 setBackgroundColor、重新 attach、再设置 radius，方角仍存在。B18：把分类/换色提前到 `dom-ready`，结果仍相同。故问题不是简单的事件时序或少调用一次 `setBorderRadius`。
- B17：固定创建 dark/light/white 三张 backing WebContentsView，页面视图 native/webContents backing 透明，通过 z-order 选择；463/463 单元测试通过，黑色 fixture 亮边为 0/53。但透明页白色 fallback 仍是方形（53/53），证明单独把 fallback 放到另一张 WebContentsView 不能复现原来页面视图自身白底的圆角行为。
- B2 已证明通用父 View 的 `setBorderRadius` 不会裁剪子 WebContentsView；B9 的 DOM surface/clip-path 方案也未能改变原生截图的方形 fallback。不能继续沿父容器或简单 CSS 圆角方向堆补丁。
- 根因边界：黑页白线的直接来源是页面 WebContentsView 固定白色 native backing 与页面自身深色像素在边界处不一致；透明页白色 fallback 的圆角又依赖页面 WebContentsView 自身的 backing/合成路径。当前 Page Backdrop 不能简单替代该 backing。
- 方向调整（仍需独立实验，不是已批准生产实现）：保持 WebContents/网络/CDP 身份不变，在首份文档可判定背景后，用 `new WebContentsView({ webContents: existingWebContents })` 创建新的 native view wrapper；先设置正确 backing，再首次 attach 并设置 radius。Electron 45 类型定义明确支持 adopt 已有 WebContents，且一个 WebContents 同时只能由一个 WebContentsView 呈现。必须先用最小实验验证 wrapper replacement 不丢 preload、CDP Network/Runtime 订阅、输入焦点、下载/弹窗事件和页面状态。
- 任何实现都不得在现有已挂载 WebContentsView 上反复 `setBackgroundColor`；也不得用父 View 圆角假装能裁剪子 WebContentsView。

## F-019：原生圆角可在首次挂载时稳定建立；此前把“backing 改色必然破坏圆角”归因过度
- 状态：INITIAL-MOUNT LIFECYCLE CONFIRMED; DYNAMIC-DETACHED COLOR CHANGE NOT YET TESTED
- 用户批准继续后，重跑现有独立 fixture `wrapper-probe/pre-attach-probe.cjs`。五种组合全部通过 Quartz 截图像素检查：黑页+白 backing（先挂载后加载）、黑页+白 backing（挂载前设 radius）、黑页+白 backing（先加载后挂载）、黑页+暗 backing、透明页+白 backing。每种均 `contaminated_pixels=0/61`，`max_ring_delta=0`；透明页中心 RGB=(255,255,255)，窗口周边 RGB=(27,24,26)，圆角外没有白色方角。
- 这纠正了 F-018 的过度表述：不能说“backing 一旦不是初始白色就破坏圆角”，也不能说“页面加载后才首次挂载必然失败”。现有证据反而说明，WebContentsView 在首次挂载时可正确建立圆角；黑页使用白 backing 也没有在这个独立 fixture 中复现白边。
- 该 fixture 的 backing 在加载前设置，未覆盖“加载完成后、仍未挂载时改变 backing”的具体路径；因此下一项应单独验证 detached view 在页面加载后改变 backing，再首次挂载的像素结果。
- 更重要：独立 fixture 仍不能解释用户真实 BFace 页面上偶发白线。应暂停继续扩展 wrapper replacement，回到真实 PageManager 生命周期，对同一个 view 的 setBackgroundColor、setBorderRadius、setBounds、add/removeChildView、raise/z-order 与导航事件做有时间序列的追踪，并在相同页面 URL/主题下复现。不要把 fixture 的通过误报为产品 bug 已解决。


## F-020：正式 PageManager 与隔离 fixture 的差异，下一步要追真实生命周期而不是再猜 backing
- 当前正式源码确认：`newTab()` 在创建页面 WebContentsView 时固定 `setBackgroundColor('#FFFFFF')`；所有标签页长期同时 attach，活动页仅靠 `_raiseView()` 调整 z-order；`_raiseView()` 先 raise 页面 backdrop 再 raise 活动页；`setFrameRadius()` 对所有 tab view 和 backdrop 同步设置相同 radius。
- 主题切换 `applyWindowBackdrop()` 只更新 BrowserWindow chrome 背景与 PageManager backdrop；`setBackdropBackground()` 同时修改 backdrop native background 与其 data-document 背景。页面 tab view 的白色 backing 不随主题改变。
- `applyPageBox()` 每次布局会先 `setFrameRadius()` 再 `_layoutAllViews()`；后者再对 backdrop、所有 tab 设置 bounds 并再次应用 radius。`_attachView()` attach 后也会应用 radius。上述调用本身有多条重复入口，但 `_applyFrameRadius` 有缓存，正常应跳过相同半径的重复 native 调用。
- 与独立 fixture 的关键差异：fixture 每次只挂载一个页面 view；正式产品是多个 WebContentsView 长期重叠在同一内容区域，靠 child ordering 切换，且另有一张 WebContentsView backdrop。现有 5/5 像素测试只证明单页面圆角/背景组合成立，不能证明多层长期叠放、主题切换、导航与布局竞争时成立。
- 当前最值得怀疑的不是单独的圆角 API，而是多层 view 的 z-order / bounds / radius 状态在异步布局、主题变化、导航、窗口尺寸变化之间是否短暂不一致，以及底层 view 是否从卡片角落露出。必须通过真实 PageManager 的按 view 身份记录与像素时间序列证明，不能凭静态代码断言。
- 下一轮先为 detached fixture 补“页面加载后、仍未 attach 时修改 backing，再首次 attach”的单变量测试；然后对真实 BFace 增加临时只读 trace（不改变绘制行为），记录 tabId、view identity、children 顺序、bounds、radius、native backing color，以及每次 setBounds/setBorderRadius/add/remove/raise 和主题/导航事件的单调时钟时间。出现白线时同步截图并对齐 trace。

## F-021：WebContentsView wrapper replacement 不可作为生产修复路径；F-019 的独立像素结果无效
- 状态：WRAPPER REPLACEMENT REJECTED; EARLIER PRE-ATTACH PIXEL CLAIM INVALIDATED
- 最小 Electron 45 fixture：旧 WebContentsView 从 window.contentView 移除后，立即创建 new WebContentsView({ webContents: sameWebContents }) 仍报 options.webContents is already attached to a window。将旧 wrapper 引用置空并触发两次 global.gc()、等待后重试，错误仍在。
- WebContentsView 没有可用的独立 destroy() API 来释放 wrapper 对 WebContents 的 window ownership。不得继续把 wrapper replacement 当作安全迁移方案；不进入 PageManager。
- 重要校正：F-019 的 5/5、0/61 结果来自独立窗口 fixture 的错误采样坐标。该 fixture 的 BrowserWindow 标题栏使页面真实原生起点比传入的 y 多 22 logical px；当时 analyzer 仍使用 y=50，采样落在页面卡片之外，故 0/61 不能证明圆角正确。F-019 中关于这些像素结果的结论作废。
- 之后所有产品结论以正式 PageManager 几何 {x:8,y:94,w:1264,h:698} 和 Quartz 实际窗口截图为准；不能再引用该错误 fixture 证明 backing 生命周期。

## F-022：只让活动页拥有圆角、但让后台页面继续可见，会把后台矩形内容漏到角落
- 状态：ACTIVE-ONLY-RADIUS WITHOUT VISIBILITY IS REJECTED BY PIXEL TEST
- 在 detached worktree /tmp/bface-corner-p2 中按测试先行改变 radius：活动页 radius=12，后台页 radius=0；但所有 WebContentsView 仍保持 visible=true。
- 正式 PageManager 尺寸与 6 个重叠页面视图结构下，黑页外沿采样变为 53/53 污染；后台矩形页面从活动页圆角缺口中露出。说明仅减少圆角数量不成立，必须同时限制哪些 native page surface 参与合成。
- 该中间方案未进入主分支。

## F-023：活动页是唯一可见的原生页面表面；后台 WebContents 保持 attached 但 native View 隐藏
- 状态：IMPLEMENTED; UNIT + QUARTZ PIXEL + SCREENSHOT + COMPOSITING E2E PASSED; REAL-WEBSITE SOAK PENDING
- 最小正确不变量：
  1. 活动页面 WebContentsView：visible=true，radius=_frameRadius。
  2. 后台页面 WebContentsView：仍 attached，但 visible=false，radius=0。
  3. Page Backdrop：保持 visible，bounds/radius 与页面卡片一致；白色透明页 fallback 不变。
  4. _raiseView() 是活动页可见性与 z-order 的统一出口；通过 getVisible() 避免对状态未变化的 View 重复调用 setVisible()。
- 根因解释：此前多个页面 WebContentsView 长期重叠且全部 visible。它们不仅在 z-order 上存在，还都参与原生窗口合成；每个 view 各自拥有同一圆角边界，底层页面可在抗锯齿边缘参与像素混合。只把后台 radius 设为 0 会让后台矩形页面直接漏出；把后台 native View 隐藏后，活动页边缘只与 Page Backdrop/Chrome 背景合成。
- backing 未改色：所有页面仍保留原有 #FFFFFF backing；透明页面中心仍为 [255,255,255]，没有丢失原有白色 fallback 语义。
- Quartz 像素：正式 PageManager 几何、2x backing scale、黑页圆角外沿 53 个采样点，修复前基线 10/53 污染；修复后 0/53。黑页中心 [0,0,0]。白页/透明页中心均 [255,255,255]；它们的 10/53 高对比边缘采样属于白色页面与深色外部表面的正常抗锯齿，不是黑页灰白 halo。
- 隐藏页能力：后台 WebContents 仍可执行 JS；测试注入 50ms timer 后 350ms 内 tick 增长，document.visibilityState 仍为 visible。后台 tab 的 ui.screenshot 自动档选择 surface，显式 source=surface 也成功；黑/白页中心像素分别仍是 [0,0,0] / [255,255,255]。显式强制 hidden tab 使用 CDP 可能超时，这是既有取帧契约，自动档必须走 surface。
- 测试结果（当前 main 代码）：
  - tests/test_page_manager.js + tests/test_page_manager_contract.js + tests/test_imports.js：462/462 PASS。
  - e2e/corner_compositing_probe.cjs：PASS；黑页 halo 0/53；白/透明语义中心正确；后台 auto/surface 截图和 JS 执行通过。
  - e2e/shot_ws.cjs：31/31 PASS；包含被遮挡后台 tab 的 surface 截图与主线程阻塞契约。
  - e2e/compositing_ws.cjs：33/33 PASS；初始、导航后、resize 三态 Quartz 检查，页面标记未泄漏到 Chrome gap。
- 提交：
  - 4a5fb44 test(rendering): enforce single visible page surface
  - f4b1621 test(rendering): assert hidden tab surface capture
  - d20b28e fix(rendering): isolate the active native page surface
- 限制：当前是隔离源码实例的固定 fixture 验收，尚未完成 Doubao/DeepSeek 等真实页面的长时间、多次切 tab/主题切换观察；不能宣称所有偶发显示问题都已彻底消失。


## F-024：真实 Doubao / DeepSeek 页面十轮切换未复现角落白线
- 状态：REAL-WEBSITE SWITCH SOAK PASS; AUTHENTICATED CONTENT + THEME TOGGLE STILL PENDING
- 在新源码实例 PID 61637 / port 19228、独立临时用户目录中打开 https://www.doubao.com/chat/ 与 https://chat.deepseek.com/sign_in。未复用原测试窗口的登录资料；Doubao 为可访问 chat 页面，DeepSeek 为 sign-in 页面。
- 两站均为真实网站页面，不是 fixture：Doubao html/body 透明，中心实际像素来自深色 page surface；DeepSeek body computed background 为 rgb(21,21,23)。
- 先后切换两站共 10 轮，每轮等待后采集 Quartz 原生窗口图像并按正式 page bounds/radius 计算 53 个角落采样点。10/10 轮均 contaminated_pixels=0、max_ring_delta=0；活动页始终 visible=true/radius=12，所有非活动页 visible=false/radius=0。
- 切换到 DeepSeek 后，对后台 Doubao 执行 ui.screenshot 自动档，成功返回 source=surface、132308 bytes；证明真实网站后台页仍可取帧。
- 测试临时 tabs 已清理并恢复原活动 tab。原用户测试窗口 PID 82090 / port 19223 未关闭、未重启；新源码实例 PID 61637 / port 19228 保持运行。
- 限制：这是未登录状态的真实站点页面观察，不能替代用户已登录的对话页面；本轮也未做用户手动主题双向切换。下一步让用户在新源码实例中复测已登录页面/切换主题，观察长时间行为。
