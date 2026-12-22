# 执行记录 — 后台页面运行与执行宿主架构评估

## 2026-12-22 环境与基线

- 代码库：/Users/Zhuanz/Documents/trae_projects/ai-browser
- 分支：main；HEAD 相对 origin/main 超前 53 个提交；本轮不 push。
- 环境：macOS 27.3 / Apple M4 / 24 GB RAM；Electron 45.5.0；BFace 3.5.1。
- 测试时接 AC 电源；系统负载约 2.79 / 3.40 / 3.10。资源结果只作为同机短时代理数据，不换算真实瓦时。
- 用户未跟踪 AGENTS.md 未修改、未提交；现有 BFace 开发实例未关闭。
- 本轮没有修改生产代码。

### 基线测试

- PageManager / contract / imports：462/462 PASS。
- e2e/background_ws.cjs：40/40 PASS。
- e2e/shot_ws.cjs：31/31 PASS。
- e2e/compositing_ws.cjs：24/24 PASS；当前 Mac 缺少 Quartz / NumPy / Pillow，真实屏幕像素采集未完成，因此不算像素级验收。
- 既有测试已证明隐藏整个 BrowserWindow 时，DOM、点击、输入、滚动、上传、对话框、网络、导航和截图可以工作；这不能替代对单个后台标签页的独立验证。

## 2026-12-22 宿主矩阵初测

background_host_matrix_probe.cjs 全量运行一次：9 种配置、3 项失败，失败集中在 B detached View 的 CDP 截图和连续 surface freshness 超时。

- A attached + hidden View：JS、timer/rAF、Fetch/WebSocket、capturePage、CDP screenshot、鼠标键盘、Canvas/WebGL 均通过（本轮矩阵是在页面先加载并等待首帧后隐藏的条件下）。
- B detached View：DOM/JS、网络、capturePage 和输入通过；CDP screenshot 与连续 surface freshness 超时。不能作为可靠视觉宿主。
- C hidden BrowserWindow（直接使用它自己的 WebContents）：DOM、网络、截图、CDP、输入、Canvas/WebGL 通过。show:false 的窗口页面可能仍报告 visible 并持续 rAF；先 showInactive 再 hide，配合 setBackgroundThrottling(true) 才能进入低活动状态。
- D Offscreen Rendering：paint、capturePage、CDP、输入、Canvas/WebGL 通过；测试配置为 30 FPS，输出尺寸 640×480，与普通窗口的 1280×896 不同，必须处理 DPR / 坐标映射。
- E 屏幕外 Window：macOS 把请求的极端屏幕外坐标 clamp 到 x=-600；窗口仍 visible 且可能抢焦点，排除为默认方案。

矩阵只跑了一轮；尚未达到计划要求的每种方案至少三轮，也未完成 60 秒稳定资源采样。

## 2026-12-22 F：BaseWindow + WebContentsView 迁移压力测试

修正 background_host_reparent_stress.cjs 中的父子 View 迁移顺序、localStorage 同源断言、CDP 返回值层级、输入回读、阶段超时和进度日志。

正式压力脚本运行 3 轮，每轮 3 个页面、100 次切换：

- 100 次切换均完成；切换循环本身约 24–31 ms。
- WebContents ID、JS heap marker、localStorage、sessionStorage、Cookie、history.state、scrollY、表单值均保持。
- CDP Runtime session 在迁移前建立，迁移后仍可用。
- WebSocket 连接保持，迁移后仍能收到服务端消息。
- 隐藏宿主页面 capturePage 和 CDP screenshot 均得到非空图。
- 对隐藏宿主页面的 WebContents.sendInputEvent 键盘、CDP Input 键盘、鼠标点击均有页面侧事件回读。
- 输入期间 BrowserWindow.getFocusedWindow 仍指向前台主窗口；隐藏 BaseWindow 没有显示。
- 三轮均无状态/身份/导航/网络/输入/截图断言失败。

边界：后台 View 必须 setVisible(true) 才能可靠接收原生 sendInputEvent；隐藏宿主窗口仍保持 hidden。View setVisible(false) 时原生键盘输入没有落地。

## 2026-12-22 首帧 / rAF / 截图发现

### 现有 A：后台新标签页首次隐藏加载

通过复制并扩展 background_ws.cjs 的真实 BFace 集成流程测量：

- 新建后台标签页后等待 1.8 秒：document.visibilityState=visible，普通 timer 继续增长，但 requestAnimationFrame 仍为 0。
- 第一次 ui.screenshot 走 CDP，耗时约 1.67–1.69 秒；截图返回后 rAF 开始增长。
- 第二次截图改走 surface，耗时约 25 ms。
- 第二次测量中，首次截图后立即读取 rAF 已达到 73；再等待约 1.5 秒后达到 165。
- 该流程下 B1/B2/B3/B4 原有后台能力仍为 40/40 PASS。

结论：隐藏新标签页的首次渲染表面尚未初始化；第一次 CDP screenshot 看起来触发了首帧/Surface 初始化，后续进入快速 surface 路径。该结论已重复观察两次，但仍需在更多站点类型和并发条件下验证。

### A 的动态后台节流

同一 attached hidden View、先完成首帧后，切换 setBackgroundThrottling(true/false)：

- throttling=true：visibilityState=hidden，rAF 停止，timer 明显降频；Fetch/WebSocket 仍正常，capturePage 非空，鼠标/键盘输入仍能落地。
- throttling=false：visibilityState=visible，rAF 和 timer 恢复正常速度。
- true → false → true 连续切换，JS marker / localStorage 不丢失；visibilitychange 事件与状态变化一致。
- 因而 A 已有一个无需迁移 WebContents 的功耗控制手段：按页面任务状态动态节流。是否适合生产，需要先定义 Agent 正在执行、空闲、等待人工等状态语义。

### F 的首次渲染条件

- 从未在可见窗口完成首帧、直接在隐藏 BaseWindow 中加载的 WebContentsView：rAF 为 0，capturePage 报 Current display surface not available for capture。
- 先在可见主窗口完成渲染再迁移到隐藏 BaseWindow：独立测试中 rAF 可继续约 60 FPS。
- 因此 F 对首次 Surface 的依赖没有消失；迁移 100 次通过不等于冷启动后台页面能完整运行。
- 迁移压力脚本三轮中的后台 rAF 增量存在差异，需进一步厘清冷启动与首帧暖机条件，不能把 F 判为全能力通过。

## 当前判断（不是最终架构决策）

- 不支持把 F 直接替换 A：虽然迁移保留 WebContents / CDP / WebSocket / storage，并可隔离前台焦点，但首帧依赖和后台 View 可见性条件增加状态机复杂度。
- B detached 的视觉能力不稳定。
- E 不可靠。
- C 和 D 有能力，但各自的 WebContents / DPR / 资源 / 集成成本尚未完成全面评估。
- A 当前仍是最强基线。第一次 CDP 截图可能已经是现有的惰性 Surface warm-up；动态节流可能比新建第二宿主更简单。
- 目前不修改生产架构。

## 尚未完成

- [ ] A/B/C/D/E 每种方案至少三轮可重复矩阵测试。
- [ ] A 与 C/D 在相同负载下至少 60 秒 CPU / RAM / GPU / wakeups 采样；多后台页面数量扩展测试。
- [ ] Video / Audio / WebRTC、window.open、权限、下载、文件选择、IME / selection。
- [ ] renderer crash、宿主关闭、窗口 show/hide、显示器变化、恢复路径。
- [ ] 首次截图 warm-up 的更多页面类型、并发和失败边界。
- [ ] macOS 像素级合成采集；Windows/Linux 跨平台差异。
- [ ] 更新最终评分矩阵并给出是否需要单独 implementation plan 的结论。
## 2026-12-22 60 秒资源采样（C / D）

同一台 Mac、同一 Electron 版本、同一个本地 canvas + timer + rAF fixture；每种模式 3 个页面，5 秒预热后连续采样 60 秒。主 BrowserWindow 为空白，作为两种模式共同的 UI-host 基线；统计页面 renderer 与 GPU 进程。

- C：3 个隐藏 BrowserWindow 自有 WebContents，setBackgroundThrottling(false)。页面平均 rAF 60.1 FPS、timer 20.0 次/秒；renderer 汇总平均 CPU 1.948%、峰值 2.149%、RSS 324.0 MB、wakeups 240.7/s；GPU 平均 CPU 2.778%、RSS 77.8 MB、wakeups 138.1/s。
- D：3 个 Offscreen BrowserWindow，setFrameRate(30)。页面平均 rAF 30.05 FPS、timer 20.0 次/秒；renderer 汇总平均 CPU 1.081%、峰值 1.186%、RSS 257.9 MB、wakeups 124.5/s；GPU 平均 CPU 2.785%、RSS 101.2 MB、wakeups 164.6/s；每页 paint 约 1954–1958 帧/60 秒。
- D 相对 C：renderer CPU 约低 44.5%、renderer RSS 约低 20.4%、renderer wakeups 约低 48.3%；GPU CPU 基本相同，但 GPU RSS 约高 30%、GPU wakeups 约高 19%。
- 不能据此宣布 D 全面更省：D 的目标帧率是 30 FPS，C 是约 60 FPS，画面输出速率不同；D 的 GPU 内存和 wakeups 更高，且 DPR/输入坐标映射成本仍在。
- A 的 60 秒采样暂未得到有效数据：showInactive 测试窗口在当前桌面被遮挡时 rAF 为 0，不能代表 BFace 正常可见主窗口，因此该轮数据已作废，不纳入比较。要得到有效 A 数据，需要短时把独立测试窗口置于前台且不被遮挡。
