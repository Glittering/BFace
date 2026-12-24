# Progress — 2026-12-25 perf audit

## 01:36–02:15 定位

- 用户 m01819 反馈 12 tabs / 7.84GB / CPU 高。未碰用户 BFace（pid 18005 / WS 9223）；
  该实例于 01:56 左右已不在（仅剩独立 mcp_server 17981），非本次关闭。
- 隔离实例：`/tmp/bface-perf.qj35Oz`（userData 拷贝）+ WS 9371 / inspector 9372。
  历史 mainPid：92628 → 96116 → 97592 → 350 → 5785 → 6793 → 10813（当前）。
  原始数据 `perf_after_*`、归档 `perf_after_run1_*`、`perf_after_ttl3_*`；`activity_result.json`
  是 97592 的 10/10；默认 run 的样本 273 条。
- 发现（详见 findings.md）：
  1. `index.js` 三根后台开关 + 每页 BT=false → 后台页 visible/rAF/20Hz 全速。
  2. focus emulation 在节流后粘连：只设 BT=true 仍 visible；关 emulation 才 hidden。
  3. 7.84GB 是 workingSet 逐进程相加；footprint 3.37GB。无新的内存泄漏。
  4. watcher / CDP 不是本轮持续热点；hidden OSS reload 尖峰来自站点 et_f.js/GC。
- 修：`tab_activity.cjs` 三态 + 60s TTL；PageManager 单点下发 + 收回 focus emulation；
  去全局开关；RPC 续租；测试与文档同步。

## 验证记录

- 单测（针对 6 文件，最新复跑）：453 pass（tab_activity 5、page_manager 353、ws_handlers 62 等）。
- 全量 `npm test`：163/164 文件，2793/2795 通过；只有 test_system_shell S-6/S-7 失败，
  单独复跑同样失败（环境问题）。日志 `fulltest.log`。
- `e2e/background_ws.cjs` 40/0、`e2e/input_routing_ws.cjs` 16/0，日志 `e2e-background.log`、
  `e2e-input-routing.log`。未跑 `focus_ws.cjs`（真实可见窗口 + Calculator，会打扰桌面）。
- activity_probe（97592）：10/10 — 新后台页初始 working lease visible/rAF；idle hidden/rAF0；
  get_tree 后再 lease；到期 hidden；set_active 正确；旧 active 被节流。
- 默认 60s TTL 性能 run（6793，11 tabs）：
  - final `workingSet` 相加 6017MB；footprint 3366MB；页面 tab 内容 2833MB。
  - all-loaded CPU avg 32.1%（max 122.0）；idle-background 15.2%；active-token 7.4%；
    idle-after-switch 11.1%（RDS 一例 187.6%）；settle 后 1–4%。
    **以上均为单核百分比合计**（32.1% = 0.32 个核，187.6% = 1.88 个核；10 核整机
    分别约为 3.2% / 18.8% 容量）。appMetrics 也用同一口径。
  - state_check：10 个后台 tab 全 `bt=true`、`visibilityState=hidden`、`raf=0`、租约过期。
- 测量更正：rusage Mach ticks 24MHz；早期“650%”是单位错误（真实单核口径 ~27–29%），已从
  `index.js`/`test_invariants.js`/`PLAN_PRODUCT`/`SPEC` 修正；临时秒级 Python watch 的
  ×1000 值作废（正确 1–4%）。不要把这些错误值写进后续报告。

## 收尾（02:47）

- 已更新 SPEC 两条 visibility 事实、PLAN_TAB_RESOURCE_BUDGET 状态/Phase 1 落地记录、
  README/架构/产品/e2e 注释；本目录 task_plan/findings 已重写。
- 02:48 已清理自启实例 10813（只杀 `/tmp/bface-perf.qj35Oz`/9371 相关；确认 9371 无监听、
  无残留 helper；9223 始终无监听，用户 BFace 未被碰）。
- `git diff --check` 无输出；最新定向测试 6 文件 **453 pass**（02:48，含 test_tab_activity、
  test_page_manager、test_ws_handlers、test_invariants、test_input_routing、
  test_page_manager_contract）。仅注释/文档在本轮提前一次全量后变更，未再跑全量。
- 待办：提交全部源码+文档+规划（提交记录填在下方）。
- 用户 BFace 未被重启（当前无 9223 监听）；最终说明需如实给出物理内存口径、CPU 残余
  边界、未跑 focus e2e 的事实。

## 提交

- 本轮源码、文档与审计记录一起提交；`git log -1` 可查 commit hash 与完整 message。
