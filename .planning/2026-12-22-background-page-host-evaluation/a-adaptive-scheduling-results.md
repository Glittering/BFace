# A 方案动态后台调度试跑结果

日期：2026-12-22
范围：独立 Electron 测试进程；六个 WebContentsView；一个主 BrowserWindow；本地不同 origin fixture。没有修改生产代码，没有连接或关闭现有 BFace 实例。

## 测试实现

新增 `e2e/background_host_a_adaptive_probe.cjs`，对照三种调度：

1. `hidden`：与 PageManager `_raiseView` 一致，后台 View 保持 attached，`setVisible(false)`；背景不透明 backdrop 位于后台 View 与活动 View 之间。
2. `throttled`：相同结构，所有页面 `setBackgroundThrottling(true)`。
3. `underlay`：后台 View `setVisible(true)`，仍压在不透明 backdrop 下方，活动 View 置顶。

六页 fixture：静态前台页、前台 Canvas 页、后台 Canvas/Game 页、三个只运行 JS/timer/Fetch/WebSocket 的后台页。静态页和 Canvas 页各作为前台运行一半时间。每页有 50ms/250ms timer、Fetch 和 WebSocket 计数；Canvas/Game 页记录 rAF。Agent 探针切换到后台 Game 页，记录截图与输入回读耗时，再恢复原活动页。

## 短时试跑数据

这些是用于筛选策略的 pilot，不等同于计划中的三轮 120 秒验收。CPU/RSS 是同一台 Mac 上 Electron 进程组的代理采样，不是墙上功耗测量。

| 模式 | 时长 | 后台 Game rAF | 50ms timer | Fetch | WebSocket | CPU 平均 | RSS 平均 |
|---|---:|---:|---:|---:|---:|---:|---:|
| hidden | 12s | 静态前台约 2.3 FPS；Canvas 前台约 60 FPS | 约 20 Hz | 约 2 Hz | 约 3.3 msg/s | 24.6%* | 1,050 MB |
| underlay | 20s | 静态前台约 61.8 FPS；Canvas 前台约 60.4 FPS | 约 20 Hz | 约 2 Hz | 约 3.3 msg/s | 34.3% | 1,050 MB |
| throttled | 20s | 0 FPS（后台 rAF 停止） | 约 1 Hz | 约 1 Hz | 约 3.3 msg/s | 19.3% | 1,045 MB |

`* hidden` 的 12 秒样本包含启动阶段较高的首个 CPU 样本；稳定样本明显低于 underlay，但时长不同，不能把 24.6% 与 34.3% 当成严格同条件能效比。

### hidden：保留当前 A 行为

- 前台静态时后台 Game rAF 约 2.3 FPS；前台 Canvas 动画后，后台 Game 恢复到约 60 FPS。后台帧率受前台合成内容影响，既不稳定，也不保证落在 20–30 FPS。
- 50ms timer 约 20 Hz、250ms timer 约 4 Hz；Fetch/WebSocket 均持续增长，没有因为后台隐藏而停止。
- Agent 激活后台 Game 页：首张非空页面截图约 57ms，目标页键盘输入回读约 2ms；页面状态保留，切回原活动页成功。
- 该结果与之前 A 的 3.83 FPS / 64.23 FPS 探针方向一致；具体 FPS 因 fixture 和采样窗口不同，不直接混成一个均值。

原始数据：`evidence/A-adaptive/hidden-1797941948587.json`。

### underlay：后台 View 可见、压在 backdrop 下方

- 即使前台是静态页，后台 Game 也持续约 60 FPS；Canvas 前台时同样约 60 FPS。它没有形成 20–30 FPS 的中间档，而是把后台页面恢复成持续高帧率。
- 50ms timer、Fetch、WebSocket 与 hidden 模式相近；代价是更多后台绘制。20 秒 pilot CPU 平均约 34.3%，RSS 约 1,050 MB。
- Agent 激活截图约 48ms，输入回读约 2ms。
- View stack 实测顺序为后台页面 → backdrop → 活动页面，活动页置顶；所有 View 保持同一 bounds。该检查只验证了 Electron View 的可见标记、bounds 和 child 顺序。
- `BrowserWindow.capturePage()` 对包含原生子 View 的主窗口返回 0 字节，不能用它证明最终屏幕像素正确；当前环境也没有 Quartz 采集依赖。因此本轮没有完成屏幕像素级遮挡和真实鼠标 hit-test 验收，不能声称 underlay 的圆角/点击层已通过。

原始数据：`evidence/A-adaptive/underlay-1797941992821.json`。额外 6 秒 stack/focus 诊断：`evidence/A-adaptive/underlay-1797942259474.json`（该次运行中途窗口焦点发生变化，不用于资源比较）。

### throttled：后台启用 backgroundThrottling

- 后台 View 的 `document.visibilityState` 变为 `hidden`，rAF 停止。
- 50ms timer 和 250ms timer 都约 1 Hz；500ms 驱动的 Fetch 也降到约 1 Hz。WebSocket 服务端消息仍继续到达（约 3.3 msg/s），说明 WebSocket 连接本身没有停，但依赖 timer 的网页逻辑会被显著降速。
- 页面切为活动页后 rAF 恢复约 60 FPS；Agent 激活截图约 41ms，输入回读约 1ms。
- 这不满足“后台普通 JS/Fetch 不应被整体降频”的产品要求，不能作为通用后台默认策略。

原始数据：`evidence/A-adaptive/throttled-1797942026555.json`。

## 长时验收状态

曾启动计划要求的 3 × 120 秒 hidden 基线测试。约一分钟后，测试窗口不再是 macOS 前台应用（前台应用回到 Tabbit Browser），前台与后台 rAF 都随应用失焦而下降。为了不反复抢回用户焦点，主动停止该轮；它没有生成完整报告，不计为通过，也没有继续用自动抢焦点方式干扰用户。

因此，本轮**尚未完成**三轮 120 秒长时验收。需要稳定保持独立测试窗口前台，才能单独验证“BFace 在前台使用时”的完整 120 秒帧率分布。现有短时试跑足以排除两个候选策略，但不足以替代长时稳定性验收。

## 决策

1. **保留 A 的 hidden 行为作为默认。** 它在不主动节流的情况下保留约 20 Hz timer、Fetch 和 WebSocket；后台 rAF 会随前台合成负载变化，这是现有 Electron 多 View 合成路径的实际特性。
2. **排除 underlay 作为省电方案。** 后台页面变为持续约 60 FPS，CPU 代理值明显上升，没有得到目标 20–30 FPS 中间档；且屏幕像素/真实鼠标命中尚未验收。
3. **排除全局后台 backgroundThrottling=true。** 它把 timer 和 Fetch 压到约 1 Hz，虽能降低 CPU，但损害普通网页后台任务语义。
4. **保留按需激活 Agent 页面。** 目前短时探针中截图约 41–57ms、输入回读约 1–2ms，支持“Agent 真正需要操作时再激活，完成后恢复用户活动页”的方向。
5. 不修改生产代码，不改变单一主窗口架构。当前没有证据支持再引入隐藏 BrowserWindow 或 Offscreen 作为默认宿主。

## 尚未完成 / 后续

- [ ] 在测试窗口可稳定保持前台的条件下，补齐 hidden 模式 3 轮 × 120 秒；每轮记录 window focus，若失焦则标注并剔除对应帧率区间。
- [ ] 使用 macOS 原生窗口截图验证 underlay 的真实合成像素，并用真实鼠标事件验证 hit-test；当前 `BrowserWindow.capturePage()` 不包含原生子 View。
- [ ] 长时测试结束后再决定是否进入生产实现阶段。当前证据支持保留 A + Agent 按需激活，不支持把后台 View 常显或统一启用 backgroundThrottling。
