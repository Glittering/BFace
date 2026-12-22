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


## 2026-12-22 A 方案 120 秒真实集成稳定性测试（新增）

### 测试目标与验收标准

- 使用独立 BFace 进程、独立 user-data-dir、独立 WS 端口和本地 fixture；不连接用户登录目录，不关闭现有 BFace 实例。
- 让真实 BFace 主窗口保持前台可见 120 秒；同时创建多个标签页（PageManager 的 attached WebContentsView），按固定间隔轮换活动页，其他页面保持后台。
- 分别验证视频/音频播放、文件上传、真实下载落盘、JS timer/fetch/WebSocket、Canvas 2D/WebGL 绘制、Canvas 游戏循环；另将用户此前报告的 4399 游戏页面作为外部真实站点探针，单独报告其加载与运行情况，不把网络/站点自身故障算成 A 宿主失败。
- 每 10 秒读取所有页面侧计数器与状态；每 5 秒采样 Electron 进程组 CPU/RSS；记录 tab 切换耗时、页面 visibility、媒体 currentTime、JS tick、rAF、Canvas 帧数、游戏得分、上传回执、下载文件字节数。
- 验收：120 秒期间主窗口不意外隐藏/关闭；所有本地页面保持可访问；上传内容回读一致；下载完整落盘；媒体 currentTime 持续推进且音频未静音；JS/网络/Canvas/游戏任务在页面处于后台时持续推进（若被 Chromium visibility/throttle 策略暂停，必须如实记录并作为能力限制，不通过改生产配置掩盖）；切换页不丢页面状态、不导致 WS 断连、不抢焦点；进程无 crash，资源采样连续。
- 外部 4399 页若无法运行，记录具体页面状态、控制台/DOM/画布线索，不影响本地 fixture 的确定性验收。

本轮是 A 的集成压力测试，不修改生产代码；若发现问题，先区分 Chromium 后台策略、BFace PageManager 设置、媒体策略和站点限制，再决定是否建立修复计划。

## A 方案：120 秒多页面真实集成压力测试结果

### 测试构成

- 新增 e2e/background_host_a_stability.cjs：独立 BFace 3.5.1 进程、独立 user-data-dir、独立 WS 端口、本地媒体/上传/下载/JS/Canvas/游戏 fixture；主 BrowserWindow 置前台，多个 WebContentsView 页面按约 8 秒间隔轮换活动页。
- 真实 120 秒阶段采样 12 次；前台焦点 12/12 次均为 true；完成 15 次活动页切换。
- 本地 fixture 六类页面：视频+音轨、文件上传、文件下载、JS timer/Fetch/WebSocket、Canvas 2D+WebGL、Canvas 游戏循环。
- 4399 外层页也加载成功，实际游戏 iframe 为跨进程 frame；独立 frame_ref 探针持续观察 60 秒，仍显示“游戏载入中...”，无 Canvas。页面提示游戏文件约 190.08MB。直接把 iframe URL 当顶层页打开会得到站点自己的 page err，所以不能把直接导航失败算作 A 架构失败。

### 通过项

- 视频循环播放 120 秒阶段持续推进；通过真实页面点击启动音轨后，后台期间保持 paused=false、muted=false。
- 上传通过 BFace 的文件上传动作完成，服务端收到 114,688 字节，文件名/长度/内容校验全部一致。
- 下载通过页面链接触发，下载目录真实落盘 262,144 字节，与预期大小一致。
- JS timer 约 20 次/秒持续增长；Fetch 与 WebSocket 计数在整个阶段持续增长，未观察到页面侧错误。
- Canvas 2D、WebGL 上下文、Canvas 游戏循环与游戏状态均持续推进；游戏分数和移动计数发生变化。
- 首次截图 6/6 非空；活动页切换 15/15 成功；主窗口整个采样阶段可见且保持系统前台焦点。

### 资源数据（包含 4399 外层页及测试页面，不是纯六页基线）

- Electron 进程组约 20 个进程，其中约 15 个 Renderer、1 个 GPU process。
- CPU 采样平均约 28.7%，峰值约 53.1%。
- 进程组 RSS 平均约 2,484 MB，峰值约 2,527 MB。
- 4399 页面包含多个 iframe/广告/嵌入对象，且真实游戏 iframe 长时间停在加载态；这组资源数不能直接归因于 A 的六个本地后台页面。后续如需比较架构功耗，必须另做仅本地六页的干净基线。

### 需要保留的关键限制 / 未决问题

- 六个本地页面的 document.visibilityState 均报告 visible，JS timer 稳定；但 Canvas/Game 的 rAF 采样并非稳定 60 FPS。两分钟内 Canvas 帧数从 59 增至 2,603，游戏帧数从 43 增至 2,590（总平均约 21 FPS）；分段 10 秒增量从约 12 帧到 616 帧不等。
- 这说明 setBackgroundThrottling(false) + visibilityState=visible 不能单独证明隐藏 View 获得稳定的完整帧率。可能涉及多 View 叠放后的 occlusion / compositor BeginFrame 调度，也可能受到本轮同源 fixture 的 renderer 调度影响；目前证据不足以把原因定死。
- 因此 A 对媒体、JS、网络、文件 IO 和多页切换的 120 秒稳定性已获得较强正面证据；对需要稳定高帧率的后台 Canvas/游戏任务，只能判为“能运行但帧率稳定性未验收”，不能宣称 60 FPS 全程稳定。
- 4399 的真实游戏本体在 60 秒 frame_ref 探针中仍未离开加载提示，属于站点/资源加载问题；它不能作为 A 宿主成功或失败的有效判据。确定性 Canvas 游戏 fixture 已通过。

### 决策

- 未修改任何生产代码。
- 不据此替换 A，也不据此否定 A。A 仍是一般后台网页任务的强基线；但后台图形任务是当前最重要的未决能力，需要与 C（独立隐藏 BrowserWindow）/D（Offscreen）在相同多页负载下对照。
- 下一步优先：1) 六页不同 origin 的本地干净基线，排除同源 renderer 调度混淆；2) 单个/多个后台 Canvas 页在非 Canvas 活动页前景时的 rAF 分段采样；3) C/D 同负载对照；4) 再做音视频/权限/弹窗/下载等边界矩阵。仍不改生产架构。


## A 方案不同 origin 干净基线 + A/C 后台 rAF 对照

### A：六页不同 origin 的 120 秒干净基线

- 将 media/upload/download/js/canvas/game 六个 fixture 分别放到 media.localhost、upload.localhost、download.localhost、js.localhost、canvas.localhost、game.localhost，避免六页共用同一 origin。
- 120 秒：24/24 检查通过；前台焦点 12/12；15 次标签切换全部成功。
- 页面功能：视频/音轨持续播放；上传 114,688 字节且服务端内容校验一致；下载 262,144 字节真实落盘；JS timer 约 20Hz、Fetch、WebSocket 持续推进；Canvas 2D/WebGL 与本地游戏循环持续推进。
- 实际 PageManager 活动页切换调用耗时 2–9ms；测试为保持前台而额外执行的系统窗口提升耗时约 0.43–0.47 秒，不应混入标签切换延迟。
- 资源：15 个进程、约 11 个 Renderer、1 个 GPU process；CPU 平均约 22.2%、峰值 52.5%；进程组 RSS 平均约 1,686 MB、峰值约 1,701 MB。该数据是六页本地 fixture + BFace UI host 的干净基线。

### A：前台静态页 / 前台 Canvas 页两阶段隔离探针

- 新增 e2e/background_host_a_raf_occlusion_probe.cjs。三个页面使用不同 origin；一个 BFace 前台页，两个隐藏 attached WebContentsView 分别运行 Canvas 和游戏 rAF。窗口全程保持 focused=true。
- 前台静态页阶段 30 秒：两个后台 Canvas/Game rAF 都约 3.83 FPS；静态页 timer 约 20.03Hz。
- 前台 Canvas 页阶段 30 秒：前台 Canvas 与另一个后台游戏页 rAF 都约 64.23 FPS；timer 仍约 20.07Hz。
- 结合 120 秒六页测试：后台页 document.visibilityState 仍报告 visible，但 rAF 会随前台 View 的渲染负载大幅变化。不同 origin、稳定窗口焦点后仍可复现，不能再归因于同源 renderer 或窗口被遮挡在其他应用后面。
- 这强烈提示 A 的多层 attached View 在前台静态内容时，后台 View 的 BeginFrame/compositor 更新受到抑制；当前只记录为实测相关性，内部 Chromium 根因仍需进一步确认。

### C：独立隐藏 BrowserWindow 的同条件 rAF 对照

- 新增 e2e/background_host_c_raf_occlusion_probe.cjs。一个可见前台 BrowserWindow，两个独立 show:false 的隐藏 BrowserWindow；每个 WebContents 均 setBackgroundThrottling(false)，分别运行 Canvas/Game。
- 两个隐藏窗口 capturePage 均非空；页面 visibilityState 均为 visible。
- 前台静态页阶段 30 秒：两个隐藏窗口 rAF 均约 60.47 FPS。
- 前台 Canvas 页阶段 30 秒：两个隐藏窗口 rAF 均约 60.33 FPS。
- 因此 C 在这个受控场景中不依赖前台页面是否持续绘制，后台 rAF 保持约 60 FPS；与 A 的 3.83 FPS 静态前台结果形成明确差异。

### 当前架构判断更新

- A：媒体、文件 IO、JS、网络和快速标签切换稳定；但如果前台页面静态，后台图形任务的 rAF 可能掉到约 4 FPS，不能满足“后台游戏持续高帧率”的强要求。
- C：在受控双后台 Canvas/Game 场景下，后台 rAF 稳定约 60 FPS；是图形密集后台任务的更强候选，但尚未做同等六页完整功能矩阵、资源对照和窗口生命周期压力测试。
- 这不是最终替换决定。下一步对 D Offscreen 做同样的静态前台/Canvas 前台 rAF 对照，再用相同六页负载比较 A/C/D 的 CPU、RSS、GPU、输入/截图/媒体/上传下载与复杂度。
- 生产代码仍未修改。


### D：Offscreen Rendering 的同条件 rAF 对照

- 新增 e2e/background_host_d_raf_occlusion_probe.cjs。一个可见前台 BrowserWindow，两个独立 show:false 的 offscreen BrowserWindow；offscreen WebContents 设置 setFrameRate(30)，监听 paint 事件并读取页面 rAF。
- 两个隐藏 offscreen 页面 capturePage 均非空；visibilityState 均为 visible；paint 事件与页面 rAF 计数一致。
- 前台静态页阶段 30 秒：Canvas/Game 页面 rAF 和 paint 均约 30.03 FPS；timer 约 20.03Hz。
- 前台 Canvas 页阶段 30 秒：后台 Canvas/Game 页面 rAF 和 paint 均约 30.10 FPS。
- D 在该受控场景中稳定输出 30 FPS，不依赖前台页面是否绘制；帧率低于 C，但调度稳定且可以限制输出速率。

### A/C/D 受控图形后台任务结论

- A：前台静态页约 3.8 FPS，前台 Canvas 页约 64 FPS；后台帧率随前台内容变化，存在明显不可预测性。
- C：两种前台状态下均约 60 FPS；适合要求高帧率、低帧延迟的后台图形任务。
- D：两种前台状态下均约 30 FPS；适合允许 30 FPS、希望限制渲染频率的后台任务。
- 这三组是相同 fixture、相同机器、相同 30 秒阶段的受控 rAF 对照；它们还不是完整六页功能和资源对照。此前 C/D 的 60 秒资源样本仍需与 A 的六页干净基线统一负载后再做最终比较。

## C：独立隐藏 BrowserWindow 六页完整矩阵（三轮完成）

测试计划：c-plan.md
测试结果：c-results.md
脚本：e2e/background_host_c_full_matrix.cjs
补充探针：e2e/background_host_c_input_probe.cjs、e2e/background_host_c_embed_probe.cjs
三轮原始报告：evidence/C/run-1.json、run-2.json、run-3.json

### 三轮 120 秒结果

- 三轮完整 120 秒六页负载全部通过：25/25、27/27、27/27；失败均为 0。
- 每轮均创建六个不同 origin 的隐藏 BrowserWindow：媒体、上传、下载、JS/Fetch/WebSocket、Canvas 2D/WebGL、Canvas 游戏；另有一个可见前台宿主窗口。
- 两种前台状态（静态页、Canvas 动画页）下，后台 Canvas/Game 三轮均稳定约 60 FPS。
- 后台 timer 约 20 Hz，Fetch/WebSocket 各约 4 次/秒；120 秒持续推进。
- 后台视频累计播放约 118.8–119.0 秒；真实输入事件解除静音后保持 muted=false。
- 上传 77,824 字节，服务端内容校验一致；下载 262,144 字节，真实落盘。
- 隐藏窗口鼠标/键盘输入回读成功；截图六页均非空；window.open 能创建隐藏弹窗。
- 主窗口隐藏再恢复、单窗口关闭重建均通过。
- 两轮执行 Renderer 强制崩溃：均收到 render-process-gone；重建单页后 Fetch/WebSocket 恢复，其他后台页持续运行。
- 三轮平均 CPU 约 55.04%，峰值最高 65.7%；平均进程组 RSS 约 1,688 MB，峰值最高约 1,716 MB；进程约 25（7 Renderer、3 GPU）。
- 与 A 六页基线相比，RSS 接近，但 C CPU 更高、进程和 GPU process 更多。A 基线约 22.2% CPU，但后台图形帧率仅约 21 FPS；因此不是等帧率能效对照，不能简单判定单位帧能耗。

### C 的产品集成阻碍（关键发现）

- background_host_c_embed_probe.cjs 验证：尝试把隐藏 BrowserWindow 的主 webContents 包装成 WebContentsView 并挂入主窗口，Electron 45.5.0 抛错：options.webContents is already attached to a window。
- 这意味着 C 的独立 BrowserWindow 页面不能直接搬进当前 BFace 主窗口。若坚持单一可见圆角窗口，必须另行设计显示层（例如独立内容窗口覆盖主 UI、隐藏 BrowserWindow 内部放置可迁移 WebContentsView，或 Offscreen），不能直接把 C 当成 A 的替代品。
- 隐藏 BrowserWindow 的页面仍报告 document.visibilityState=visible；这有利于 rAF，但网页会认为自己处于前台。
- 权限请求回调、原生文件选择对话框、真实网站兼容性、独立 session 隔离、IME/剪贴板/拖放、显示器变化和窗口缩放/全屏仍未验收。

### 决策

C 的后台执行与图形渲染能力已获得三轮稳定性证据；但单窗口产品集成边界未解决，且 CPU 成本较高。保留 C 为后台高帧率渲染候选，不替换 A，不修改生产代码。下一步先评估 C 的显示层集成是否能满足单一圆角主窗口约束，再决定是否投入实现。

## C 低功耗可行性评估

新增报告：c-power-evaluation.md
新增实验脚本：e2e/background_host_c_throttle_probe.cjs、e2e/background_host_c_throttle_hide_timer_probe.cjs
原始数据：evidence/C-throttle/

- C 的 show:false + backgroundThrottling:true，后台 rAF 仍约 60–63 FPS；50ms timer 约 5.3Hz，不能有效限制图形帧。
- C 的 showInactive() 后 hide() + backgroundThrottling:true，后台 rAF 约 0 FPS，50ms timer 约 1Hz；低功耗档过度节流。
- 因此当前 C 没有满足 20–30 FPS 且保留合理 JS timer 的原生中间档证据。改为 Offscreen + setFrameRate 属于 D 类架构，会扩大复杂度。
- 按用户目标调整方向：C 不再作为默认宿主；保留 A 单窗口多 WebContentsView，下一阶段先验证 A 的动态调度/Agent 激活恢复，不直接修改生产代码。

## 下一阶段：回到 A，验证动态后台调度

计划：a-adaptive-scheduling-plan.md

按用户最新目标，不再追求后台页面持续 60 FPS。保留单一主窗口 + 多 WebContentsView；前台页面保持 60 FPS，后台允许降频，但普通 JS/网络/WebSocket 不应整体停止；Agent 需要操作时恢复目标页面的活动状态。计划先验证当前隐藏策略、backgroundThrottling、下层可见 View 与 z-order、Agent 激活恢复，再决定是否实现。当前仍未修改生产代码。

## 2026-12-22 A 动态后台调度短时试跑

新增测试脚本：`e2e/background_host_a_adaptive_probe.cjs`
试跑结果：`a-adaptive-scheduling-results.md`
原始 JSON：`evidence/A-adaptive/`

- 对照当前 hidden、后台 `backgroundThrottling=true`、后台 View `setVisible(true)` 且位于 backdrop 下方三种模式。
- hidden：静态前台时后台 Game 约 2.3 FPS，Canvas 前台时约 60 FPS；50ms timer 约 20Hz，Fetch/WebSocket 持续；Agent 激活截图约 57ms、输入回读约 2ms。
- underlay：后台 Game 在静态前台下也约 60 FPS，CPU pilot 平均约 34.3%；没有得到 20–30 FPS 中间档，作为省电策略排除。View 顺序检查通过，但主窗口 `capturePage()` 返回 0 字节，真实屏幕像素和鼠标 hit-test 尚未验收。
- throttled：后台 rAF 停止；50ms/250ms timer 与 500ms Fetch 都降到约 1Hz，WebSocket 消息仍持续。不能作为通用默认策略。
- Agent 按需激活：三种模式短时测得首张页面截图约 41–57ms、输入回读约 1–2ms。
- 曾启动 3×120 秒 hidden 长测；约一分钟后测试窗口失去 macOS 前台焦点。为避免反复抢用户焦点，停止该轮，未计入通过。故长时验收仍未完成。
- 当前决策：保留 A hidden 默认；排除 underlay 和全局 backgroundThrottling=true；保留 Agent 按需激活方向。无生产代码修改。

## 2026-12-22 A Agent 视觉渲染专项试跑

计划：`a-agent-visual-render-plan.md`
结果：`a-agent-visual-render-results.md`
测试脚本：`e2e/background_host_a_agent_visual_probe.cjs`
原始 JSON：`evidence/A-agent-visual/`

- hidden 状态下，Canvas rAF 约 2.5 FPS；但视频 `requestVideoFrameCallback` 约 31 FPS，播放时间推进，6/6 次截图 hash 变化。视频不会像 Canvas 一样随 hidden 一起停帧。
- offscreen 320×180：Canvas rAF 与视频帧回调均为 0；视频时间仍推进，但 `capturePage()` 报 `Current display surface not available for capture`，不满足 Agent 视觉操作。
- underlay：Canvas 约 62–64 FPS，视频约 31 FPS；CDP `Input.insertText` 对被遮挡页面成功，活动页 WebContents 截图 hash 前后相同。真实屏幕像素与鼠标 hit-test 仍未完成。
- hidden View 设置 bounds=320×180 后，页面 viewport 仍是 1000×760；underlay visible 时 viewport 才变成 320×180，截图像素也随之下降。
- underlay 不同 View 尺寸 CPU pilot 均约 12%（full/640/320 分别约 12.2/12.6/12.1%），没有随尺寸下降的趋势。低源分辨率 320×180 探索样本焦点中途变化，不用于资源比较；目前不能证明缩小或降源分辨率有明显节能收益。
- 决策：offscreen 排除；underlay 不作为默认后台策略；hidden 继续作为普通后台默认。视频是否播放应独立考虑，hidden 不会自动暂停视频解码。Agent 低分辨率优化不能只改 View bounds，必须考虑实际 Canvas backing store、视频源解码分辨率和帧率。
- 本轮仅 pilot，无生产代码修改；长时重复、Quartz 最终像素和真实鼠标 hit-test 仍是后续验收项。
## 2026-12-22 最终系统级遮挡/鼠标命中验证（环境阻断）

测试脚本：`e2e/background_host_a_underlay_real_pixel_hittest.cjs`
原始结果：`evidence/A-agent-visual/underlay-real-pixel-hit-test-1797946919911.json`

- Native View child 顺序确认是 `[underlay, foreground]`，被遮挡页 rAF 继续增长，CDP Runtime.evaluate 对 underlay 成功。
- 但独立 Electron 测试窗口未能成为 macOS frontmost（测试前后 `win.isFocused() === false`，frontmost PID 指向其他应用）。
- 因测试窗口不在前台，桌面截图采样得到的是其他窗口/桌面颜色，不是测试窗口像素；OS 级点击也未能发送成功，两个按钮计数均为 0。
- 因此真实桌面像素遮挡与鼠标 hit-test **没有得到有效结论**，不能将其标记为通过，也不能据此判断 underlay 有穿透问题。
- 决策：不采用 underlay 作为默认策略；继续保持已验证的 A hidden 后台模式。原因不是这次测试证明 underlay 有缺陷，而是它尚未通过最后的系统级验收，且此前资源试跑显示 underlay 成本较高。生产代码不变。