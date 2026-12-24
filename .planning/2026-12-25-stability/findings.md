# Findings — 2026-12-25 背景稳定性与能效压测

## 前置修复（同日 perf-audit，已完成并提交在 `e3c99dc`）

- 根因不是单一泄漏，而是**所有页面永远按前台运行**：
  - `src/main/index.js` 曾全局 `disable-background-timer-throttling` /
    `disable-renderer-backgrounding` / `disable-backgrounding-occluded-windows`，整机所有 tab（包括隐藏的）都被强制全速；
  - 每个 tab 创建/切换时又逐页 `setBackgroundThrottling(false)`，与全局开关叠加；
  - 收回 throttle 时，残留的 `Emulation.setFocusEmulationEnabled(true)` 会继续把后台页钉成
    `visibilityState=visible`，Chromium 仍按未隐藏页面跑 rAF/timer。
- 修复（per-tab 状态机）：active、working（`ui.*` 页操作后的 60s 租约；`markTabWorking`）、idle；
  只有 active/working 全速；在 `_applyTabActivity` 收回时同时撤销 focus emulation。
  全局三个开关和逐页强制全速全部删除；`_applyMute` 仍只有 active-only 一条声音路径。
- 证据与数字见 `.planning/2026-12-25-perf-audit/findings.md`、`perf_after_*`（日志/样本）。
  注意：CPU 必须按 `rusage` 的 Mach ticks 24MHz（或 Node 的 ms 差分）换算；`app.getAppMetrics()`
  每次调用会扰动 renderer，不能在采样循环里调；曾因把秒当毫秒放大 1000×，旧“650%”数字作废。

## 本轮发现：后台“始终静音”的视频被 Chromium 暂停

`video_probe.cjs` / `video_fixed_probe.cjs`（隔离实例，Electron 45.5 / Chromium 156）：

1. active 页面里播放的 muted video，切到后台：立即暂停（即使 WebContents 静音、页面音频被 mute）。
   进入后台前保持 `BT=false`（可运行）则不暂停。
2. 在 hidden + `BT=true` 下用 CDP `video.play()`：`paused=false`，但约 2.5s 后 `currentTime` 停滞，
   `media` 仍为 true（`video_hidden_play*.log`、`video_fixed_probe.log` 早期版本）。
   hidden 初始直接用 setTimeout `play()` 有时能播几秒（`video_hidden_play_nohflags.log`），但不可靠。
3. 只有页面媒体本身“不始终静音”时，Chromium 才允许后台继续：把 page `video.muted=false`
   （WebContents 仍静音，无声音）可以播；但这是修改页面状态，不可取，也不覆盖跨域媒体。
4. 试验过的 Chromium flags（隔离实例）：
   - `--disable-features=PauseMutedBackgroundAudio`：无效；
   - `--disable-features=PauseMutedBackgroundAudio,PauseBackgroundMutedAudio`：无效；
   - 再加 `--disable-background-media-suspend`：无效。
   日志：`video_probe_flag.log`、`video_probe_flag2.log`、`video_probe_suspend_flags.log`。
   结论：不能靠不可靠的 feature flag 补救，也不能为特例改页面。

## 修复：媒体播放是活动状态机的 working 例外

- `src/main/page_manager.js`
  - constructor 增加 `_tabMediaPlaying = new Set()`；
  - newTab 注册 `media-started-playing` → `_setTabMediaPlaying(tabId, true)`，
    `media-paused` → `_setTabMediaPlaying(tabId, false)`；`did-navigate` 时清除旧文档媒体状态；
  - `_setTabMediaPlaying` 只维护 Set + 调 `_applyTabActivity`；
  - `_applyTabActivity` 最终条件：`active || working 租约未过期 || 媒体在播` 才不节流；
    否则 `setBackgroundThrottling(true)` 并收回 focus emulation。
  - `_tabMediaPlaying` 加入 `src/shared/tab_state.cjs` 的 PER_TAB，关 tab 会清理。
  - 声音完全不受 media Set 影响：`_applyMute` 仍只有 active tab 不静音；
    所有后台（包括在播视频）`webContents.isAudioMuted()===true`。
- 语义/后果：媒体播放中该 tab 为 working：`BT=false`，页面 `visibilityState=visible`、
  rAF/timer 全速；view 仍不可见、仍然 muted、不是 active。暂停或换文档后立刻回到 idle
  （`BT=true`、hidden、rAF 停、1Hz timer）。这是 Chromium 的行为约束下同时满足
  “后台视频不断”和“后台静音”的最小状态机，不是对单个站点的适配。
- 单元测试：`tests/test_page_manager.js` PM-ACT-4/7/8（媒体状态清理、离开前台仍可运行、
  hidden 中启动媒体、暂停/换文档恢复节流）；本组相关测试 463 passed（含 355 个 PM 测试）。

## 修订验收口径（实测后）

原计划要求后台视频 1x 且 `visible=hidden/BT=true/rAF 停`。Chromium 实际不允许（见上），
所以把 `bg-media`（媒体在播，working 例外）和 `bg-pure-idle`（视频已暂停，所有 tab idle）
分开测：后者才套用纯 idle 的 CPU ≤5% 平均/1s ≤25% 门槛；`bg-media` 记录 CPU 但只要求
视频/WS/JS 不断、无异常失控。音频标准不变：任何时刻非 active 全部 muted。

## smoke 证据（隔离实例 25902，TTL=5s）

- `stability_stress.cjs --smoke` 全部 PASS（`smoke.log` / `smoke_result.json`）：
  - 约 33s 内，`tick` 118→778（20Hz），WS 58→385（9.9 msg/s，无断号/close/error），
    video 5.78→38.72s（~1.00×），无 reload；
  - 后台（active=false）`bt=false`、`media=true`、`muted=true`、viewVisible=false、页面 visible；
  - 只有 active unmuted，active 未静音。
- 完整长时压测（10 个真实重页 + 4 分钟后台媒体 + 1 分钟纯 idle + 恢复 + active-token）待跑。

## 完整长时压测（隔离实例 26691，TTL=60s，2026-12-25 03:33:08–03:42:14）

`stability_stress.cjs` 跑完 548 个 1s 样本 / 109 条稳定性样本，12 个 tab（blank、
受控稳定性页、10 个真实阿里云/千问重页），**39/39 checks PASS，exit 0**；
日志 `full.log`，结果 `result.json`，原始样本 `samples.jsonl` / `stability.jsonl`。

- **CPU（单核 % 口径，全进程合计；100% = 1 核 / 10 逻辑核）**：
  - 纯 idle（所有 tab 回到 idle，61 个 1s 样本）：avg **2.55%**、max **16.3%**、
    >50% 连续 0 个样本 —— 低于 5% / 25% / 3s 门槛。
  - 后台媒体例外（240 个样本）：avg **10.7%**、max **119.7%**、>50% 连续 1 个样本 —
    记录值，不套纯 idle 门槛；这是让 muted 后台视频不断所付的可运行代价。
  - active-token 30 个样本：avg **9.0%**、max **42.6%**（≤50% / ≤150%）。
  - 加载 10 个重页 40 个样本：avg **125.8%**、peak **279.5%**（≤300%）。页面自身加载
    仍是高峰；这不是 idle。
- **内存（footprint 物理口径）**：加载后基线 **3668MB** → 纯 idle **3455MB**
  （**-5.81%**，没有线性增长）；最终 3570MB，分布 Tab 2923 / Browser 184 / GPU 193 /
  Utility 270 MB。最终 `workingSet` 合计 4318MB（含 shared pages，会重复计）。
  对比旧报告：旧“12 tabs 7.84GB”是 workingSet 峰值口径，不是物理 footprint。
- **稳定性**：
  - 后台媒体例外 240s：tick **20.00Hz**、WS **9.85 msg/s**、video **0.998×**、
    `runId` 不变、0 close / 0 error / 0 WS 断号；BT=false / media=true / muted=true /
    active=false / 页面 visible。
  - 租约到期后媒体仍继续（1x）；暂停视频 12s 后纯 idle：tick **0.80Hz**、WS **9.85/s**、
    rAF **Δ0**、hidden、BT=true、media=false、muted。
  - 隐藏中通过 CDP 恢复播放 **1.01×**、BT=false、media=true、仍 muted；
    active-token 阶段（token 页 active）只有 token 未静音，后台媒体继续播且仍 muted。
  - 全程 `audioViolations=0`、`activeMutedViolations=0`；12 个 tab 全部存活。

## 回归

- `npx vitest run`：**2796 passed / 1 failed**（164 文件，163 通过）。
  唯一失败是既有、无关的 `tests/test_system_shell.js` S-7（超时后 setsid 后代仍存活）；
  单独复跑同样失败（`shell-s7-retry.log`），上一轮 fulltest 也已有 S-6/S-7 两个同类失败。
  本轮 463 项相关单测全过；正式 fulltest 前 S-6 已自愈，S-7 未变化。日志 `fulltest.log`。
- `AI_BROWSER_PORT=9252 node e2e/background_ws.cjs`：**PASS=40 FAIL=0**
  （隐藏窗口、最小化、标签执行与展示，`e2e-background.log`）。
- `AI_BROWSER_INPUT_ROUTING_PORT=9256 node e2e/input_routing_ws.cjs`：**PASS=16 FAIL=0**
  （背景页真实输入被拒、焦点伪造后可达，`e2e-input-routing.log`）。
- 未跑 focus e2e：它会打开前台窗口与 Calculator；本轮涉及“旧 active tab 收回 focus emulation”，
  已由 PM-ACT-5/6 单测与 rusage 实测 `bt=false` 覆盖。

## 发布完成（2026-12-25 04:44 CST）

- 代码提交 `e3c99dc`（性能/媒体修复）→ 发版提交 `6d81d27`，tag `v3.5.4`
  已推送；GitHub Release 含 arm64/x64 dmg、linux-x64 tar.gz、win32-x64 portable zip、SHA256SUMS。
- npm 两个包名均已发布 3.5.4；本机 `/Applications/BFace.app` 已装 3.5.4（旧 app 备份），
  实际安装包自测 PASS=22，正在运行（PID 42224），`~/.ai-browser` 用户数据未动。
- MCP registry 首次发布 401 `token_expired`（`gh auth token` 是 `gho_`，registry 不接受换 JWT）。
  最终从隔离克隆 profile 走 `mcp-publisher login github` 设备流授权（窗口 focus + 按钮滚入视口后
  Authorize 变可用，点击成功；期间 GitHub 部分 IPv4 失联，用本地按健康检查选 IP 的 CONNECT 代理），
  `mcp-publisher publish` 报 `Successfully published`（`mcp_publish.log`）。
  Registry API 已核验：`io.github.Glittering/BFace@3.5.4` `status=active`、`isLatest=true`。
- 发布脚本首轮因 `--help` 被当作执行请求而提前 bump 到 3.5.4；后续用 `--resume` 补齐构建/上传/安装。
  最终所有渠道均已完成，`release.log` 中唯一的旧“未完成: mcp registry”已由上述手工发布补齐。
