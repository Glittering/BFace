# BFace 后台页面运行与执行宿主架构评估

创建日期：2026-12-22
项目：BFace（双面）
状态：计划已建立；进入基线与方案对照测试

## 1. 决策问题

不再假设每个标签页必须长期拥有一个参与前台合成的 WebContentsView。使用同一页面 fixture、同一 Electron 版本、同一测试动作与资源采样方法，对照：

A. 单活动页可见 + 后台 WebContentsView attached/hidden（当前 main 实现）。
B. 单活动页可见 + 后台 WebContentsView detached（保留 WebContents，不销毁页面）。
C. 后台独立隐藏 BrowserWindow（show=false）。
D. Offscreen Rendering（offscreen BrowserWindow/WebContents，paint 帧输出）。
E. 屏幕外窗口（正常 show，移到屏幕可见范围外，仅作对照）。
F. 混合按需执行宿主（默认低成本持有页面，需要视觉/输入时提供临时执行宿主）。

不预设最终方案。若 A 已满足需求且成本最低，不为追求“纯粹”而迁移到隐藏窗口或 offscreen。

## 2. 产品能力定义

每个方案按相同能力验收：

1. 页面身份和持久状态：WebContents、Session/partition、Cookie、localStorage、IndexedDB、history、JS heap、表单/滚动状态、Service Worker。
2. 后台持续运行：setInterval、requestAnimationFrame、fetch/XHR、WebSocket、MutationObserver、自动保存；分别测默认节流和 setBackgroundThrottling(false)。
3. 可观察：DOM evaluate、AX/tree、CDP Runtime/DOM/Network、Page.captureScreenshot、Electron capturePage/paint；记录真实来源、分辨率、时延和失败语义。
4. 可操作：DOM click/type/scroll/upload；CDP Input；WebContents.sendInputEvent 鼠标/键盘；焦点、selection、IME/快捷键。必须验证页面真的收到输入，而不只是 API 返回成功。
5. 特殊能力：Canvas、WebGL、视频/音频、WebRTC、弹窗/window.open、文件选择/下载、权限请求。
6. 前后台切换：页面可见性、focus/blur、visibilitychange、resize、viewport、DPR、媒体暂停/恢复、WebSocket 连续性。
7. 多页面隔离：后台操作不能抢前台焦点、移动用户鼠标、改前台 viewport 或覆盖前台截图；Cookie/session 与原标签一致。
8. 可靠性：连续 100 次切换、长时间运行、renderer crash 恢复、宿主关闭、窗口 show/hide、锁屏/显示器变化。
9. 资源成本：稳定态 CPU、内存（主进程/renderer/GPU）、进程数、GPU 活动、帧率/绘制事件、能耗代理、启动/首次截图延迟。
10. 工程复杂度：窗口/视图/状态机数量、迁移逻辑、清理和异常恢复、跨平台差异、调试难度。

## 3. 不可破坏原则

- WebContents 是页面运行身份；View/Window/Offscreen surface 是渲染或输入宿主。
- 不因隐藏或移除 View 销毁 WebContents，不重新登录、不换 Session。
- Agent 后台输入不得抢占用户前台鼠标、键盘或焦点。
- 截图必须来自目标 tab，不能把空图、旧帧、其他页面误报成功。
- API 返回成功不等于输入成功；必须回读页面状态/事件。
- 分开记录 document.visibilityState、Electron View 可见性、BrowserWindow 可见性。
- 不把关闭后台节流作为默认答案；先测能力差异和资源代价。
- 不用屏幕外坐标或系统级鼠标模拟操作后台页面，除非证明不会影响用户桌面。
- 所有方案使用独立临时 user-data-dir，不接触用户登录目录，不关闭现有 BFace 窗口。
- 测试先行；未测项标记未测，不推断。

## 4. 环境与可重复性

- 开发机：macOS 27.3 / Apple M4 / 24 GB RAM。
- 项目：BFace 3.5.1；Electron 45.5.0。
- 每个方案至少运行 3 次，轮换顺序，减少热缓存/温度/电源状态偏差。
- 固定 fixture 覆盖黑/白/透明背景、DOM 表单、长页面、Canvas、WebGL、媒体、timer、rAF、WebSocket、网络请求、window.open、文件输入。
- 资源采样负载：idle、active JS、持续 paint、network；warm-up 后采样至少 60 秒。
- 记录 AC/电池状态、系统负载、窗口状态、显示器数量。尽量使用系统能耗工具；无权限时以 CPU time、wakeups/绘制次数、GPU process、内存作为代理，不称为真实瓦时。
- 保存 Electron/macOS 版本、配置、日志、截图和原始采样数据。

## 5. 分阶段测试与验收

### Phase 0 — 当前实现基线 A

测试：
- 现有 PageManager/contract/imports 单测。
- npm run background：整个 BrowserWindow 隐藏时完整能力。
- npm run shot：活动页、后台页、隐藏窗口截图时延与回退。
- corner_compositing_probe 和 compositing_ws：确保显示层不回归。
- 新增统一 fixture 能力探针，记录 A 的功能和资源基线。

验收：
- 相关测试通过；截图非空且来自目标页。
- timer、rAF、WebSocket 和后台操作均有页面侧回读。
- 资源采样可重复，区分每个 renderer 与 GPU process。
- 基线失败时先定位现状缺陷，不比较候选方案。

### Phase 1 — attached/hidden 与 detached 对照 A vs B

测试：
- 保留同一个 WebContents，切换 native View visible；再单独 removeChildView。
- 测 DOM/CDP、capturePage、CDP screenshot、Canvas、JS/rAF、网络、鼠标键盘、焦点、弹窗。
- 检查 detached 后是否仍有 compositor surface；重新 attach 是否恢复原画面、是否 reload、状态是否保留。
- 验证后台标签创建/关闭、窗口销毁、renderer crash 清理。

验收：
- 每个 API 标记支持/不支持/有条件支持及耗时。
- 若 B 截图失效，测试 CDP 能否稳定补齐，以及主线程阻塞时的失败模式。
- 输入必须验证真实事件落地。
- A/B 至少三轮资源对照；不凭 detached 推断 GPU/CPU/内存会降低。

### Phase 2 — 隐藏 BrowserWindow C

测试：
- show=false 的普通 BrowserWindow。
- DOM/AX/CDP/网络/截图/capturePage/输入/媒体/弹窗/文件操作。
- capturePage stayHidden 与默认模式对照（以 Electron 45.5.0 API 为准）。
- setBackgroundThrottling true/false 的 timer/rAF/网络行为与资源。
- 确认后台操作不会 show/showInactive，不影响前台窗口焦点和鼠标。

验收：
- 窗口保持隐藏且截图/输入结果正确。
- 页面 Session/状态保持。
- 若隐藏窗口截图或输入有平台限制，明确列出；不得依赖系统级鼠标键盘。
- 与 A/B 同负载比较资源和延迟。

### Phase 3 — Offscreen Rendering D

测试：
- webPreferences.offscreen=true，监听 paint；测帧完整性、尺寸、DPR、dirtyRect、帧率、静态页最终帧。
- beginFrameSubscription/endFrameSubscription（仅当 Electron 45.5.0 支持）与 paint 事件；对照 capturePage 和 CDP。
- Canvas/WebGL、视频、透明背景、缩放、滚动。
- DOM/CDP 操作、sendInputEvent、focus/IME、文件输入。
- 不持续绘制时能否暂停订阅/降低帧率。
- 同一 WebContents 能否安全切换 offscreen 与普通 window；若不能，明确是否需新 WebContents 及 Session/状态迁移成本。

验收：
- 视觉帧稳定、非旧帧；按需启停订阅正确。
- 输入必须验证真实事件落地。
- 明确 WebGL/媒体/弹窗能力及限制。
- 资源数据覆盖持续 paint 和静态/暂停两种状态。

### Phase 4 — 屏幕外窗口 E

测试：
- 普通 show BrowserWindow 移到屏幕范围外，记录系统实际 bounds，防止 macOS 自动 clamp。
- 截图、DOM、CDP、sendInputEvent、焦点、鼠标/键盘。
- 验证 Mission Control、Spaces、显示器插拔、分辨率变化和窗口管理。
- 测资源，确认移出屏幕是否降低合成成本。

验收：
- 仅作对照。若依赖坐标、窗口不能稳定留在屏幕外、或输入需要抢系统焦点，判定不适合作默认方案。

### Phase 5 — 混合按需执行宿主 F

测试：
- 以 A 为页面持有层，按需为后台 tab 提供临时隐藏窗口或 Offscreen 执行宿主。
- 先验证 Electron 是否允许同一 WebContents 在旧 View/Window 释放后迁移；不允许则不做迁移，改测创建时绑定宿主或基于 CDP 的操作。
- 对照 Cookie、Storage、JS heap、Service Worker、Network/CDP session、下载、弹窗、preload 连续性。
- 测多个 Agent 并发、宿主池大小 1/2/4、空闲回收与冷启动。

验收：
- 只有状态/Session/CDP 无损、操作不干扰前台、截图正确且资源优于 A，才考虑混合方案。
- 若迁移必须销毁/重建 WebContents，明确计为页面身份迁移，单独核算状态恢复和重新登录风险。

### Phase 6 — 综合评估与架构决策

交付：
- 逐能力矩阵：完全支持 / 有条件支持 / 不支持 / 未测。
- 资源矩阵：CPU、RAM、GPU、进程数、帧率、绘制事件、能耗代理、启动和截图延迟。
- 工程复杂度矩阵：改动范围、状态机数量、清理/恢复路径、跨平台差异、测试维护成本。
- 风险限制：WebGL、媒体、WebRTC、权限、焦点、输入法、系统级输入、macOS 与 Windows/Linux 差异。
- 推荐方案及不选其他方案的证据。
- 如需重构，另立 implementation plan；评估阶段不直接大规模改生产代码。

## 6. 评分方法

分别给 1–5 分并说明证据：
- 页面运行保真 20%
- 截图/观察能力 15%
- 后台输入/操作能力 20%
- 与前台隔离 15%
- 资源/能耗效率 15%
- 实现和维护复杂度 10%
- 跨平台可行性 5%

未测不计 0 分，也不算通过。硬性否决：状态/Session 丢失、后台操作抢前台焦点、截图错页、输入不落地、关键 WebGL/媒体需求无可靠回退。

## 7. 变更与 Git 纪律

- 评估阶段只增加计划、测试夹具和独立实验，不改变生产页面宿主架构。
- 每阶段：测试用例 → 验收标准 → 证明测试能检出问题 → 执行 → 记录 → 独立提交。
- 每个提交记录修改、原因、解决问题、测试命令和结果。
- 不修改用户已有未跟踪 AGENTS.md；不关闭用户现有 BFace 窗口；不复用真实登录目录；不 push。
- 证据迫使改变计划时，先更新 findings/plan 并独立提交调整理由。
