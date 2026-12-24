# Progress

- 2026-12-25 03:00 建立压测计划与验收标准；待搭建受控后台稳定性页并运行 smoke。
- 2026-12-25 03:10 搭建受控稳定性页 + `stability_stress.cjs`；首次 smoke 发现后台 muted video 被暂停。
- 2026-12-25 03:12–03:24 排查 video：`video_probe*`、`video_hidden_play*`、`video_fixed_probe*`；确认 Chromium 会暂停后台“始终静音”的视频，feature flags 与 background-media-suspend 开关都无效；hidden 中 CDP 恢复播放约 2.5s 后也会停，所以必须让在播媒体成为 working 例外。
- 2026-12-25 03:24 定稿媒体例外：`_tabMediaPlaying` + media-started-playing/media-paused/did-navigate；`_applyTabActivity` 把媒体在播并入 active/working；声音仍只有 active-only。开始用 `_applyTabActivity` 的单一路径；更新 `tab_state` PER_TAB 与 PM-ACT 测试。
- 2026-12-25 03:25 隔离实例 25902（TTL 5s）`video_fixed_probe.cjs` 全部 PASS：后台 muted video 1x 且 BT=false，暂停/换文档后恢复节流，声音仍 muted。
- 2026-12-25 03:29 按媒体例外修订 `task_plan.md` 的阶段/验收（bg-media 与 bg-pure-idle 分离）；更新 `stability_stress.cjs` 阶段与断言、`rawMetrics/tabEval`、audio violations、内存增长断言。
- 2026-12-25 03:30 改写后的 smoke 在 25902 上全 PASS：33s 内 tick 20Hz、WS 58→385、video 1.00x、无 close/error、后台 BT=false+visible+muted、active-only muted；`smoke.log`/`smoke_result.json`。
- 2026-12-25 03:30 相关 targeted 单测 6 files / 463 tests passed（`test_page_manager` 355）；随后注释收紧后 389 passed（4 files），全量回归尚未重跑。
- 2026-12-25 03:32 写入 `findings.md`；清理 25902（只停隔离实例），归档 `runtime-25902.json`；准备以默认 TTL=60000 重启隔离实例跑 full。用户现场 BFace（9223）目前未运行，勿重启它；仅保留其 mcp_server 17981。
- 2026-12-25 03:33 启动隔离实例 26691（TTL=60s，sourceHead e3c99dc，userData 仍是 `/tmp/bface-perf.qj35Oz/userdata` 的克隆）；后台运行 full。
- 2026-12-25 03:42 full 完成：548 samples、39/39 PASS、exit 0；纯 idle CPU avg 2.55%/max 16.3%，bg-media avg 10.7%/max 119.7%，active-token avg 9.0%/max 42.6%，load peak 279.5%；footprint 3668→3455MB；0 audio violations。结果/日志落盘。停止 26691，归档 `runtime-26691.json`。
- 2026-12-25 03:43 结论写入 findings；同步 README/SPEC/PLAN_ARCHITECTURE/PLAN_PRODUCT/PLAN_TAB_RESOURCE_BUDGET 的 media working 例外说明；待全量测试/e2e/提交/打包发布。
- 2026-12-25 03:43 全量单测：2796 passed / 1 failed（S-7，既有环境失败；当日早先 fulltest 为 S-6/S-7 两失败）；无本轮相关失败。日志 `fulltest.log`。
- 2026-12-25 03:44 background e2e 40/0、input_routing e2e 16/0；未跑 focus e2e（需要可见窗口 + Calculator）。证据写入 findings。

## 收尾与发布

1. 全量单测 2796 passed / 1 既有 S-7 环境失败；background e2e 40/0、input_routing e2e 16/0。
2. git diff 复核、提交 `e3c99dc`；随后发版提交 `6d81d27`，tag `v3.5.4` 已推送。
3. 全平台构建与 GitHub Release 资源已上传；npm 两个包名 3.5.4 已发布；本机 3.5.4 已安装并运行，
   安装包验收 PASS=22，用户 profile `~/.ai-browser` 未动。
4. MCP registry 发布：`mcp-publisher login github` 设备流在隔离克隆 profile 完成授权后，
   `mcp-publisher publish` 成功；registry API 核验 3.5.4 `active` 且 `isLatest`（04:44 CST）。
5. 清理：停止隔离 Electron 实例（46787）与其本地代理；关闭用户在跑 BFace 里本轮创建的 Agent 标签页；
   不关闭用户 BFace（PID 42224，9223）。
