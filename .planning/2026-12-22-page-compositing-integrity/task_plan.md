# BFace 页面合成与绘制边界治理

创建日期：2026-12-22
项目：BFace（双面）
状态：阶段 0 已完成；阶段 1 进行中（P1-E1 待验收）
唯一目标：消除页面主体、头部、背景之间的错误绘制、残帧和内容泄漏，并建立可重复的回归验证。

## 1. 问题定义

用户提供的实机截图显示：地址栏与页面主体之间的区域出现疑似网页内容的残留绘制。该区域按产品设计应属于 Chrome 背景，不应受网页内容影响。

当前尚未获得该截图对应时刻的视图树、bounds、z-order、窗口像素采样和渲染生命周期证据。因此，**最终根因尚未确认**。本计划禁止将“透明视图穿透”“异步合成残帧”“背景导航竞争”等推测提前写成已证实根因。

## 2. 不可破坏的架构原则

1. **绘制所有权明确**：窗口每个像素的最终显示责任方确定。页面内容只允许出现在页面视图的有效矩形及其圆角裁切范围内。
2. **几何单一事实来源**：继续使用 `src/shared/panel_layout.cjs` 的纯函数布局模型；禁止在调用方复制布局公式。
3. **主进程拥有原生边界**：原生视图 bounds、挂载关系、可见性和 z-order 由主进程统一管理。Renderer 动画不得突破分配给它的原生绘制区域。
4. **表面生命周期明确**：区分“对象存在”“已挂载”“有合成表面”“当前可见”“当前在 z-order 中占优”，不得把它们当成同一状态。
5. **背景不等于普通网页**：纯色背景是状态，不应无必要地通过文档导航表达；但必须保留经过实测证明能产生有效合成帧的表面。
6. **不以猜测重构**：现有代码注释记录了 Electron 45 上裸 View 的 `setBackgroundColor` 不产生可靠合成帧，且页面背板曾通过一次性 data URL 文档解决加载期露出旧页面的问题。此既有证据必须纳入方案，不能仅凭 API 名称推翻。
7. **像素证据优先**：DOM、CDP 截图和 bounds 正常，不代表屏幕最终合成正确。最终验收必须覆盖真实窗口像素。
8. **最小改动**：只修复被测试和证据指向的根因，不新增定时器、遮罩、无条件 reload、网站特例或重复状态。

## 3. 现状基线与重要证据

- `src/shared/panel_layout.cjs`：集中计算页面/侧栏布局、间距和圆角；应保留为几何唯一来源。
- `src/main/index.js`：负责创建原生视图、窗口背景、Chrome base、页面背板、布局应用和主题同步。
- `src/main/page_manager.js`：负责页面视图 bounds、圆角、背板注入、页面视图置顶和生命周期。
- `src/renderer/tab_bar.html`：头部 DOM/CSS 绘制，body 当前透明，`#canopy` 提供 Chrome 背景；全屏通过 CSS transform 隐藏 canopy。
- `e2e/flicker_ws.cjs`：已有真实屏幕帧级采集测试，已记录固定 60fps、动态裁切坐标和采集有效性要求。
- `e2e/layout_ws.cjs`：已有布局/窗口几何端到端测试。
- `e2e/background_ws.cjs`：覆盖隐藏窗口能力，不等同于背景像素边界测试。
- `page_manager.js:setBackdropBackground()` 原先每次颜色推送都会 `loadURL(data:...)`，现已改为相同颜色 no-op、不同颜色更新固定文档 CSS；真实主题切换像素仍待验收。
- `index.js:ensureChromeBase()` 保留首次 data URL 文档加载；`syncChromeBaseColor()` 已改为通过同一固定文档的 CSS 更新颜色，不再重新导航。
- `page_manager.js:setBackdropView()` 将页面背板挂入窗口，并通过 `_raiseView()` 使活动页面位于背板之上。背板只覆盖页面内容区，不应负责 Chrome 缝隙。

## 4. 范围

### 包含
- 窗口背景、Chrome base、头部、页面背板、活动/后台页面的绘制边界。
- 原生视图树、bounds、z-order、可见性和 surface 生命周期。
- 主题切换、导航、刷新、标签切换、窗口缩放、全屏切换、页面关闭/崩溃恢复。
- 自动化契约测试、真实屏幕像素测试、执行记录和 Git 提交。

### 不包含
- 页面布局视觉重新设计、圆角/间距产品改版。
- Agent 操作能力、DOM/AX、网页内容本身的适配。
- Docker、部署、跨平台大规模重构。
- 与本问题无关的标签栏、侧栏或网站特例。
- 未经证据支持的硬件加速策略调整。

## 5. 分阶段执行计划

### 阶段 0：运行时取证与测试基线（先测试，后诊断）

**测试先行**
- 新增/扩展一个 compositing contract 测试，先固定可观测契约：窗口视图列表、父子挂载、bounds、圆角、活动页/背板/头部 z-order、可见性。
- 建立页面 fixture：页面主体使用高对比度背景、边缘标记和可识别图案；Chrome 背景使用独立颜色；页面外区域不得出现 fixture 特征。
- 使用 Quartz `CGWindowListCreateImage` 按目标 BFace PID 对应的 Window ID 捕获窗口本身，避免全屏录制被其他应用遮挡后产生假阴性。
- 测试必须显式激活 fixture 标签并将 E2E 窗口置前；不能假设 `ui.new_tab` 默认显示新标签（其默认行为是保护用户当前页面）。
- 按当前页面 view bounds 与 backing scale 采样页面标记及顶部 8px Chrome gap；必须同时确认页面标记存在，避免“什么都没采到却 PASS”。
- 对用户截图对应的地址栏下方缝隙、页面卡片上边界、圆角、头部底边分别定义采样区域。

**验收标准**
- 测试能稳定区分窗口背景、Chrome 头部、页面 fixture。
- 能捕获目标 BFace 窗口并记录 view bounds、窗口 backing scale、页面标记比例和 Chrome gap 标记比例；异常时保留 PNG 证据。
- 在至少 3 轮重复运行中页面标记均存在、Chrome gap 标记均为 0；环境缺少采集依赖时标记 SKIP，不算 PASS。
- 给出异常像素的归属证据，或明确记录“尚未复现/当前证据不足”，不得猜测根因。

**实现限制**
- 本阶段只允许新增诊断和测试基础设施；不改生产渲染行为，除非修复测试自身的测量错误。

### 阶段 1：背景表面职责与主题更新

**测试先行**
- 先为 Chrome base 和 Page Backdrop 建立单元/集成契约：初始化、重复设置同色、主题色切换、视图未创建、视图销毁、Renderer 尚未 ready/正在导航。
- 验证背景更新过程中不会导航错误的主窗口或页面文档。
- 验证背景更新后真实屏幕像素最终达到目标颜色，且转换过程中无旧页面内容泄漏。
- 增加调用次数/导航次数断言，区分“只更新样式”和“重新加载文档”。

**验收标准**
- 背景表面在其负责区域始终可绘制、稳定、不透明。
- 纯色更新不触发不必要的文档导航；如果测试证明需要重新创建/重绘表面，必须记录具体 Electron 45 证据和最小必要机制。
- 主题切换不闪白、不显示旧色、不破坏窗口主 webContents 的职责。
- Page Backdrop 仍然能遮住加载期的旧标签页像素。

**实现约束**
- 不得仅因“背景是纯色”就删除 WebContentsView。
- 优先比较原生背景属性、固定文档内样式更新、其他已验证机制的真实合成效果。
- 不引入无边界重试、定时 reload 或额外背景视图。

### 阶段 2：头部与页面原生边界契约

**测试先行**
- 对头部、页面、背板和浮层建立几何/挂载/z-order/可见性状态矩阵。
- 覆盖普通、全屏、全屏动画中、窗口缩放、页面切换、侧栏显示等状态。
- 明确 Renderer transform 只能在原生头部 bounds 内改变视觉，不得让其他表面露出到 Chrome 区域。
- 验证页面卡片的四角裁切和 8px 缝隙在页面尺寸变化时仍正确。

**验收标准**
- 所有状态的原生 bounds 与布局模型一致。
- 页面 fixture 像素不会出现在页面矩形及圆角裁切区域之外。
- 头部动画和主进程几何变化不会产生页面/旧头部残帧。
- 不引入第二套布局公式或分散的 z-order 操作。

### 阶段 3：状态转换与真实像素回归

**测试先行**
- 设计固定状态序列：初始加载、连续导航、刷新、标签切换、关闭活动标签、后台标签恢复、主题切换、窗口缩放、全屏进出、Renderer 崩溃恢复。
- 每个动作前后及动作期间采集帧。
- 对背景区域做 fixture 特征泄漏检测，对页面区域做页面内容存在性检测。
- 重复多轮，验证偶发合成异常。

**验收标准**
- 页面内容在所有采样帧中均不泄漏到 Chrome 背景区域。
- 背景区域始终符合当前主题色/容差。
- 活动页面显示正确，加载期间不露出旧页面。
- 采集有效性检查通过；SKIP/未运行项单独报告。
- 相关单测、集成测试和 E2E 全部通过。

### 阶段 4：清理、文档和收尾

**测试先行**
- 对拟删除的重复状态、旧代码路径、注释和兼容分支先增加覆盖测试。
- 检查是否仍有其他调用方依赖旧行为。

**验收标准**
- 没有未使用的背景导航/重复更新路径。
- 架构说明与实际代码一致。
- 所有阶段验收记录、测试命令、结果、提交 SHA 完整。
- 最终 Git 工作区干净（用户原有未跟踪文件除外），不擅自推送远程。

## 6. 变更治理

只有同时满足以下条件才允许调整阶段计划：
1. 现有测试或实机证据明确证明计划假设不成立；
2. 能说明影响范围和根因，而非仅凭单次偶发现象；
3. 新方案更简单或更可靠，且不会扩大无关范围；
4. 先更新本目录的 findings/task_plan/acceptance 文档，再开始实现；
5. 单独提交计划调整，保留原计划和调整理由。

任何阶段都必须按顺序：
1. 写测试用例；
2. 写验收标准；
3. 运行测试并确认新测试按预期失败（或明确记录无法先失败的原因）；
4. 实现最小修复；
5. 运行新增测试和相关回归；
6. 检查 diff；
7. 更新 progress/findings；
8. 独立 Git commit。

禁止把“测试文件写出来”当作测试先行完成；必须实际运行并证明测试能检测目标缺陷。

## 7. Git 纪律

- 每阶段一个或多个逻辑清晰的独立提交；测试、实现、文档不得混成无法审查的大提交。
- 提交说明使用 `test(rendering): ...`、`fix(rendering): ...`、`docs(rendering): ...` 等清晰前缀。
- 每次提交前记录：改了什么、为什么改、解决什么、测试命令及真实结果、未解决事项。
- 不提交工作区已有的 `AGENTS.md` 未跟踪文件，不修改它。
- 当前分支为 `main`；本任务只在当前分支产生本地提交，不执行 push。

## 8. 当前阶段状态

- [x] 静态代码和现有测试资产盘点。
- [x] 项目计划和治理规则建立。
- [x] 阶段 0：绘制边界测试与运行时取证。
- [ ] 阶段 1：背景表面职责与主题更新（P1-U1/P1-U2 已实现；P1-E1 真实主题像素验收待完成）。
- [ ] 阶段 2：头部与页面原生边界契约。
- [ ] 阶段 3：状态转换和真实像素回归。
- [ ] 阶段 4：清理与最终验收。

## 阶段 2 范围补充：圆角原生合成伪影（基于 F-014 的证据调整）

调整理由：F-014 已用同一页面的 CDP 截图与 Quartz 原生窗口截图对照，证明弧线由 Chromium 之后的原生视图合成阶段引入；运行时又证实多个重叠 WebContentsView 各自带有相同圆角。因此阶段 2 不能只检查 bounds/z-order，还必须验证“圆角由谁拥有”和 backing matte 一致性。

**测试先行，生产代码暂不改：**
- 建立纯黑、纯白、透明根页面 fixture，捕获 CDP 帧与 Quartz 原生帧，标注页面矩形四角及边界像素。
- 基线测试必须能够稳定检出当前的 native-only corner fringe；若测试不能稳定检出，先修测试采集，不实现修复。
- A/B-1：仅将页面 WebContentsView 的白色 backing 改为与 Page Backdrop 相同的主题 pageSurfaceColor；比较弧线像素强度/数量，验证 matte 是否为因果因素。
- A/B-2：仅将页面卡片圆角裁剪从每个页面/背板子视图迁移到单一父级 page-surface host；子视图改为矩形。验证是否消除重复 clip 边缘。
- 对照透明根页面：必须仍然只显示 Page Backdrop，绝不透出其他标签页；这是历史白色 backing 逻辑所保护的行为，不可回归。
- 状态矩阵：导航首帧/稳定帧、切换 tab、主题双向切换、窗口 resize、全屏进出、透明页/不透明黑页。

**阶段 2 新增验收：**
- CDP 页面帧与原生窗口帧的差异只允许出现在明确的浏览器原生装饰/裁剪边界；页面卡片四角不得出现非设计色的灰白弧线。
- 页面 surface、backdrop、chrome 的 backing 色与当前主题一致；透明页面仍不暴露后台 tab。
- 页面圆角裁剪只有一个明确 owner；不得在所有重叠 WebContentsView 上重复施加同一圆角。
- A/B 实验分别隔离 backing 色和 clip owner 两个变量，不能一次同时改两者后宣称根因已证实。

该补充只扩大阶段 2 的验证覆盖，不改变阶段 1 已完成的背景文档更新实现，也不授权跳过测试先行。

### 阶段 2 执行状态更新（2026-12-22）
- P1-E1 已完成 light/dark 双向主题像素切换；阶段 1 的背景更新不再是待验收项。
- P2-T1 已完成：黑/白/透明页面圆角像素基线测试已建立，并在黑页上按预期检出 native-only halo（10/53 外沿采样点）。
- 当前进入 P2-A/B：先隔离 backing matte 变量，再隔离 clip owner。不得把 backing 改深色作为最终方案，除非透明页面仍保持既定不透明白色 fallback。
- 测试先行要求：每个 A/B 只改变一个变量；先记录原始 10/53 基线，再比较 halo 数量/最大偏差和透明页中心像素。若 A/B 改变了透明页白底，记录为副作用而不是修复通过。
### P2-A/B1 结果与架构决策
- 已完成白色 backing matte 单变量 A/B：黑页 halo 从 10/53 降为 0/53；透明页 fallback 同时从白色变为暗色。
- 决策：不把 backing 改深色合入生产。透明页面的不透明 fallback 是必须保持的兼容行为。
- 继续验证更小、更正交的变量：圆角裁剪 owner。目标是保留每个 WebContentsView 的白色 backing，只把圆角裁剪集中到父级 page-surface host。
### P2-A/B2 结果：修正裁剪架构假设
- Electron 45 macOS 的父 `View.setBorderRadius` 不会裁剪子 `WebContentsView`，因此不再采用通用 View 作为 page-surface clipping host。
- 阶段 2 的可行方向改为：保持 WebContentsView 自身圆角，但仅活动页面使用页面 radius，后台页面 radius=0；活动页 backing matte 与 Page Backdrop 同色以消除白色边缘泄漏；透明页面继续使用白色 fallback。
- 下一项测试先行：验证页面背景透明性分类（html/body 背景色、背景图、默认空白页）和 active/inactive radius 切换。先用黑/白/透明 fixture 证明算法，再接入 PageManager。
### P2 计划修订：backing 颜色不可在已挂载 native surface 上直接改写
- 已有实验否定：普通父 View 圆角裁剪子 WebContentsView；只换 backing 颜色；只在颜色变更后立即/延迟重设 radius；简单透明 backdrop / DOM surface 作为替代。
- 新增独立实验阶段（生产代码冻结）：用最小 Electron fixture 验证同一个 WebContents 的 WebContentsView wrapper replacement。顺序：首个 view 正常导航/采集 → 读取页面角落透明性 → detach old view → construct `new WebContentsView({webContents: sameWebContents})` → 设置 backing color → attach new view → 设置 radius → Quartz/CDP 双路像素对照。
- 必须验证：WebContents 对象身份不变；document/JS state 不丢；preload bridge 仍工作；CDP Runtime/Network 域仍启用且请求事件连续；页面焦点、输入、下载、window.open/opener、截图、后台 tab 层级均不回归。
- 如果 wrapper replacement 不满足任一关键不变量，停止该方案，回到 native surface ownership 的设计评估；不得直接把实验代码合入 PageManager。
- 只有最小 fixture 同时通过黑/白/透明页面圆角像素验收和 WebContents 连续性验收后，才制定生产集成的测试用例与验收标准。

### P2 计划修订：单一活动原生页面参与合成（2026-12-22，取代 wrapper replacement 与 active-radius-only 方案）
- 证据依据：F-021 wrapper replacement 被 Electron ownership 限制否定；F-022 证明仅后台 radius=0 会让后台矩形页面从圆角缺口漏出；F-023 证明后台 native View 隐藏、但 WebContents 继续 attached，可以同时消除黑页 halo 并保留后台截图/JS 能力。
- 生产不变量：
  - active tab 的 WebContentsView：visible=true，radius=_frameRadius。
  - inactive tab 的 WebContentsView：attached=true、visible=false、radius=0。
  - Page Backdrop：visible=true，bounds/radius 与 page card 同步。
  - 不改变每个页面 WebContents 的 session、preload、CDP、导航和 backing color；不销毁后台 WebContents。
  - _raiseView() 统一维护 visibility 与 z-order；仅在 getVisible() 状态变化时调用 setVisible()。
- 已完成的测试先行与实现：
  - 先提交活动/后台可见性和圆角契约测试，再实现。
  - Quartz 黑页角落采样由 10/53 降至 0/53；白/透明页中心白色 fallback 保持。
  - 后台页 JS timer 与 document.visibilityState 不变；auto screenshot 对隐藏 tab 选 surface，显式 surface 也返回该 tab 自身像素。
  - PageManager/contract/imports 462 PASS；corner compositing PASS；shot_ws 31 PASS；compositing_ws 33 PASS。
- 明确拒绝：
  - 不再尝试把同一个已 attached WebContents 迁移到新 WebContentsView wrapper。
  - 不接受“后台页面只改 radius=0、仍 visible=true”。
  - 不把所有页面 backing 改成深色；透明页面白色 fallback 必须保留。
- 下一阶段不是扩大架构，而是进行真实网站 soak：黑色页面、白色页面、透明登录/空白页，在反复切换 tab、导航、主题双向切换、resize/全屏时观察 native Quartz 像素和视图栈；若复发，先记录 view identity/visibility/bounds/radius/z-order 时间线，不先加 CSS 或站点特例。
- 验收通过前，不删除 Page Backdrop，不改 Chrome base，也不引入新的父级 View clipping host。


### P2 真实网站 soak 状态（2026-12-22）
- [x] Doubao / DeepSeek 真实页面各加载一次。
- [x] 两站交替切换 10 轮，Quartz 角落像素 10/10 轮 0/53 污染。
- [x] 活动/后台 native View visibility 与 radius 每轮符合不变量。
- [x] 后台真实 Doubao 页 auto screenshot 走 surface 并成功。
- [ ] 用户在新源码实例中打开已登录的 Doubao/DeepSeek 内容复测。
- [ ] 用户手动完成 dark → light → dark 主题切换，并在每个状态采集页面角落和 Chrome gap。
- [ ] 连续运行并交叉执行导航、resize、全屏、切换 tab；确认无白线复发及音视频/弹窗/下载回归。
