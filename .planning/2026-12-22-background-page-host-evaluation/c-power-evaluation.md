# C 方案低功耗可行性评估

日期：2026-12-22  
生产代码：未修改。

## 用户目标

- 前台页面正常 60 FPS。
- 后台页面允许 20–30 FPS 或更低。
- 后台普通 JS、网络请求、WebSocket 不应停止。
- Agent 主要在操作瞬间需要高帧率；不需要所有后台页面长期 60 FPS。
- 产品仍然是单一圆角主窗口，页面在其中切换。

## 实测

测试脚本：
- e2e/background_host_c_throttle_probe.cjs
- e2e/background_host_c_throttle_hide_timer_probe.cjs

### C-1：BrowserWindow show:false + backgroundThrottling:true

持续 30 秒，后台 Canvas/Game 页面：

| 指标 | 静态前台 | Canvas 前台 |
|---|---:|---:|
| 后台 Canvas rAF | 63.33 FPS | 60.73 FPS |
| 后台 Game rAF | 63.33 FPS | 60.73 FPS |
| 后台 document.visibilityState | visible | visible |

页面 50ms setInterval 实测约 5.3 Hz，而非 20 Hz。也就是说，单纯把 C 的 backgroundThrottling 设为 true，隐藏 BrowserWindow 仍保持约 60 FPS，并没有达到降低图形渲染成本的目标，只降低了部分 timer 频率。

### C-2：showInactive() 后 hide() + backgroundThrottling:true

同样持续 30 秒：

- 页面 document.visibilityState 变为 hidden。
- Canvas/Game rAF 都停止，约 0 FPS。
- 页面 50ms setInterval 降到约 1 Hz。
- 前台窗口仍保持焦点。

这能明显进入低活动状态，但不是用户希望的 20–30 FPS；而且定时器降到约 1Hz，不能满足需要较高频率 JS timer 的后台任务。

### C-3：backgroundThrottling:false

此前 C 三轮完整矩阵证明后台 Canvas/Game 可稳定约 60 FPS，timer 约 20Hz；资源均值 CPU 约 55%。这是高响应能力，但功耗明显高。

## 结论

C 目前只有两个已实证的档位：

1. 不真正隐藏（show:false）：约 60 FPS，timer 约 5Hz，仍有较高图形渲染成本。
2. showInactive 后 hide 且启用 throttling：约 0 FPS，timer 约 1Hz，节能但过度节流。

当前没有证据表明普通隐藏 BrowserWindow 能原生、稳定地被限制在 20–30 FPS，同时保留正常的 timer 频率。如果为 C 增加 Offscreen Rendering 并用 setFrameRate(20/30)，就已经转向 D 类架构，不再是当前 C；并且增加了渲染、输入、坐标映射与显示集成复杂度。

## 架构方向建议

回到 A 的单窗口、多 WebContentsView 结构，符合产品窗口模型，也避免每个页面一个独立 BrowserWindow 的资源/生命周期负担。

建议把 A 作为下一阶段候选，验证按页面任务状态动态调度：

- 活动/Agent 正在操作的页面：保持可见，目标 60 FPS。
- 普通后台页面：隐藏 View，保留 WebContents；不主动把所有后台页设为 backgroundThrottling:true，避免其 rAF 和 timer 一起被压到近乎停止。
- 允许 Chromium/合成器对隐藏 View 自然降频；A 已测得后台 Canvas/Game 混合平均约 21 FPS，但受前台合成内容影响较大（静态前台约 3.8 FPS，Canvas 前台约 64 FPS），需要验证新的目标负载。
- Agent 要操作某个后台页面时，先切换为活动 View，再执行观察/操作；完成后恢复后台状态。
- Fetch/WebSocket 应继续由 Chromium 网络栈工作；需要单独确认定时器降频不会破坏产品依赖的轮询/心跳。对重要心跳应优先使用 WebSocket/事件，而不是依赖 50ms timer。

注意：这只是测试方向，不是批准直接改生产代码。下一步先写 A 动态调度测试计划和验收标准，重点测前台 60 FPS、后台 rAF 分布、JS timer、Fetch/WebSocket、Agent 激活恢复延迟、CPU/RSS；同一负载至少三轮。只有通过后才考虑实现。

## 决策

C 不再作为默认宿主方向；暂不继续投入 C 的功耗优化。C 已证明独立后台渲染可达 60 FPS，但这不是用户的主要需求；其节流机制要么不够省电，要么把后台页面压得过低，并且单窗口集成仍有阻碍。
