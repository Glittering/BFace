# 2026-12-25 背景稳定性与能效压测

## 目标

在 `e3c99dc`（per-tab 后台节流 + focus-emulation 收回）上再做一轮长时压测，验证：

1. CPU/内存是否合理、稳定，能效是否足够高；
2. 隐藏 tab 不追求高帧率，但 JS、WebSocket、视频等后台工作不能停、不能断；
3. 发现问题时从根因修复并重测，直到能效与稳定性通过；
4. 通过后打包、本机安装，并完成全平台发布（若凭据/签名等外部条件阻塞，明确记录证据与剩余手工步骤）。

约束：不关闭/修改用户正在使用中的 BFace；只用隔离端口（9371/9372）、隔离 userData（`/tmp` 下的 clone）做破坏性压测。所有结论与证据落盘。

## 压测页面矩阵

- 真实重页 10 个：token-plan、qwen-home、aliyun-home、console-home、ecs、bailian、oss、rds、vpc、ram（与上轮同矩阵，使用隔离 profile 里的已有登录态）。
- 受控稳定性页（本地 HTTP + WebSocket，不依赖外网）：`<video muted autoplay loop>` 播放真实 h264/aac 片段（`docs/marketing/demo_vertical.mp4`，46.2s，1080x1920），`setInterval(50ms)` 心跳，`requestAnimationFrame` 计数，WS 每 100ms 收一条带序号的 pulse。
- 初始 blank tab 作为把稳定性页切到后台后的 active 页。

## 阶段

1. base：空白页基线。
2. stab-active + load:*：稳定性页 active；逐页打开 10 个真实重页；记录加载阶段 CPU 峰值。
3. stab-active-loaded：全部重页加载完成后，稳定性页仍 active；加载结束 60s 后记录内存 baseline。
4. bg-working：切到 blank，用一次 `ui.evaluate` 给稳定性页续 60s 租约；租约内（约 8s）采样验证 bt=false、JS/WS/视频 ~1x；等租约到期。
5. bg-media-warmup + bg-media：租约到期后 20s 预热、再 4 分钟后台媒体稳态。实测 Chromium 会暂停后台“始终静音”的视频，故**播放中的页是 working 例外**：bt=false、页面 visibilityState=visible、音频仍 muted；验证视频 ~1x、JS/WS 不断、无 reload/崩溃。
6. bg-pure-idle-warmup + bg-pure-idle：用主进程 CDP 暂停视频后 12s 预热，然后 60s 纯 idle。此时所有 tab（含稳定性页）都应 hidden、bt=true、rAF 停、timer ≥0.5Hz、WS 无断，音频仍 active-only；这是 CPU 门槛的采样阶段。
7. bg-media-resume：隐藏+BT=true 下用 CDP `video.play()`，验证视频恢复 ~1x、bt=false、页面仍 muted/非 active。
8. active-token：切到 token-plan 当 active；验证 active=token 可调用、稳定性页仍在后台播放且 muted、所有后台 tab muted。

## 测量方法

- CPU：`proc_pid_rusage`（Mach ticks，24MHz，经 mach_timebase 折算成 ns），每 1s 一次；CPU% = Δuser+Δsystem / Δms / 1e6 * 100，表示“单核百分比合计”（10 核整机满载 = 1000%）。不可以在采样循环里反复调 `app.getAppMetrics()`（之前已实测会扰动 renderer CPU）；只在开始/结束时读一次做分类与 footprint。
- 内存：rusage `ri_phys_footprint` 逐进程相加；结尾一次性记 workingSet（Electron KB）和 app metrics 分类。
- 稳定性页的状态只用主进程 CDP `Runtime.evaluate` 读取 `window.__stabRead()`，**不能走 `ui.evaluate`/`ui.get_tree`**（它们会 markTabWorking 续租，改变被测状态）。页面 visibilityState 也用主进程 debugger 读取；只有 `bg-working` 阶段故意走 `ui.evaluate` 续租。
- 逐样本记录：时间、phase、总/分类型 CPU 与 physMB、每个 tab 的 pid/active/bt/viewVisible/muted/租约剩余、总 rusage；稳定性状态每 5s 记一条 `stability.jsonl`。

## 计划修订（2026-12-25 03:20 实测后）

原验收要求“后台视频 1x 且 `visibilityState=hidden`、bt=true、rAF 停”。实测（隔离实例、Electron 45.5 / Chromium 156，`video_probe*.log`）显示：后台的“始终静音”video 会被 Chromium 暂停；`--disable-features=PauseMutedBackgroundAudio/PauseBackgroundMutedAudio` 和 `--disable-background-media-suspend` 均不能阻止；暂停后再在 hidden+BT=true 下 `video.play()`，`paused=false` 但约 2.5s 后时间轴停滞。只有让媒体页不被节流（bt=false，页面因此是 visible；WebContents 仍 muted）才能稳定 1x 播放；暂停后立刻可回到 hidden+节流。两种目标在 Chromium 上不能同时成立。

这是为满足用户“后台视频等稳定不断”的需求而做的产品取舍：媒体在播即视为 working，不是 idle。故把 `bg-pure-idle` 与 `bg-media` 分开采样。CPU 门槛只适用于纯 idle（视频已暂停）；媒体播放期 CPU 必须记录均值/峰值（用于证实没有异常失控），但不套用 ≤5% 的纯 idle 门槛。音频要求不变：任何时刻只有 active tab 未静音。

## 验收标准（修订后）

- **能效/CPU**
  - 纯 idle：在租约到期、且视频暂停后的 `bg-pure-idle` 阶段，总 CPU 平均 ≤5%（单核口径合计，即 ≤0.05 核）；任何 1s 样本 ≤25%；不出现 >50% 持续 >3s。目标值明显优于此即可。`bg-media`（后台视频在播）是 working 例外：必须记录 CPU 均值/峰值，证明没有异常高占用，但不套用纯 idle 门槛。
  - active 重页（token-plan）：`active-token` 阶段总 CPU 平均 ≤50%（≤0.5 核），峰值 ≤150%。
  - 加载阶段允许 1s 峰值到 3 核（10 核机 300%）；平均无硬门槛，只记录。
- **内存**：全部加载后 1 分钟 baseline footprint → `bg-pure-idle` 结束 footprint 增长 ≤5% 且无非单调失控；无新增 1GB 级孤进程。
- **后台稳定性（bg-working + bg-media + bg-pure-idle + bg-media-resume）**
  - 稳定性页 `runId` 全程不变（无 reload/崩溃）。
  - WS：`wsCloseCount=0`、`wsErrorCount=0`、无重连、无序号断档；`wsMsgs` 持续增长。
  - JS：`tick` 持续增长；idle 下每秒 ≥0.5 次（Chromium 后台 1Hz 节流），任何采样间隔的停滞 ≤5s。
  - 视频：`bg-working` 与 `bg-media` 期间 `videoPaused=false`、`videoEnded=false`、`videoErrorCount=0`、`videoPlayed` 按 ~1x 推进；`bg-pure-idle` 期间视频由主进程 CDP 暂停（这是测试动作，不是故障）；`bg-media-resume` 后隐藏状态下重新 ~1x 推进；全程无 reload/error。
  - 页面状态：`bg-pure-idle` 中稳定性页与普通重页 `visibilityState=hidden`、rAF 停止、tab `bt=true`、`media=false`；`bg-working`、`bg-media`、`bg-media-resume` 中后台稳定性页 `bt=false`（working/媒体例外），页面 visible 但 view 不可见、仍 muted；暂停/租约到期后恢复 hidden+throttled；切换 active 后原 active 页被 throttled。
  - 音频：任意时刻除 active tab 外所有 tab `isAudioMuted=true`；active 唯一。
  - 真实重页：全部加载成功（标题非登录/空白），全程无 tab 丢失/崩溃、无 pid 变化（无 reload）。
- **回归**：不破坏已有 targeted tests / background & input_routing e2e。

## 结果与修复

实际数字、失败项、根因与修复验证追加到 `findings.md` / `progress.md`，最终发布结果另记。
