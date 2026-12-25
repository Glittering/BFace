# findings（边查边补，证据优先）

## F1 · 两页的 DOM 事实（用户运行中实例 9223，只读 evaluate）
- tab 6 (PyPI token): `document.querySelectorAll('select')` → 1 个：id=token_scope, name=token_scope,
  options: "Select scope...", "Entire account (all projects)", "Project: keel-runtime-py",
  rect=[488,269,350,40]。document.hasFocus()=true；activeElement=body。页面是原生 <select>。
- tab 7 (NAS): title DX4600PRO-9439，`document.hasFocus()` false（后台 tab）。
  header.task-bar rect [0,0,1454,40] computed `-webkit-app-region: drag`；`.nav-space` 也 drag。
  `document.elementsFromPoint` 在 6 个顶部按钮点（30,20 / 1399,24 / 1368,24 / 1335,24 / 1429,24 / 1155,20）：
  最上层全是 no-drag 的后代（img/div），其后有 no-drag 的 .nav-home/.nav-operate/.tray-item-wrap/.nav-center，
  最后是 drag 的 .task-bar。即：按 Chrome/CSS 语义这些按钮点应从 drag region 中扣除。
  页面 light DOM（无 shadowRoot；micro-app.shadowRoot=null），按钮 #global-search-icon-button 的 root 是 document。
  关键：整页是 Electron Mac 桌面应用写法（body.lang-zh-CN，main.main-app.isMacPage；CSS 含 `.win-menu--draggable{app-region:drag}`
  `.can-move-header{...app-region:drag; z-index:2001; position:absolute; top:0; left:0; width:calc(100% - 120px); height:40px}`）。
- BFace 自身 tab_bar.html: `-webkit-app-region: drag` 在 #tabs-row/#tabs/#toolbar；按钮 no-drag。主窗口 titleBarStyle hiddenInset（保留原生标题栏 28px 左右）。

## F2 · Electron 45.5.0 原生命中实现（源码 /tmp/electron-45.5.0）
- `shell/browser/native_window.cc:759` `FrontmostDraggableRegionProviderAt(view, point, providers)`：
  按 z 序倒序递归找最上层**可见**且 HitTestPoint 的 child；找到 DraggableRegionProvider 就返回（上层 provider 遮住下层）；
  无 provider 的普通 View 不遮挡（继续看下一层）。
- `shell/browser/native_window.cc:783` `NativeWindow::NonClientHitTest(point)`：非 mac 先做 resize border；fullscreen 时 HTNOWHERE；否则调用上面找到的 provider->NonClientHitTest(point)。
- `shell/browser/api/electron_api_web_contents_view.cc:99` `WebContentsView::NonClientHitTest`：
  `if (!view() || !view()->GetVisible()) return HTNOWHERE;` → 取 `api_web_contents_->draggable_region()`（SkRegion）→ `region->contains(local)` → 返回 HTCAPTION。
  说明：只要该 WebContents 的 draggable_region 包含点，原生 hit-test 就是标题栏（窗口拖拽），点击不到页面。
  no-drag 是否真正从 SkRegion 扣除 → 取决于 renderer 发来的 regions + `DraggableRegionsToSkRegion`（待读 drag_util.cc）。
- `shell/browser/api/electron_api_web_contents.cc:2718-2760`：OnDraggableRegionsChanged → draggable_region_.emplace(DraggableRegionsToSkRegion(regions))；
  `g_disable_draggable_regions`（468 定义，6135 可设）全局关闭；`ELECTRON_DEBUG_DRAGGABLE_REGIONS` 环境变量开启 debugger。
  待读：谁调用了 `SetDisableDraggableRegions`（是否 Electron API 暴露？）、DraggableRegionsToSkRegion 的具体 op 顺序（可能后加的 no-drag 被 drag 覆盖 → 按钮不可能点？）。
- Electron 45.5.0 源码已下载 /tmp/electron-45.5.0（20MB tar），可在其中检索。

## F3 · 用户实例窗口列表（cua，不激活）
BFace(pid 18912, bundle com.glittering.ai-browser, 显示名 双面)：main window id 5162 "Create API token · PyPI — BFace" bounds(0,33,1470,923)；
另有 4 个 windowId 5161/5160/5158/5159，title ""，bounds(0,0,1470,33)，isOnScreen:false。
（待确认：是 Chromium 隐藏 owner 窗口 / 原生 select popup 残留 / Electron 辅助窗口。可在自建实例里对照干净启动时的窗口列表。）
主窗口 AX：tab_bar WebArea bounds [0,33,1470,86]；tab 6 PyPI 是 AXWebArea（bounds 待查）；页面文档区在 tab_bar 下方。

## 待办
- [ ] drag_util.cc 读 DraggableRegionsToSkRegion。
- [ ] 自建实例的基线窗口列表 + 复现 select 跨页。
- [ ] 读 Electron select popup 生命周期/关闭 API（RenderFrameHostImpl::HidePopupMenu 是否可由 webContents 调、Escape、blur、setVisible(false) 的行为）。

## F4 · 自建实例复现 H2（已证实）
- 独立实例：port 9351，profile /tmp/bf-repro/profile，pid 26429（最新，见 /tmp/bf-repro/app.pid），窗口 Quartz id 5438 bounds(95,33,1280,800)，content view bounds x8 y94 w1264 h698（ui.window_bounds 返回 viewStack 清楚列出）。环境：AI_BROWSER_PORT=9351 AI_BROWSER_USER_DATA=/tmp/bf-repro/profile AI_BROWSER_START_HIDDEN=0 AI_BROWSER_LAUNCHED_BY_AGENT=1 AI_BROWSER_WATCHDOG=0（脚本 .planning/2026-12-25-focus-input-ownership/launch.cjs）。
- ⚠️ 首次用 ELECTRON_DEBUG_DRAGGABLE_REGIONS=1 + AI_BROWSER_IDENTITY=0 启动：ui.new_tab 超时 60s、主进程 100% CPU 空转（sample 显示 main thread 在 JS 回调循环，.log 无输出）→ SIGKILL。去掉这两个 env 后正常。根因未查（待测是 debug env 还是 identity=0 造成）。
- 页面 fixture：/tmp/bf-repro/pages/{select,plain,drag}.html，http 服务 /tmp/bf-repro/server.cjs 监听 127.0.0.1:9352（pid 文件 /tmp/bf-repro/server.pid）。
- 原生输入/观测工具（不经过 cua，python 有 AXIsProcessTrusted=True，screencapture 可用；屏是 2940x1912 物理=2x 逻辑 1470x956）：
  /tmp/bf-repro/click.py x y [n]（CGEvent 鼠标点击，逻辑点）；/tmp/bf-repro/key.py keycode（CGEvent 键盘，53=Esc, 125=Down）；
  /tmp/bf-repro/win <pid>（Swift 编译的 CGWindowListCopyWindowInfo 列表：id layer onscreen name x y w h）；screencapture -x -R x,y,w,h out.png。
  注意：cua.getApp(dev Electron pid) 报 APP_ACCESS_TIMED_OUT（未授权，不要再对 dev Electron 调 cua）；用户 BFace app 对象此前已授权可继续 cua.getApp('com.glittering.ai-browser')/已有 app 变量。
- 窗口/页面坐标：window 5438 bounds (95,33,1280,800)，页面 view 在 content 内 (8,94) 1264x698 → 页内 (x,y) 对应屏幕逻辑 (95+8+x, 33+94+y)=(103+x,127+y)。已验证 select rect [30,105.55,360,34] → 点 (309,249) 命中；
  drag.html 的 b1 rect [939,4,100,32] → 点 (1092,147) 命中。
- 复现步骤与现象（有截屏 /tmp/bf-repro/after-click2.png, after-switch.png, after-down.png）：
  1) 激活 tab2 select.html，第一次系统点击仅激活窗口（traffic lights 变彩），再点 (309,249) → 原生下拉 popup 出现。
     此时 CGWindowList 多出：5451 layer 101 onscreen bounds(46,153,510,290)（选项列表真实窗口）、5450 layer 101 offscreen(121,228,360,140)，
     以及 **4 个 layer 0 隐藏窗口 5447/5446/5445/5444 bounds(0,0,1470,33)**。
  2) WS `ui.set_active_tab {tab:3}` 切到 plain.html：标题变 PLAIN fixture，URL 变 plain.html，但 popup 5451 仍 onscreen 悬在页面 A 的旧位置（截屏 after-switch.png 显示 PLAIN fixture 上盖着 Select scope 下拉）。✓ H2 复现。
  3) 此时 tab2 document.hasFocus()=true、activeElement=SELECT#token_scope、visibilityState=visible；tab3 hasFocus()=true、BODY。两个文档都报 hasFocus=true（BFace 有焦点伪造）。
  4) 系统发 Down(125)：popup 高亮从 option0 移到 option1（截屏 after-down.png）→ 旧 tab 的 popup 仍持键盘焦点。
  5) 系统 Esc(53)：popup 关，layer101 窗口消失；4 个 1470x33 隐藏窗口仍在。
  6) 用户真实实例里也有**完全相同**的 4 个 1470x33 隐藏窗口 + 1 个 layer=103 的 offscreen 小窗 5195 (1003,542,83,21) → 说明用户之前打开过 select popup。干净启动的 dev 实例没有任何这些窗口。
- 原生真实点击接线注意：点击非 key 窗口第一下只激活窗口不触发控件，要确保 Electron 已在最前（或点两次）。
- 用户实例的 tab7 是 NAS，8 个 tab 之外：干净 dev 实例的 Quartz 窗口列表只有主窗；用户实例还有 layer 103 窗口 5195、layer 3 窗口 5164、4 个 1470x33。
- 对照实验：dev 实例 tab4=drag.html（<header id=bar> drag，.tray button 与 .tray no-drag，仿 NAS 结构）→ 原生点 b1 (1092,147) **成功**触发 click（count=1, title=CLICKED-b1, activeElement=BUTTON#b1），说明简单 no-drag 是被尊重的，H1 不是"no-drag 完全不生效"。NAS 的差异仍待找。

## F5 · Electron 45 源码补充（drag）
- shell/browser/ui/drag_util.cc：DraggableRegionsToSkRegion(regions) 用分治 Build（SequenceRegion），语义="渲染进程发来的有序 rect 列表，drag 并集、no-drag 差集；**重叠处后出现的 rect 赢**"（later rect wins）。所以需要知道 Blink 实际发的 rect 顺序；`WebContents::DraggableRegionsChanged`（electron_api_web_contents.cc:2715）里若 owner_window()&&has_frame() 则只给 debugger 不设置 region；否则 draggable_region_.emplace(...)。
- shell/browser/ui/cocoa/electron_ns_window.mm:223-246 `sendEvent:`：**鼠标右键或 Ctrl+左键按下时临时 `WebContents::SetDisableDraggableRegions(true)`，[super sendEvent:] 后恢复 false**（让右键能弹出菜单）。左键普通点击不会 disable → drag region 命中就是 HTCAPTION。SetDisableDraggableRegions 是全局 static（electron_api_web_contents.h:177），未在 JS API 暴露（grep 只在 win/linux/mac 内部用）。
- Electron spec/spec/drag-region.spec.ts：多 WebContentsView 场景（child 盖住父 drag 区不拖；child 自己 drag 能拖但那个测试的 child 是覆盖整个窗口的；隐藏 child 后父区恢复 drag；纯 View 不遮挡）。**没有测试"页面区域只占窗口一部分时，一个拖拽区在页面内"**… 实际有 "drags where the view does not cover the window"（child 只占 1/4 时，父窗口其他区域 drag）。子 frame drag 测试 skip（issue #49256）。**没有任何"页面 WebContents 的 drag 区是否应该被宿主浏览器忽略"的概念** —— Electron 认为所有 WebContentsView 的 app-region 都会作用于窗口。
- H1 进一步猜想：NAS 页里可能还有一个 drag 矩形按绘制顺序盖住 no-drag 元素（需要真实 region 才能确认）；或 top 按钮根本没被点击是因为别的焦点问题。下一步：用 debugger / 在 dev 实例复刻 NAS 的 DOM 结构来做 A/B；或者向用户实例只读 probe（不能乱点用户页面）。

## F6 · H1 已在自建 fixture 复现（NAS 结构最小化）
- 新增 /tmp/bf-repro/pages/drag2.html（仿 NAS：header.task-bar display:flex; position:absolute; -webkit-app-region:drag；child .nav-center no-drag z3；child .nav-space drag position:relative z3 flex:1；child .nav-operate no-drag position:relative z-index:999; margin-top:8; width:314，内有 .tray no-drag > button no-drag）与 drag3.html（去掉 #fdd 背景）。
- dev 实例 tab6=drag2 (title DRAG2 fixture)。ui.set_active_tab 6 后窗口 key；原生用带 guard 的 /tmp/bf-repro/drive click 点 b1（页内 969.5,24 → 屏幕 1073,151, 期望 pid 26429）→ **点击未进页面**：title 仍 DRAG2 fixture, count clicks:0, activeElement BODY。✓ 复现用户 H1 症状。
- 对照 drag.html（tab4）同一套原生点 b1 成功 → 差异在页面 CSS 结构。
- ⚠️ 发现用户同时在用豆包浏览器（pid 29806/29791），盖住了 dev 窗口同位置 (95,33,1280,800)；此前未带 guard 的系统点击 (313,249) 落到了用户浏览器页面里（可能点了无关链接，未确认）。**之后所有原生输入只用 /tmp/bf-repro/drive（先查 topmost window pid + frontmost app pid 才发事件）**；实验前 `drive front 26429`，结束后恢复原 frontmost（`drive frontpid` 先记）。别对用户正在用的窗口盲点。
- 新增工具 /tmp/bf-repro/drive（Swift）：`frontpid`；`front <pid>`（NSRunningApplication.activate，0.5s 后打印 frontmost）；`click x y [n] expectPid`（guard topmost 正常层窗口 owner pid + frontmost app == expectPid 才 post CGEvent 左键）；`key code expectPid`（guard frontmost 后发键盘）；另有 /tmp/bf-repro/listwin（按前到后列所有 onscreen 窗口：id layer pid owner name x y w h）。
- 用户实例 9223 WS 连接工作正常（ui.list_tabs, ui.window_bounds, ui.evaluate 只读）。用户实例 tab7 = http://xy.dwang.top:9999/desktop/?os=ugospro#/ （title DX4600PRO-9439，active=false，view rect [8,94,1454,821]→窗口 bounds 0,33,1470,923）。
- 用户实例 tab7 只读 DOM 取证（ui.evaluate 不切 tab）：document 999 个元素里 computed -webkit-app-region=='drag' 只有 2 个：HEADER.task-bar (0,0,1454,40) 和 DIV.nav-space (86,0,1054,40, position relative z3, parent header)；其余非 none 全是 no-drag（含 .nav-center 8,6,78x34 z3；.nav-operate 1140,8,314x32 position relative z-index 999；各 .tray-item-wrap no-drag）。列出的 no-drag 里面：搜索按钮 .tray-item-wrap#? at 1386,8,26x32 > .new-tray-item > ... > IMG.search-icon (1389,14,20x20)，外层 .search-btn-box (1386,11,26x26)，elementFromPoint 中心返回 IMG.search-icon → DOM 层面正常，无遮挡。**没有任何 drag 元素在 DOM 上排在 nav-operate 之后**。
- dev 实例加载 NAS URL（curl 200；新 tab5）跳转 login/account（绿联云）——dev profile 无登录态。要继续在 dev 上做真实 NAS 页验证，需从用户 profile 拿 cookie（SQLite ~/.ai-browser/?；macOS 加密），或直接在用户实例上验收（需用户同意/时机合适）。

## F7 · H2 修复方向已验证：失焦时 blur 页面 activeElement 能关掉原生 select popup
- 上面 popup 5504 (layer101 onscreen 46,153,510,290) 打开后，WS `ui.evaluate {tab:2, js:"document.activeElement.blur()"}` → activeElement SELECT#token_scope→BODY，600ms 后 layer101 窗口 5504 消失。✓ 
- 结论：原生 select 下拉是 NSMenu 级窗口（NSMenuWindowLevel=101，独立于 WebContentsView 层级）；tab 切走时 BFace 只 setVisible(false)（auto 焦点策略下也不调 webContents.focus() 真焦点），旧页 activeElement 仍在、NSMenu 跟踪循环继续、抢键盘。**页面 deactivate 时必须让旧页主动交出 active element（blur）**，而不是依赖视图隐藏。
- 注意：驱动实验时先后用用户 pid 29806→29791 的豆包窗口挡住；每次 drive front 26429 后要恢复。

## F8 · 根因收敛 + 架构修复（2026-12-25 14:00–14:20）

### H1 根因：页面声明 `-webkit-app-region: drag` 是 BFace 多 view 宿主里整页失效的根源
- Electron 45 `NonClientHitTest` 对最前 WebContentsView 的 `draggable_region` 命中即 `HTCAPTION`（窗口拖拽），点击永远到不了页面/DOM。
- 用户 NAS 页把 1454×40 的整条 header.task-bar 声明为 drag，连 `.nav-space` flex:1（1054 宽）也声明 drag；虽然每个按钮自身 computed 是 no-drag，但 `drag_util.cc DraggableRegionsToSkRegion` 是"rect 按到达顺序做交差，后者赢"，且 drag 矩形回传的坐标顺序/聚合不如作者预期——只要有一块 drag 命中在点击点，点击即被吞。页面里大量"看起来 no-drag"的按钮实际都落在父级 drag 矩形里。
- Electron 无 per-view 的 app-region 关闭 API（只有全局 static `SetDisableDraggableRegions`，未暴露 JS；仅右键/Ctrl 临时用）。
- **架构判断**：拖拽/标题栏是"窗口 chrome"的职责，不是网页的职责。tab 页是 BFace 的"内容"，不是 Electron 标题栏；网页的 app-region 声明在浏览器 tab 语义下本就不该生效（Chrome 里普通网页的 `-webkit-app-region:drag` 不会让整个浏览器窗口被拖动——那是 tab_bar/标题栏自己的事）。因此修复落在宿主 preload：对 tab 页 uniform 注入 user-origin 样式 `*{-webkit-app-region:no-drag !important}`，在页面作者样式之上、不可被页面 !important 覆盖；按 Chromium 的 user > author 优先级，最终 computed 全为 no-drag，DraggableRegions 为空。只影响 tab 页（tab_bar 自己的 view 不注入 —— 窗口拖动仍由 tab 空白区完成）。不是 NAS 特例，对所有页面统一。
- 实现：`src/preload/bridge.cjs` 顶部 `webFrame.insertCSS('*{-webkit-app-region:no-drag !important}', {cssOrigin:'user'})`（try/catch，导入 webFrame）。见 bridge.cjs 头两处。

### H2 修复：页面让出前台时归还窗口级临时 UI（焦点→失焦→回焦）
- 新增 `src/main/pm_transients.js`：`RELEASE_FOCUS_SCRIPT` + `releasePageTransients(view)`；对 `webContents.mainFrame.framesInSubtree` 每帧 `executeJavaScript(script,false)`（不 await，各自 catch；frame 表取不到退回 wc 自己）。脚本取 `document.activeElement`（跳过 body/html）→ `blur()` → 立刻 `focus({preventScroll:true})`（回原处）。blur 触发 Chromium 关原生弹出层（Chromium source `select_type.cc MenuListSelectType::DidBlur` → `HidePopup(SelectPopupHideBehavior::kNormal)`），focus 把 activeElement 还回去（切回来还能接着输入，与真实浏览器切 tab 一致）。
- 两个调用点（只挂"页面是否还对用户可见"的状态转换，不认页面内容）：
  1. `page_manager.js _raiseView()` 循环：`visible === true && !active` 时 `releasePageTransients(tabView)`（在 `setVisible(false)` 之前）；
  2. `page_manager.js closeTab()`：`detach(view)`/销毁 webContents 之前 `releasePageTransients(view)`（关 tab 也要收菜单）。

### 单测（先写测试后实现，均先红后绿）
- 新 `tests/test_page_transients.js`（T-1..T-7）：RELEASE_FOCUS_SCRIPT 跳过 body/null、blur→focus 顺序与回原处、preventScroll；多帧每帧一次、frame 失败不阻塞其余；空/销毁视图返回 0；缺 mainFrame 回退 wc；executeJavaScript 同步抛不炸。
- `tests/test_page_manager.js` 扩展：B8 `_raiseView` 隐藏切走 page 释放 + 揭示目标不释放；B8b `closeTab` 先释放再销毁；`tests/test_bridge_surface.js` B8 页面拖拽 CSS 契约（cssOrigin user + no-drag !important + 在页面脚本前）。
- 全套：`npx vitest run` → 165 files / 2811 tests 全绿（14:17–14:18）；新增/修改的 5 个测试文件全绿。

### 隐藏实例 live 验收（独立 profile，未打扰用户）
- 重启 dev 实例（9351，hidden）：H1 fixture drag2 → 23 个元素 computed `-webkit-app-region` 全部 `no-drag`；页面内联 `style="-webkit-app-region:drag !important"` 的探针也是 no-drag（user origin 赢）。H2 select 页 focus 后 `ui.set_active_tab` 切到别页 → 旧页收到 `blur/focusout` 后立即 `focus/focusin`，activeElement 仍是 SELECT#token_scope。
- 尚未做的最终 OS 级验收：真实系统点击确认 NAS header 按钮收到点击；真实 NSMenu 打开后切 tab 确认菜单窗口消失。原因：用户 14:14–14:19 一直在用桌面（HIDIdleTime≈0），按最小打扰原则暂缓；已用源码+computed样式+事件序列作证据。**待用户方便时补 OS 级验收**。

## F9 · 第一性原理复核（18:04）— 结论：两项都保留，不再加码

**真实问题 / 根因 / 必要性**
- H1 是真问题：fixture drag2 复现了点击被吞；根因是 Electron 把页面 `-webkit-app-region:drag` 编译成窗口级可拖拽区域，命中由浏览器进程拿走，页面拿不到 mousedown。页面无权定义浏览器 chrome，这是宿主的语义边界，不是 NAS 的特例。
- H2 是真问题：NSMenu / select 原生弹层是 Chromium 的子窗口；`WebContentsView.setVisible(false)` 不让渲染器失焦，弹层留屏并接管键盘（F7 复现）。页面被移出视线时必须归还它因焦点持有的原生 UI，属同一类"tab 切换时的状态归属"缺口。

**H1：通用、可复用、没有缝补**
- 实现在 preload（每个 tab 页面的统一入口）注入一条 user-origin 规则，全站所有元素生效，不是 per-site CSS；user origin 赢过页面内联 `!important`（实测），页面 JS 无法撤销。
- 备选否决：Electron 没有 `SetDisableDraggableRegions`，且全局禁用会废掉标题栏拖窗（既有功能）；改 Electron 内核成本不可比；在 main 逐 tab `insertCSS` 需要额外生命周期，而 preload 已统一注入 IME guard。
- Chromium 源码确认 `-webkit-app-region` 是 `app-region` 的 alias，规则同样覆盖标准属性。

**H2：命令式补偿但不表面；备选都不如它**
- 根因无法从宿主侧"真失焦"解决：BFace 用 `Emulation.setFocusEmulationEnabled` 维持后台页 `hasFocus=true`（自动化依赖）；view 隐藏本身在 macOS/Electron 45 不关闭原生弹层（已实测）。
- 在页面退出视线的状态转换点 `_raiseView` / `closeTab` 调 `releasePageTransients`：`activeElement.blur()`（Chromium `MenuListSelectType::DidBlur → HidePopup` 源码确认）后 `focus({preventScroll:true})` 恢复键盘焦点；每帧独立执行，跨源 iframe 也覆盖。
- 备选否决：销毁重建 view（丢状态、贵）；合成 Esc/键盘事件（页面可拦截，且对键盘打开的非 select 弹层语义不对）；关闭 focus emulation（破坏自动化既有前提）；只在 select 上加特判（特例）。
- 唯一没有挂钩的 `setVisible(false)` 路径是 `_withInputViewRevealed`（给后台 tab 发 CDP 可信输入的临时显隐，finally 隐藏），不是用户视线切换；其余调用是侧栏/分组面板等宿主 chrome。
- 代价：`pm_transients.js` 约 25 行有效代码，调用点 3 处，无依赖、无 per-site 分支；测试新增约 230 行（偏多，但覆盖的是竞态、跨帧、销毁边界）。收益大于复杂度。

**残留风险与不做的事**
- H1 最终 OS 级点击验收未做（需真实系统鼠标，用户在用桌面）；已有证据：复现→根因→computed style→源码路径→单测，OS 验证待用户方便时补。
- H2 的 blur 会关闭 `<select>` 未提交的高亮并以当前高亮项提交，这是 Chromium 弹出菜单正常失焦行为；blur/focus 处理器被调用与真实浏览器失焦语义一致。
- 不再加：规范层面的"每 tab 独立窗口焦点所有权"要改 Electron/Chromium，收益/风险不成立；不引入页面内事件总线或全局 focus 管理器（过度设计）。
- closeTab 上会多做一次无意义的 refocus（页面将销毁）——不为它加参数分支，保持单一流程。

## F10 · OS 级终验（18:16，用户说"试一下"后补做）—— 两项都通过

环境：仓库 HEAD `0a08273` 的源码，9351 dev 实例（Electron pid 82505，独立 profile `/tmp/bf-repro/profile`），fixture server 9352；隐藏启动后 `ui.window {visible:true,focus:true}`。`ui.window_bounds`：window (95,33,1280,800)，tab page view (8,94,1264,698)。真实输入走 `/tmp/bf-repro/drive`（CGEvent `.cghidEventTap` + `.hidSystemState`；click 前校验前台 pid 与命中点顶层窗口 pid）。

**H1 真实系统点击（对照：旧代码同页同点点击被吞，见 F4）**
- 激活 drag2 tab；`#b1` 页面 rect x=959.57..978.42、y=11..37 → 屏幕点 (1072,151)。
- `drive click 1072 151 1 82505` → `clicked 1072.0 151.0 x1`。
- 页面回读 `{title:"CLICKED-b1", count:"clicks: 1", h:"CLICKED b1", active:"b1", hasFocus:true}`，窗口标题变 `CLICKED-b1 — BFace`。真实鼠标点击穿过 header 按钮并送达 click 处理器。

**H2 真实 NSMenu → 宿主切 tab → 弹层消失**
- 激活 select tab（select 中心换算屏幕点 (313,250)），`drive click 313 250 1 82505`。
- 打开后 CGWindowList 多出 `id 6324, layer 101, owner pid 82505 Electron, bounds (46,153,510,290)`；页面回读 select `:open`=true、activeElement=SELECT#token_scope、events `[s-focus, focusin]`。
- 不动鼠标键盘，直接 WS `ui.set_active_tab {tab:2}` → ok，等 800ms：
  - CGWindowList 中 6324 消失，只剩主窗 6317（标题已变 `CLICKED-b1 — BFace`），无 layer 101 弹层。
  - 旧 tab 回读：`open:false`，events `[s-focus, focusin, s-blur, focusout, s-focus, focusin]`，activeElement=SELECT#token_scope，hasFocus=true（focus emulation 仍在），visibility=visible，change 事件 0 次，value 仍 `Select scope...`。
- 说明弹层是被 `_raiseView` 的 blur 归还焦点关闭的（Chromium 路径 `HTMLSelectElement::DispatchBlurEvent → MenuListSelectType::DidBlur → HidePopup`），不是鼠标关菜单。
- 没测真实 NAS/PyPI 页：无可用登录会话（F8 已记录）；OS 级用的是同一 header/select fixture，与旧代码复现同页同点，足以闭环。

清理：`ui.quit` 关掉 9351 dev 实例（pid 82505，端口已释放）；`drive front 3504` 把前台还给原 DeepSeek Harness；生产 BFace pid 18912 未动；9352 fixture server 保持运行（测试前已在）。
