# 性能审计与修复 — 12 tabs / 7.84GB / 高 CPU

## 用户目标（m01819）

用户不接受“BFace 账本有界但 12 个 tab 仍 7.84GB、CPU 很高”的结论。要求从第一性原理
找出 BFace 自身对真实重页面的 CPU/内存放大，从底层修复并重新验收；不得关闭、重启或
改写用户正在用的 BFace（pid 18005 / WS 9223 / `~/.ai-browser`，该实例在 01:56 前后由
用户自行退出，非本次操作）。

## 结论（2026-12-25 02:47）

1. **CPU 根因已定位并修复**：`index.js` 的三根进程级后台开关 + 每页
   `setBackgroundThrottling(false)` 让所有隐藏标签一直 `visibilityState=visible`、rAF/定时器
   满速；另外，操作后台页时打开的 focus emulation 在页离开 working 后没有收回，即使
   打开 per-tab 节流仍钉在 visible。现改为 `active / working(默认 60s TTL) / idle` 三态，
   PageManager 单点下发，idle 同时收回 focus emulation。
2. **没有发现新的内存泄漏**：旧数 7.84GB 是 `app.getAppMetrics().memory.workingSetSize`
   逐进程相加（共享页重复计）。同一组 10 个真实阿里云重页 + blank（11 tabs）实测物理
   footprint **3.37GB**，其中页面内容 2.83GB、Browser 168MB、GPU 110MB、Utility 255MB；
   `workingSet` 相加 6.02GB。主进程/GPU/utility 不是大头。此前修复的网络抓包轮换、
   session 复用、`_networkRequestMap` 等仍然有效。
3. **验收**：相关单测 453 通过（最新定向复跑）；`e2e/background_ws.cjs` 40/0、`e2e/input_routing_ws.cjs`
   16/0。全量 `npm test` 2793 pass / 2 个既有的 `test_system_shell` 环境失败
   （S-6/S-7，单独复跑仍失败）。
4. **残留边界（诚实记录）**：隐藏页在刚切走后仍会有页面自身后台工作造成的 CPU 尖峰
   （默认 run 中 RDS 一例 187.6%）；OSS hidden reload 的 22s 剖析显示主要是站点
   `et_f.js` 轮询与 GC，BFace watcher 的 `runScan` 只有 ~10ms。稳定后空闲总 CPU
   约 1–4%（单核百分比合计，即 0.01–0.04 核）。不引入 `Page.setWebLifecycleState(frozen)`/discard，避免打断后台任务。

## 已实施

- 新增 `src/shared/tab_activity.cjs`（三态策略、默认 60s TTL、legacy 回退）。
- `src/main/page_manager.js`：`markTabWorking`、`_applyTabActivity`、`_syncTabActivity`、
  `_scheduleTabActivitySweep`、`_setFocusEmulation`；移除散落的每页 BT=false；
  newTab/setActive/closeTab/view 操作统一走 activity；RPC 命中续租。
- `src/main/index.js`：删除三根进程级开关。
- `src/main/ws_server.js` + `page_manager_contract.js`：page RPC 入口续租（list_tabs 等不续）。
- 测试：`tests/test_tab_activity.js`（TA-1..5）、`tests/test_page_manager.js`（PM-ACT-1..6）、
  `tests/test_ws_handlers.js`（W-ACT-1）、`tests/test_invariants.js`（禁止全局开关、单一
  BT 执行点）；contract/stub 同步。
- 文档：README、SPEC、PLAN_ARCHITECTURE、PLAN_PRODUCT、PLAN_TAB_RESOURCE_BUDGET、
  e2e/focus 与 input_routing 注释。旧“100% visible 唯一靠 focus emulation”和
  “650% CPU”已更正（650% 是 Mach tick 当 ns 的错误量纲；10 核机实测单核口径约 27–29%）。

## 验收口径

- 同矩阵（10 个重页 + blank；默认 60s TTL）hidden 页：`bt=true`、`visibilityState=hidden`、
  `rAF=0`；active/working 页可正常操作（activity_probe 10/10）。
- 默认 run 实测（**单核百分比合计**）：all-loaded avg 32.1%；idle-background avg 15.2%；
  active-token avg 7.4%；全停后 1–4%。这是 10 核机、全 `profile:public` 重页，不是空标签基线。
- 用户 BFace 未被关闭或修改；测试实例用 `/tmp/bface-perf.qj35Oz` + 端口 9371/9372。

## 未覆盖/后续

- `e2e/focus_ws.cjs`（需真实 visible 窗口，会打开 Calculator，有桌面打扰风险）未跑；输入
  gate/focus emulation 的语义已由 `e2e/input_routing_ws.cjs` 与单测覆盖。
- `docs/PLAN_TAB_RESOURCE_BUDGET.md` Phase 2（不常驻挂载）/Phase 3（冻结/丢弃）仍为规划，不在本轮。
- 自启隔离实例 10813 已于 02:48 清理（9371 无监听、无残留 helper）；最终提交见 progress.md。
