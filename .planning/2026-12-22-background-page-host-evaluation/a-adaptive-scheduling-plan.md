# A 方案动态调度验证计划

## 目标与产品边界

保留 A 的单一主 BrowserWindow + 多个 WebContentsView。所有页面都属于同一个主窗口；只有当前用户活动页面显示，其余页面不显示。后台页面不要求长期 60 FPS：20–30 FPS 可接受，低于此值也要结合 Agent 的实际观察/操作节奏评估。前台页面必须保持正常 60 FPS。

后台页面的普通 JS、网络请求、WebSocket 不应被整体暂停。Agent 操作某个页面时，需要能让该页面及时恢复到正常响应状态；操作结束后恢复低功耗后台状态。不得为每个后台页面创建独立 BrowserWindow。

本阶段只做测试与调度行为验证，不改 src/ 生产代码，不连接或关闭用户正在使用的 BFace 实例。

## 已知证据与待解决问题

- A 六页 120 秒基线：平均 CPU 约 22.2%，RSS 约 1.686 GB；后台 Canvas/Game 混合平均约 21 FPS。
- A 受控 rAF 测试：前台静态页面时后台 Canvas/Game 约 3.83 FPS；前台 Canvas 页面时后台约 64.23 FPS。说明隐藏 View 的 rAF 会受前台合成内容影响，不能把 21 FPS 平均值理解为稳定 20 FPS。
- A 动态切换 backgroundThrottling：设为 true 时 visibilityState 变 hidden，rAF 停止、timer 降频；Fetch/WebSocket 仍可推进。设回 false 后 rAF/timer 恢复。
- C 低功耗测试说明：普通隐藏 BrowserWindow 的 throttling 开关没有合适中间档；showInactive 后 hide 会让 rAF 归零且 50ms timer 约 1Hz。因此不继续以 C 为默认方向。

## 测试矩阵

所有候选都在独立 Electron 测试进程中运行，使用本地不同 origin fixture；不启动/关闭用户正在使用的 BFace 实例。对照相同六类页面和相同前台负载：静态网页、Canvas 动画网页。

### A-1：当前基线

- 活动 View 可见；其他 View 隐藏并保持 WebContents 存活。
- 记录前台 60 FPS、后台 rAF 分布、timer、Fetch、WebSocket、CPU/RSS/GPU、进程数。

### A-2：后台 throttling 开关

- 对隐藏 View 保持 backgroundThrottling=false。
- 对隐藏 View 启用 backgroundThrottling=true。
- 测量 rAF、50ms/250ms/1s timer、Fetch、WebSocket、页面状态和 CPU。
- 明确区分“JS 没有停止”和“timer 被压到 1Hz”；不把后者当作正常 JS 运行。

### A-3：隐藏/可见与 z-order 组合

- 对照隐藏 View setVisible(false)。
- 测试后台 View setVisible(true) 但保持在活动页面下层（不改变用户看到的页面），观察是否能得到更稳定的 20–30 FPS，以及是否导致额外合成/CPU/GPU 成本。
- 任何像素遮挡、点击命中或圆角合成变化均记录为阻断项；不得只凭 DOM/bounds 判定视觉正确。

### A-4：Agent 激活/恢复

- 后台页面运行 JS/Fetch/WebSocket/Canvas/Game。
- 模拟 Agent 准备操作：切换目标 View 为活动 View，测量 rAF 恢复、首张可用截图、输入事件回读耗时。
- 操作结束后恢复用户活动 View，验证后台任务继续运行。
- 同时保持用户主窗口焦点与正常鼠标操作，不允许后台调度抢焦点。

## 验收标准

1. 前台活动页面稳定 55–60 FPS；切换前后无白屏、闪烁、错误点击层或圆角裁切回归。
2. 后台 JS 执行、Fetch、WebSocket 不停止；timer 频率必须如实报告。若 50ms timer 被压到约 1Hz，该模式不得作为通用后台默认值。
3. 后台 rAF 的平均值、中位数、P10/P90 均报告；目标是常见负载落在 15–30 FPS 左右，不以单一平均数掩盖长时间 0–4 FPS 区间。若无法稳定达到，需证明 Agent 只在激活后依赖帧率，且激活恢复足够快。
4. Agent 激活后 500ms 内恢复可用截图和输入；目标页面恢复到前台帧率。该阈值需通过三轮测试验证。
5. 后台任务切换不丢 WebSocket 消息、不丢 Fetch 结果、不丢页面状态；前台用户操作不受影响。
6. 同六页负载下，CPU/RSS/GPU 与 A 当前基线比较；不能为了追求后台帧率引入接近 C 的持续 CPU 成本。
7. 至少三轮重复；每轮 120 秒；所有报告保留原始 JSON 与日志。
8. 本阶段所有结果先写报告。只有测试证明某种调度策略满足上述目标后，才另开实现阶段；不直接修改生产代码。

## 决策门槛

- 若 A 的隐藏 View 在不启用全局 backgroundThrottling 的情况下，后台 JS/网络持续、图形负载可接受、Agent 激活恢复及时且 CPU 明显低于 C，则保留 A。
- 若某个 throttling 模式使 timer/网络相关行为过度降频，则排除该模式，不以节能为由牺牲正常网页行为。
- 若 setVisible(true) 下层方案增加功耗或破坏像素/点击层，则排除，不为获得 60 FPS 而保留多余合成层。
- 只有出现可重复、可解释且达到验收标准的证据，才允许调整本计划。
