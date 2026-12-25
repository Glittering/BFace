# 2026-12-25 · 焦点/输入归属两个缺陷

## 用户原话（意） / 目标
1. http://xy.dwang.top:9999/desktop/?os=ugospro#/ 绿联 NAS 后台，顶部按钮都无法点击，像完全失焦。
2. https://pypi.org/manage/account/token/ 的 scope 原生下拉框会跨页面弹出来、抢焦点。
要求：第一性原理 + Linus 代码审美，找根因、从架构解决，不缝补；每次改动 git 提交并写清楚；结论落盘。

## 约束
- 仓：/Users/Zhuanz/Documents/trae_projects/ai-browser（BFace，Electron 45.5.0，v3.5.4，HEAD 68624f1）
- AGENTS.md：根因优先、不要特例适配；测试先行；操作留痕；改动完 git commit。
- 现有用户实例：/Applications/BFace.app pid 18912，WS 9223，userData /Users/Zhuanz/.ai-browser。
  用户标签页：6 = PyPI token 页（有 select#token_scope，3 个 option，rect 488,269,350,40），
  7 = 绿联 NAS（header.task-bar 0,0,1454,40 计算样式 app-region=drag；内部按钮/tray 后代为 no-drag）。
- 不要用用户真实 profile 跑破坏性实验；自建独立实例用 AI_BROWSER_USER_DATA=/tmp/... + AI_BROWSER_PORT=xxxx。
- 页面元素坐标是页内 CSS px；窗口 bounds x0,y33,w1470,h923；tab_bar 高 86（AX WebArea bounds y33..119）。

## 已观察事实（证据见 findings.md）
- PyPI 的 scope 是原生 <select id=token_scope>（非自定义下拉）。
- NAS 页面把 header.task-bar 与 .nav-space 标为 `-webkit-app-region: drag`，按钮/tray 及其后代为 no-drag；
  body 有类 isMacPage。Electron 原生 `WebContentsView::NonClientHitTest` 会把 drag region 命中当作 HTCAPTION（窗口拖拽），
  不会把点击交给页面；`NativeWindow::NonClientHitTest` 只取最上层可见 DraggableRegionProvider（WebContentsView）。
- Electron 45.5.0 源码（/tmp/electron-45.5.0）：
  `shell/browser/api/electron_api_web_contents_view.cc:99 WebContentsView::NonClientHitTest` 检查 `api_web_contents_->draggable_region()`；
  `shell/browser/native_window.cc:759 FrontmostDraggableRegionProviderAt`；
  `shell/browser/api/electron_api_web_contents.cc:2718` 起更新 draggable_region；`g_disable_draggable_regions`(line 468, 6135) 可全局关。
  `DraggableRegionsToSkRegion` 在 shell/browser/ui/drag_util.cc；环境变量 ELECTRON_DEBUG_DRAGGABLE_REGIONS 可画区域并打日志。
- BFace 主窗口 titleBarStyle hiddenInset；页面视图挂在 contentRoot(plain View) 下；切 tab = setVisible(false)/raise/addChildView。
- 用户实例 cua listWindows：主窗口 + 4 个不可见 1470x33 空标题窗口（待查：未关闭的原生 select 弹出窗口残留？）。
- 用户实例当前 active tab=6，6 tabs：1 baidu(pypi), 2 PyPI activate, 4 baidu(qq邮箱), 5 QQ邮箱, 6 PyPI token(active), 7 NAS。

## 待验证假设
- H1（NAS 顶部按钮）：原生 drag region 命中把按钮点击变成窗口拖拽。虽然页面声明了 no-drag，需验证 Electron 的
  WebContentsView 命中路径是否真的尊重 no-drag（可能 no-drag 只在别的元素/层，或者被 page 的 overlay drag 元素覆盖）。
  验证手段：自建实例 + 本地页面 + 系统点击 / ELECTRON_DEBUG_DRAGGABLE_REGIONS 日志 / 探针读取 webContents draggable region。
- H2（PyPI select）：原生 select 弹出框是 Chromium 独立 popup widget/window，切页仅 setVisible(false) 不会关掉它；
  它留在屏幕上盖住新页面并参与键盘焦点。验证：自建实例本地 select，showPicker 或 CDP 点击打开，程序切页后系统截屏/窗口列表看是否残留。
- 统一直觉：两者都是"一个窗口里用多个 WebContentsView 伪造标签页"导致 Chromium 的窗口级状态（drag hit-test、popup widget、焦点）
  没有按 tab 划分归属。修法应落在"切页/隐藏视图时宿主正确交接窗口级状态"，而不是给某站点打补丁。

## 步骤
1. 落盘 findings/计划（本文件）。
2. 自建独立实例复现 H2（本地 select 页）与 H1（本地 drag header 页 + 真实 NAS 页只读 DOM 对照），记录原始证据。
3. 查清 Electron 实现：drag_util / web_contents 更新 / 原生 select popup 关闭 API。
4. 设计最小架构修复 + 单测 + e2e；测试先行。
5. 全量相关测试 + 在真实 PyPI/NAS 页验收（用户实例或副本 profile）。
6. git commit + 报告。

## 状态（2026-12-25 18:17，完成）
- [x] 1 落盘；[x] 2 复现（F4/F6 见 findings.md）；[x] 3 Electron/Chromium 源码定位；[x] 4 修复实现（H1 preload 注入 user-origin `*{-webkit-app-region:no-drag!important}`；H2 `pm_transients.releasePageTransients` 挂 `_raiseView`/`closeTab`）+ 单测；[x] 5 全套 vitest 165 files/2811 passed + 隐藏 dev 实例 live 校验（computed 全 no-drag、切页 blur→focus 事件序列）。
- [x] 5 的 OS 级终验（18:16，F10）：真实系统点击 drag2 header #b1 → `CLICKED-b1`/`clicks: 1`；真实点击 select 打开 layer-101 弹层窗口 6324 → 宿主 `ui.set_active_tab` 后窗口消失、`:open`=false、旧页 blur→focus、无 change。用 fixture（与旧版复现同页同点）；真实 NAS/PyPI 页无登录态未测。
- [x] 6 commit：代码 `8400103`，复核 `0a08273`，F10/状态收尾见本目录下一次 docs commit。
- 顺手记录：页面 app-region 在 BFace 内容页统一失效（这是架构决定，不再按站点处理）。
