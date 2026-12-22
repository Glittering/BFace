# Progress — Page Compositing Integrity

## 2026-12-22：阶段 0 已完成

### 基线
- 项目路径：`/Users/Zhuanz/Documents/trae_projects/ai-browser`
- 分支：`main`
- 计划建立前 HEAD：`82bb06d`
- 工作区原有未跟踪文件：`AGENTS.md`；本任务不触碰、不纳入提交。
- 本任务只在本地提交，不推送远程。

### 关键架构证据
- `src/shared/panel_layout.cjs` 是页面/侧栏几何的单一来源，暂不重写。
- 项目已有 Electron 45 实测记录：裸 View 的 `setBackgroundColor` 不保证产生合成帧，Page Backdrop 使用一次性 data URL WebContentsView 有其历史原因；不能直接删除。
- `setBackdropBackground()`、`ensureChromeBase()`、`syncChromeBaseColor()` 通过 data URL 导航更新背景，属于待测候选风险，不是已确认根因。

## 阶段 0：测试先行

### P0-U1：PageManager 页面/背板合成契约
- 文件：`tests/test_page_manager.js`
- 覆盖：背板完整页面矩形、活动页/背板/后台页 z-order、切换活动标签后 z-order、页面和背板圆角同步。
- 结果：PASS，333 个测试通过。

### P0-E2：只读视图栈诊断契约（先红后实现）
- 测试要求 `ui.window_bounds` 返回 tab-bar、page-backdrop、page 的有序快照，并证明重复读取不改变 children 顺序。
- 第一次运行：FAIL，333 tests 中 332 PASS / 1 FAIL；唯一失败为 `snapshot.viewStack` 是 undefined。
- 随后增加 `visible` 断言，再次先红，证明旧快照也缺少原生 View 可见状态。
- 根据 Electron 45 `View.getVisible()` 类型定义实现可见性读取。
- 测试提交：`8aec2ed`、`d27c540`。

### P0-E1：真实窗口像素边界 E2E
- 文件：`e2e/compositing_ws.cjs`、`e2e/_compositing_pixels.py`。
- fixture 在网页 viewport 顶部绘制 12px 洋红标记；检查页面顶部标记存在，并且其上方 8px Chrome gap 不含该标记。
- 依赖安装在独立临时虚拟环境：`/tmp/bface-compositing-venv`，含 pyobjc-framework-Quartz、numpy、Pillow；未修改系统 Python 或项目依赖。
- 初始测试发现两个测试测量缺陷：
  1. `ui.new_tab` 默认不显示新标签，原测试却把后台标签当成前台画面。
  2. 全屏 avfoundation 录制后按矩形裁切会受到其他桌面窗口遮挡，造成采样目标不是 BFace 窗口；且只检查 gap 无标记会允许“页面标记根本没采到”的假 PASS。
- 修正：显式调用 `ui.set_active_tab` 和 `ui.window({visible:true, focus:true})`；改用 Quartz `CGWindowListCreateImage` 按目标 PID 的 Window ID 捕获独立窗口；分析器同时要求页面标记可见和 gap 标记缺失。
- 颜色阈值按实际 Quartz 输出校准：CSS magenta 在截图中变为约 RGB(234,51,247)，不再错误要求绿色通道低于 35。
- 运行命令：
  `AIB_PYTHON=/tmp/bface-compositing-venv/bin/python PATH=/opt/homebrew/bin:$PATH node e2e/compositing_ws.cjs`
- 连续三轮运行结果：每轮 PASS 33 / FAIL 0。
- 三轮、三个状态（initial/navigation/resize）均满足：
  - Quartz 捕获指定 BFace Window ID 成功；
  - 图像 backing scale 正确（初始/导航 2560×1600，缩放后 2360×1640）；
  - 页面标记比例 1.0（采样区域内完整可见）；
  - Chrome gap 标记比例 0；
  - 页面内容未泄漏到页面上方 8px Chrome gap。
- 重要限制：这是初始、导航后、缩放后的稳定态窗口像素验证；不代表已覆盖所有异步转换帧或复现了用户原始截图异常。

### P0-E2：只读视图栈诊断实现
- 位置：`src/main/page_manager.js:windowBounds()`
- 提交：`f126412 feat(diagnostics): expose read-only native view stack`
- 新增字段：`activeTab`、`viewStack[]`（role/index/tabId/bounds/visible/frameRadius）。
- 只遍历当前 contentView.children；按对象身份识别 page/backdrop，按 tab_bar.html 文档 URL 识别头部。
- 不执行 attach/raise/invalidate，不输出网页 URL。
- E2E：初始、导航、缩放三个状态的视图栈诊断 21/21 PASS。

### P0-E3：修正既有布局 E2E 的过期断言
- 原 `e2e/layout_ws.cjs` 首次结果：PASS 19 / FAIL 6。
- 失败证据：测试硬编码 tabBarHeight=74、页面占满内容宽度；实际产品配置为头部 86px，页面卡片四周各留 8px 外缝。
- 判定：过期测试假设，不是生产布局错误。
- 修正：测试从 `config.tabBarHeight` 和 `PANEL_GAP` 读取当前契约，不修改生产布局。
- 结果：PASS 25 / FAIL 0，包含窗口 800×600、1100×900、900×700 缩放和导航稳定性。

### 阶段 0 综合回归
- 命令：`PATH=/opt/homebrew/bin:$PATH node node_modules/vitest/vitest.mjs run tests/test_page_manager.js tests/test_page_manager_contract.js --reporter=dot`
- 结果：2 个文件、339 个测试 PASS。
- 命令：`PATH=/opt/homebrew/bin:$PATH node e2e/layout_ws.cjs`
- 结果：PASS 25 / FAIL 0。
- 命令：`AIB_PYTHON=/tmp/bface-compositing-venv/bin/python PATH=/opt/homebrew/bin:$PATH node e2e/compositing_ws.cjs`
- 结果：连续 3 轮，每轮 PASS 33 / FAIL 0。
- 生产渲染代码只增加只读诊断字段；阶段 0 没有修改布局、z-order、背景色、背景导航、Renderer CSS 或 surface 生命周期。

### 当前结论
- 已证明：当前产品布局几何、视图栈、圆角，以及三个稳定状态下的页面/Chrome 像素边界符合测试契约。
- 尚未证明：用户原始截图中的异常像素来自哪个视图/生命周期；该异常尚未复现。
- 禁止结论：不能因为当前稳定态像素测试通过，就宣布原始问题已修复。
- 下一阶段应针对背景表面更新机制，先建立调用/导航/像素契约，再验证固定文档内更新等方案；保留已有 Electron 45 背板证据。

### Git 提交
- [x] 项目规划与治理规则（`fadf060`）。
- [x] P0 页面/背板几何、z-order、圆角测试（`8aec2ed`）。
- [x] P0 可见性契约测试（`d27c540`）。
- [x] P0 只读视图栈诊断实现（`f126412`）。
- [x] P0 诊断结果记录（`fb31be5`）。
- [x] 过期布局 E2E 断言修正（`5d0dbe6`）。
- [x] P0 像素 E2E 的 Quartz 窗口捕获与可靠性修正（`17157db`）。
- [ ] 阶段 1：背景表面职责与主题更新。
- [ ] 阶段 2：头部与页面原生边界契约。
- [ ] 阶段 3：状态转换和真实像素回归。
- [ ] 阶段 4：清理与最终验收。

## 阶段 1：背景表面职责与主题更新（进行中）

### P1-U1：Page Backdrop 主题更新契约（测试先行）
- 新增 3 个用例：相同颜色严格 no-op；不同颜色更新固定文档 CSS 而不导航；背板创建前收到的颜色在挂载时生效。
- 首次运行按预期变红：336 个测试中 334 PASS / 2 FAIL。
- 失败 1：相同颜色仍调用 `setBackgroundColor`，证明缺少幂等短路。
- 失败 2：不同颜色仍调用 `webContents.loadURL(data:...)`，且没有调用 `executeJavaScript`，证明主题色更新仍与文档导航耦合。
- 第 3 个缓存颜色用例 PASS，说明无视图时缓存主题色的现有行为已成立。
- 生产代码尚未修改；下一步仅实现相同颜色 no-op 与固定文档内 CSS 更新，然后重跑单测和真实窗口主题切换像素验收。

### P1-U2：背景文档更新 helper 测试（测试先行）
- 新增 `tests/test_background_surface.js`，要求固定文档颜色更新通过 `executeJavaScript`，不导航；颜色以 JSON 字符串字面量安全注入；同步异常和异步 renderer rejection 均受控。
- 首次运行按预期失败：helper 模块尚不存在；同时 P1-U1 两项仍按预期失败。
- 计划采用一个共享的小 helper，供 Page Backdrop 与 Chrome base 共用同一份固定文档 CSS 更新逻辑，避免两套实现漂移。

### P1-U1 / P1-U2：固定背景文档更新实现
- 新增 `src/shared/background_surface.js`：对已有、未销毁的 WebContents 执行安全序列化的 CSS 更新，同时更新 `document.documentElement` 与 `document.body`；捕获同步异常并消费异步 rejection。
- `PageManager.setBackdropBackground()`：相同颜色严格 no-op；不同颜色更新原生 fallback 色和既有文档 CSS；不再对 Page Backdrop 调用 `loadURL(data:...)`。
- `syncChromeBaseColor()`：保留 `ensureChromeBase()` 的首次 data URL 加载；后续颜色变化改为更新同一个主窗口 WebContents 文档，不再重新导航。
- 测试：`tests/test_background_surface.js` 3 PASS；`tests/test_page_manager.js` 336 PASS；`tests/test_page_manager_contract.js` 6 PASS；`tests/test_imports.js` 120 PASS；合计 465 PASS。
- 真实 Electron 回归：`e2e/layout_ws.cjs` 25/25；`e2e/compositing_ws.cjs` 33/33；P0 稳定态像素边界无回归。
- P1-E1 尚未验收：当前测试环境无法可靠地通过受支持的 UI 自动化触发 tab-bar 的主题按钮；尝试的坐标注入未能证明点击生效，已撤销该实验，不加入测试专用 IPC，也不声称真实主题切换已通过。下一步需用可靠的 UI 交互或手动确认完成 light → dark → light 的真实窗口像素验收。

### P1 实现提交
- 测试先行提交：`361e12f test(rendering): define backdrop theme update contract`；`be80768 test(rendering): specify fixed background document updates`。
- 实现提交：`19dd316 fix(rendering): update background surfaces without navigation`。
- 该提交只改变背景颜色更新机制；未删除任何背景 WebContentsView，未改变页面/头部 bounds、z-order、圆角或布局公式。

### P1-E1：真实窗口手动主题切换观察（2026-12-22 11:47–11:50 +0800）
- 用户在独立源码测试窗口手动切换了一次主题；用户反馈界面正常，未复现此前异常。
- 保持窗口 PID `82090` 运行，未关闭、未重启。独立数据目录 `~/.bface-rendering-test`，WebSocket `127.0.0.1:19223`。
- 真实窗口截图采集：1280×800 logical / 2560×1600 physical。切换后画面无异常残影；Chrome gap（x=20..1260, y=86..94）像素 39,680 个全部为 RGB(249,244,240)，标准差为 0，证明该区域当前帧是纯色，没有页面内容泄漏。
- 公开只读接口检查：窗口仍可见；页面区域几何为 x=8,y=94,w=1264,h=698；Page Backdrop 存在、attached=true、z-order index=5、frameRadius=12；活动页 ready。未修改标签/页面状态。
- 日志检查：未发现 error/uncaught/render_crash/gpu_crash/nav 类记录；只有 macOS 输入法/辅助服务启动信息。进程持续运行，端口 19223 正常监听。
- 回归：背景 helper + PageManager + contract + imports 测试 465/465 PASS。
- 验收边界：已完成用户手动一次主题切换后的视觉/像素观察；由于没有切换前基线截图，也尚未观察反向切换，完整 light→dark→light 双向像素验收仍未闭环。继续保持窗口打开，待用户再切换一次后采集反向状态。

### P1-E1：反向主题切换像素验收（2026-12-22）
- 用户确认再次点击主题按钮；在未关闭/未重启窗口的情况下采集第二次截图。
- 同一 Chrome gap 区域从上次主题的 RGB(249,244,240) 变为 RGB(28,24,26)，39,680 个物理像素全部一致、标准差为 0。证明主题颜色更新已在同一运行窗口真实生效，而非只观察到静态颜色。
- 页面顶部内容区域保持页面自身内容（像素非纯色）；页面左右外沿仍为背景色 RGB(28,24,26)，仅极少数抗锯齿像素有亚 1/255 的微小差异。
- 窗口仍为 PID `82090`，WebSocket 19223 仍监听；未重启、未关闭。未发现 error/uncaught/render_crash/gpu_crash/nav 类日志。
- 与前一次用户主题切换后的采样对照，Chrome gap 颜色确实发生反向变化；P1-E1 的双向真实窗口主题像素验收通过。
- 注意：本验收证明主题切换时背景像素正确更新，不等于证明此前偶发渲染 bug 永不复发；仍需后续跨页面导航/多次主题切换观察。

### F-014：黑色页面角落灰白弧线定位（2026-12-22）
- 用户提供 64×62 像素角落截图；弧线形态与当前页面卡片左上角 12px 圆角边界一致。
- 在独立源码窗口 PID 82090 中分别观察 Doubao（tab 2）与 DeepSeek（tab 3）；Quartz 原生窗口截图均出现同类灰白点状弧线。
- 对同一个 DeepSeek tab 做同一时段双路截图：`ui.screenshot(source='cdp')` 不含弧线；`CGWindowListCreateImage` 原生窗口截图含弧线。由此将故障层定位在 Chromium 页面帧之后的 Electron/AppKit 原生视图合成，不是网站 DOM/CSS/canvas。
- `ui.window_bounds` 运行时证实 6 个 tab WebContentsView 全部 visible、同 bounds `{x:8,y:94,width:1264,height:698}`、各自 frameRadius=12；Page Backdrop 同样 bounds/radius，活动页在其上方。
- 静态代码发现 `newTab()` 将每个页面 WebContentsView 背景固定为 `#FFFFFF`，而暗色 Page Backdrop 使用 `#0F0F13`。与多层独立圆角 clip 组合，构成白色 matte/抗锯齿边缘的强嫌疑机制。
- 没有修改生产代码；没有关闭/重启独立测试窗口。完成后将活动 tab 恢复为 Doubao（tab 2）。
- 根因边界：原生合成层伪影已确认；每视图圆角裁剪与白色 backing 的具体因果贡献仍需 A/B 像素实验。下一步按 F-014 的测试矩阵测试，不直接改代码。

### P2-T1：黑/白/透明页面圆角像素基线（测试先行）
- 新增 `e2e/corner_compositing_probe.cjs`，连接现有独立测试实例，临时建立三个 fixture，恢复原活动 tab 并清理临时 tabs；不会关闭或重启独立窗口。
- 新增 `e2e/_corner_compositing_pixels.py`，按实际 view bounds、backing scale、frameRadius 计算圆角外沿采样环，并用窗口相邻表面颜色作为局部基准。
- 真实采样：黑页中心 [0,0,0]；白页中心 [255,255,255]；透明页中心 [255,255,255]。透明页当前依靠白色 backing 的语义得到确认。
- 黑页外沿 53 个采样点中 10 个异常，最大偏差 52；测试按设计 FAIL，证明能检出目标问题。白页和透明页边缘也存在相同方向的外沿差异，但因内容本身为白色而不明显。
- 生产代码未改；原独立窗口 PID 82090 / port 19223 仍保持运行。
### P2-A/B1：页面 backing matte 单变量实验
- 独立 worktree `/tmp/bface-corner-ab`，用户数据 `/tmp/bface-corner-ab-data`，端口 19224；原源码测试窗口 PID 82090 / 19223 持续运行。
- 唯一代码变量：`newTab()` 的 `view.setBackgroundColor('#FFFFFF')` 改为 `view.setBackgroundColor(this._backdropColor || '#FFFFFF')`；本实验暗色主题下为 `#0F0F13`。
- 结果：黑页 halo 10/53 → 0/53，最大外沿偏差 52 → 10；白页中心保持白色；透明页中心从白色变为 RGB(15,15,19)。
- 结论：白色 backing 是亮边的直接贡献因素；但单独改变 backing 会破坏透明页面的既有白底语义，因此拒绝作为最终修复。恢复原始生产实现，不合并此实验改动。
- 下一步 P2-A/B2：保持白色 backing 不变，只验证父级圆角裁剪能否消除边缘泄漏。
### P2-A/B2：单一原生父 View 裁剪实验（拒绝）
- 在 detached worktree 实现 `pageSurfaceHost: View`，Page Backdrop 与页面 WebContentsView 均作为其子视图；host radius=12，所有子视图 radius=0。
- 运行时视图树确认嵌套成功；但 Quartz 像素证据显示子 WebContentsView 没有被父 View 的圆角裁剪：黑页角落 53/53 采样点被黑色矩形覆盖，白/透明页 53/53 也被矩形覆盖。
- 结论：Electron 45 macOS 的通用 `View.setBorderRadius` 不会对子视图实施 masks-to-bounds；该方案不能用作页面裁剪容器，拒绝合并。
### P2-A/B3–B18：backing matte 与圆角生命周期实验总结（2026-12-22）
- B3：动态将不透明页面 backing 从白色改为主题 page surface，黑页亮边 0/53；透明页中心保持白色，但白色 backing 方角 53/53。生产代码未改。
- B4–B12：尝试透明 page view + 单一 Page Backdrop、父级裁剪、DOM surface/clip-path、导航后重设 radius 等。普通父 View 不裁子 WebContentsView；透明 backdrop 的 DOM/native backing 仍无法稳定复现页面自身白底的圆角。
- B13–B16：尝试 dom-ready/did-finish-load 后改色、同步/延迟重设 radius、detach/attach 后改色。方角仍在，说明不是简单漏调 radius 或 50ms 时序问题。
- B17：固定 dark/light/white 三个 backdrop + 透明 page view；463/463 单元测试通过，黑页亮边 0/53，但透明页白色 fallback 方角 53/53，未满足验收，不合并。
- B18：将 per-page backing 分类提前至 dom-ready，黑页仍 0/53，透明页仍 53/53 方角；不支持单靠提前事件解决。
- 所有实验仅在 detached worktree `/tmp/bface-corner-ab` 与端口 19224 进行，均已停止；没有修改主工作树生产代码。原用户测试窗口 PID 82090 / port 19223 持续运行，未关闭、未重启。
- 下一步改为最小化验证 native view wrapper replacement：复用同一个 WebContents，先 detach 旧 WebContentsView，再用 `new WebContentsView({webContents})` 创建新 wrapper，预设 backing 后 attach 并设圆角。先验收透明页圆角与黑页亮边，再验证 CDP/Network/Preload/事件订阅连续性；通过后才进入 PageManager 集成。

### P2-A/B19：重新验证首次挂载圆角生命周期（2026-12-22）
- 重跑既有独立 Electron fixture `wrapper-probe/pre-attach-probe.cjs`，5/5 场景通过，Quartz 像素指标全部为 0/61 污染，圆角外窗口背景正确；透明页中心白色 fallback 正确。
- 关键场景包括：WebContentsView 先创建并设置 backing、先加载再首次挂载；以及先挂载再加载。两者都通过。此前把动态 backing 改色与圆角破坏直接绑定的推断需要撤回。
- 仍未测试 detached 状态下页面加载完成后再修改 backing；也未复现真实 BFace 的偶发白线。下一步不继续扩大 wrapper replacement，而是做真实 PageManager 生命周期事件追踪，并补齐上述单变量 fixture。
- 用户测试窗口 PID 82090 / 端口 19223 未关闭；本轮只运行临时独立 fixture。


### P2-A/B20：正式 PageManager 代码路径审阅（2026-12-22）
- 确认正式页面 view 的 native backing 固定为白色；主题更新只修改 backdrop 与 BrowserWindow chrome 底色。页面 view 长期全部 attach，重叠占据同一内容区域，通过 raise 顺序切换；backdrop 位于后台 tab 上方、活动页下方。
- `applyPageBox()` 的调用顺序是 setFrameRadius → layoutAllViews；布局内又会为每个 view 设置 bounds 并检查 radius。`_attachView()` attach 后也检查 radius。半径缓存应避免同值重复设置，但多入口交错需要真实 trace 证据。
- 独立 fixture 的 5/5 通过与正式多层叠加结构并不等价。当前不改生产绘制行为；下一步以只读生命周期 trace 对齐真实截图，定位哪一层在角落露出，以及是否有 bounds/radius/z-order 短暂失配。
- 另补 detached-load 后换 backing 再首次 attach 的单变量测试。临时脚本写入仍被 Remote Arc Trusted Write Location 的审批边界拦截；用户已在聊天明确批准，但该路径仍要求在 Remote Arc 的具体授权卡片/安全请求中确认。没有尝试绕过该限制。


### P2-A/B21：从重复原生合成改为单一活动页面可见（2026-12-22）
- wrapper replacement 失败：移除旧 WebContentsView 后再将同一个 WebContents 传给新 wrapper，Electron 仍报告已 attached；强制 GC 也不释放。该方向停止。
- 纠正 F-019：独立 fixture 的页面 y 坐标漏算标题栏 22px，早先 0/61 结果采样在卡片外，作废；后续只使用正式 BFace 窗口几何和 Quartz 截图。
- 测试先行：把页面 radius 限制为 active=12/inactive=0 后，黑页仍 53/53 角落污染；证明后台矩形视图会从活动页圆角处露出。该方案拒绝。
- 加上 native visibility 约束后：活动页 visible=true/radius=12；后台页面仍 attached 但 visible=false/radius=0；Page Backdrop 仍 visible/radius=12。_raiseView() 负责切换，getVisible() 防止重复 setVisible。
- 像素结果：正式页面几何、2x Quartz 截图，黑页角落污染 0/53；白页和透明页中心保持纯白。页面 backing 仍是原来的白色，未修改透明 fallback。
- 隐藏页能力：后台 WebContents 的 timer 持续增长，document.visibilityState 保持 visible；ui.screenshot 自动档和 surface 档都能拿到隐藏页面自己的正确像素。
- 当前 main 代码验证：PageManager/contract/imports 462/462；corner compositing PASS；shot_ws 31/31；compositing_ws 33/33。
- 提交顺序：先测试 4a5fb44，补充隐藏截图契约 f4b1621，再实现 d20b28e。没有提交 AGENTS.md。
- 原用户测试窗口 PID 82090 / port 19223 未关闭、未重启；当前新源码验收实例 PID 61637 / port 19228 保持运行。后续真实网站观察应在新源码实例进行。
- 仍待完成：在真实 Doubao/DeepSeek 等黑色页面上重复切 tab、导航、主题切换、窗口 resize/全屏，并持续观察角落像素；重点确认没有白线复发，也没有页面可见性、视频/音频、下载、弹窗或后台截图回归。


### P2-A/B22：真实网站切换 soak（2026-12-22）
- 新源码实例 PID 61637 / port 19228 打开真实 Doubao chat 页面与 DeepSeek sign-in 页面；没有使用或修改原窗口登录资料。
- 两站交替切换 10 轮；每轮 Quartz 原生窗口角落采样 0/53 污染、最大偏差 0；active/inactive visibility/radius 不变量全部正确。
- 后台 Doubao 在 DeepSeek 活动时自动截图选择 surface，成功得到 132308 bytes。
- 原窗口 PID 82090 / 19223 仍在运行；临时 tabs 已清理；新源码实例 PID 61637 / 19228 留给用户观察。
- 真实站点第一轮 soak 通过；剩余验证是已登录内容、用户手动主题双向切换，以及更长时间/resize/全屏交叉观察。
