# A 架构 Agent 视觉渲染专项试跑结果

日期：2026-12-22
脚本：`e2e/background_host_a_agent_visual_probe.cjs`
范围：独立 Electron 45.5.0 测试进程；Canvas、视频、静态前台三个 WebContentsView；没有修改 src/ 生产代码，也没有关闭用户正在运行的 BFace。

## 关键结论

1. **视频与 Canvas 的 hidden 行为不同。** hidden 状态下 Canvas rAF 约 2.5 FPS，但视频 `requestVideoFrameCallback` 仍约 31 FPS，`currentTime` 持续推进，6 次页面截图的 hash 全部变化。后台视频并未像 Canvas 一样停帧。
2. **offscreen 不是可靠的 Agent 渲染方案。** 320×180 offscreen View 的 Canvas rAF 和视频帧回调均为 0；视频 `currentTime` 仍推进，但 `capturePage()` 报 `Current display surface not available for capture`。不能满足需要画面观察的 Agent。
3. **underlay 可以维持画面更新。** 目标 View visible 且位于不透明活动页下方时，Canvas 约 62–64 FPS，视频约 31 FPS；CDP `Input.insertText` 可以向被遮挡页面输入，前台 WebContents 截图 hash 前后相同。
4. **缩小 View bounds 不等于降低实际内容分辨率。** hidden View 设置 320×180 后，页面 viewport 仍为 1000×760，截图仍为 2000×1520；underlay visible 后 viewport 才变为 320×180，截图为 640×360（Retina 2×）。
5. **目前没有证据证明 320×180 会大幅降低功耗。** 同一试跑中 underlay 1000×760 / 640×360 / 320×180 的 CPU 代理均值约 12.2% / 12.6% / 12.1%，RSS 约 372.7 / 373.7 / 372.2 MB。差异没有随尺寸单调下降，不能声称明显节能。降低源 Canvas/视频分辨率的额外试跑因窗口焦点中途变化，不纳入可比数据。

## 对照数据

| 模式 | View bounds | 页面 viewport | Canvas rAF | 视频帧回调 | 视频源尺寸 | CPU 均值 | RSS 均值 |
|---|---:|---:|---:|---:|---:|---:|---:|
| hidden | 320×180 | 1000×760 | 约 2.5 FPS | 约 31 FPS | 640×360 | 6.5% | 369.3 MB |
| offscreen | 320×180 | 1000×760 | 0 FPS | 0 FPS | 640×360 | 1.6% | 362.2 MB |
| underlay | 1000×760 | 1000×760 | 约 63 FPS | 约 31 FPS | 640×360 | 12.2% | 372.7 MB |
| underlay | 640×360 | 640×360 | 约 63 FPS | 约 31 FPS | 640×360 | 12.6% | 373.7 MB |
| underlay | 320×180 | 320×180 | 约 62 FPS | 约 31 FPS | 640×360 | 12.1% | 372.2 MB |

说明：每个 case 约 15 秒；CPU/RSS 是 Electron 测试进程组的进程采样代理，不是墙上功耗。hidden 320 case 窗口焦点保持不变；underlay 320 case 焦点也保持不变。640/full underlay 的焦点有中途变化，但 Canvas rAF 仍保持约 60 FPS。offscreen 320 case 窗口处于非前台状态，因此它的低 CPU 不能直接与前台 underlay 作严格能效比。

## 视频专项

- hidden 320：视频帧回调增加 471 次/约 15 秒，播放时间增加约 3.70 秒（12 秒循环素材）；截图 hash 6/6 变化。
- underlay 320、640、full：视频帧回调分别增加约 465、470、472 次/约 15 秒；截图 hash 均 6/6 变化。
- offscreen 320：视频 `currentTime` 增加约 3.09 秒，但帧回调为 0，截图不可用。说明“播放时间推进”不代表 Agent 能取得新画面。

## 交互与可见性边界

- hidden 320 与 underlay 320 均通过 CDP `Input.insertText` 向后台目标页输入字符；offscreen 320 也能通过 CDP 插入文本。该用例只证明定向文本输入，不等于真实鼠标 hit-test 或完整键盘操作链通过。
- 所有成功截图 case 中，活动前台 WebContents 的 `capturePage()` hash 前后相同。但这不是系统最终屏幕像素证据；本轮没有 Quartz 最终合成像素采集，也没有真实鼠标点击命中测试。
- `capturePage()` 在 offscreen 320 下失败，明确阻断 offscreen 方案作为 Agent 视觉宿主。

## 决策

- 不采用 offscreen 作为 Agent 视觉渲染路径。
- 不把 underlay 作为所有后台页的默认策略；它能恢复 Canvas 帧率，但 CPU 代理明显高于 hidden，且最终屏幕像素/真实鼠标命中仍未验收。
- hidden 继续作为普通后台页默认；视频播放页面在 hidden 下仍持续解码/帧更新，需要把“视频是否正在播放”视为独立资源因素，不能认为 hidden 自动暂停视频。
- 对 Agent 的低分辨率优化，不能只缩小 WebContentsView bounds。若要降低计算成本，需要同时降低应用实际绘制的 backing-store 分辨率、视频源/解码分辨率，或降低目标帧率；这些都需要与真实 Agent 识别质量一起验证。
- 本轮只做 pilot，不进入生产实现。下一阶段若继续，先补齐 Quartz 最终像素和真实鼠标 hit-test，再对 320×180 源分辨率做多轮、同焦点、长时资源对照。

## 原始证据

- `evidence/A-agent-visual/hidden-full-1797943519232.json`
- `evidence/A-agent-visual/offscreen-full-1797943573161.json`
- `evidence/A-agent-visual/underlay-320-1797943636332.json`
- `evidence/A-agent-visual/hidden-320-1797943665301.json`
- `evidence/A-agent-visual/underlay-640-1797943700329.json`
- `evidence/A-agent-visual/underlay-full-1797943727691.json`
- `evidence/A-agent-visual/offscreen-320-1797943830540.json`
- `evidence/A-agent-visual/underlay-320-1797943891962.json`（源 Canvas/视频改为 320×180；焦点中途变化，仅作探索性记录）
## 最终系统级遮挡/鼠标命中检查

本轮新增 `e2e/background_host_a_underlay_real_pixel_hittest.cjs`，尝试用真实桌面截图采样和 OS 鼠标事件验证 underlay 的像素遮挡及点击命中。

结果：**环境阻断，非通过**。测试 Electron 窗口始终未成为 macOS frontmost（`win.isFocused()` 前后均为 false，系统 frontmost PID 是其他应用）。桌面截图采样到的是其他窗口/桌面像素，OS 鼠标点击也未成功；前台/后台按钮计数均为 0。不能从该次结果推断 underlay 的像素遮挡或鼠标 hit-test 正常/异常。

可确认的部分：native View 顺序仍是 underlay 在前、foreground 在后；被遮挡页 rAF 继续增长；CDP Runtime.evaluate 可访问 underlay。

最终选择仍为 A hidden 默认模式。underlay 未通过系统级验收，且此前 CPU 试跑成本偏高；不值得在证据不足时替换当前默认模式。没有生产代码变更。