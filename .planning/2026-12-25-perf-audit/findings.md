# Findings — 2026-12-25 perf audit

## 1. CPU：两层节流关闭 + focus emulation 粘滞（已修）

- `src/main/index.js` 原有三根进程开关：
  `disable-backgrounding-occluded-windows` / `disable-renderer-backgrounding` /
  `disable-background-timer-throttling`。
- `PageManager` 在 newTab / setActive / closeTab 等处每页 `setBackgroundThrottling(false)`。
- 实测（隐藏窗口，11 tabs）：所有页 `visibilityState=visible`，20Hz `setInterval` 满速，
  rAF 在后台也运行；只有 activeTab 1 时 10 个后台页同样运行。这不是页面行为，是
  BFace 自己把 Chromium 后台策略关掉了。
- **第二层**：仅把 `setBackgroundThrottling(false)` 删掉并逐页设 `true` 不够。任何曾经
  通过输入模拟拿到 focus emulation 的页，即使 BT=true，仍 `visibilityState=visible`、
  rAF 继续；在 CDP `Emulation.setFocusEmulationEnabled(false)` 后立刻 hidden / rAF=0。
  所以 `_applyTabActivity` 进入 throttle 时必须同步 `_setFocusEmulation(view,false)`。
  反之，active/working 页的全速由 BT=false + focus emulation 提供；后台 RPC 由
  `markTabWorking` 续租。
- `app.getAppMetrics()` 每 1s 轮询会扰动 CPU 测量（小负载时把某 tab 从 <1% 拉到 30–80%）；
  CPU 采样改用 `proc_pid_rusage`，只在开始/结束用 appMetrics 做内存/身份。

## 2. 内存：7.84GB 是 workingSet 相加，不是物理 footprint（非泄漏）

- Electron `app.getAppMetrics().memory.workingSetSize` 单位是 KB；旧压测把它逐进程相加，
  12 tabs 峰值 7840MB、11 tabs 最终 7448MB。macOS 的 workingSet 包含共享页，逐进程相加会重复。
- 本轮 11 tabs（10 个 public 重页 + blank）默认 60s 运行：`footprint` 合计 **3366MB**；
  WS 相加 **6017MB**。最终 `finalPhysByType`：Browser 168、GPU 110、Utility 255、
  Tab 2833MB；10 个重页 tab 的单个物理值 151–520MB（token 151、qwen 156、aliyun 家 167、
  console 261、ECS 414、百炼 259、OSS 454、RDS 520、VPC 255、RAM 188）。
- 对照旧压测：11 tabs 最终 7448MB workingSet 中 tab 6411、main 410、GPU 143、net 387，
  另有 5 个非 tab renderer ~430MB。旧压测多一个 token 副本并做了 reload/重复页，不能
  直接与 11 tabs 比较。旧实例的 footprint 未测，不能声称前后物理对比。
- 额外 renderer：`webContents.getAllWebContents()` 有 tab_bar / placeholder / about:blank
  等 UI 窗口，对应较小的 Tab 进程；未发现它们与 tab 内容等量的泄漏。先前修过的
  network capture 轮换、session 复用、`_networkRequestMap` 按 tab 清理仍有效。

## 3. 排除的假设

- **watcher**：`src/preload/watcher.cjs` 的 `MutationObserver` + 5s scan 仍然无条件启动，
  但 45s 10 个隐藏页的 JS profile 中 `activeMs` 总共每页 50–211ms，绝大多数 top self
  是 idle；`runScan` 在 OSS 22s profile 中约 10ms。不是本轮 CPU 主因。
- **CDP Network/Page**：网络轮换修复已在前一批改动中完成；本轮 running job 中
  main/NetworkService 的 CPU 只有 1–13%，没有观察到它们成为持续热点。
- **隐藏页残留尖峰**：默认 run 中 idle-after-switch 平均 11.1%、最大 187.6%（02:xx 一例
  RDS tab 9）；当时 state_check 确认全部后台页 `bt=true`、visibility hidden、rAF=0。
  OSS hidden reload 后监控到 116.6% 尖峰；对那 22s 的 JS profile 显示
  `GC` 1063ms、站点 `et_f.js` 回调约 64ms×2、`querySelector` 61ms，watcher `runScan` 10ms。
  结论：是站点自己的后台工作/GC，不是 BFace 注入热量。是否接受由产品决定，本轮不加 freeze。

## 4. 度量口径（容易踩坑）

- `proc_pid_rusage` 的 user/system 字段是 **Mach absolute ticks**，本机 24MHz
  （timebase 125/3，10 核）。读取 `mach_timebase_info` 转 ns 后再与时间比。1s 忙循环
  实测 23,564,869 ticks ≈ 0.982s。早前误当 ns 导致“650%”等数字（差 24 倍）；同期
  正确值约 27–29%（**单核百分比合计**，即 0.27–0.29 个核；10 核整机约 2.7–2.9%），
  与 appMetrics 20–30% 同量级，已从文档删除 600%/650%。
- 临时 Python 秒级 watch 用 ms 公式还额外 ×1000（出现 1254%/3377%/27127%），作废；
  正确空闲合计 CPU 1–4%（单核百分比口径，即 0.01–0.04 核；appMetrics 3.36% /
  rusage 3.38%，4035ms）。
- `perf_verify.cjs` 的 `knownPids` 最初只在启动时从 appMetrics 取，漏掉新 tab；现每样本
  从 rusage 发现新 pid 并加入 `tabId` 映射。最后的 `finalPhysByType` 由 appMetrics 读取。
- `state_check.cjs`、`prof_hidden.cjs`、`rusage.py` 留在本目录；`activity_probe.cjs` 10/10 验证
  active/working/idle 与工作租约。`perf_after_*` 是默认 60s 最新 run；TTL=3s 归档为
  `perf_after_ttl3_*`；run1 归档为 `perf_after_run1_*`。

## 5. 关键代码位置

- `src/shared/tab_activity.cjs`：`readPolicy`、`readWorkTtlMs`（默认 60000）、`shouldThrottle`。
- `src/main/page_manager.js`：构造函数缓存策略/TTL；`markTabWorking`；`_applyTabActivity`；
  `_syncTabActivity`；`_scheduleTabActivitySweep`；`_setFocusEmulation`；`_emulatePageFocus`
  前先续租；`_focusWebContents` 内只对 `_inputGate === 'auto'` 开 focus emulation；RPC
  命中续租集中在 ws_server 分发处（`list_tabs` 等非 page 方法不续租）。
- `docs/SPEC.md` §4/§5：visibility 现在是 focus emulation 或 BT=false 两条路径，必须实测
  不能推断；§5 记录 2026-12-25 取代 2026-11-03 历史结论（history 用引用块保留）。
