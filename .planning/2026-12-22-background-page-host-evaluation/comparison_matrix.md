# 后台页面宿主对照测试矩阵

状态定义：
- **通过**：当前平台/版本下该项已实测通过。
- **有条件**：有明确前置条件、性能限制或失败回退。
- **失败**：实测不能满足该项。
- **未测**：没有可靠证据，不得推断。

| 维度 | A attached/hidden View | B detached View | C hidden BrowserWindow 自有 WebContents | D Offscreen | E 屏幕外 Window | F BaseWindow + View 迁移 |
|---|---|---|---|---|---|---|
| WebContents 身份 / JS heap | 通过（不迁移） | 有条件 | 通过（独立 WebContents） | 通过（独立 WebContents） | 通过（独立 WebContents） | 通过，3 轮 × 100 次 |
| Cookie / localStorage / sessionStorage | 部分测 | 部分测 | 部分测 | 部分测 | 部分测 | 通过，迁移后回读 |
| IndexedDB / Service Worker | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 |
| JS timer | 通过；可动态节流 | 通过 | 通过 | 通过 | 通过 | 有条件；冷启动和宿主状态影响 |
| requestAnimationFrame | 有条件：首帧后可运行；冷隐藏新页首次截图前为 0 | 有条件 | 通过；取决于 show/hide 与 throttle | 通过，测试配置约 30 FPS | 通过 | 有条件：首帧后迁移可运行，冷启动隐藏页未证实 |
| Fetch / WebSocket | 通过 | 通过 | 通过 | 通过 | 通过 | 通过，迁移后连接保持 |
| document.visibilityState | 有条件：与 throttle / 首帧状态有关 | 有条件 | 有条件：show:false 与 show→hide 结果不同 | visible | visible | 有条件；hidden host 中可仍报告 visible |
| DOM / CDP Runtime | 通过 | 通过 | 通过 | 通过 | 通过 | 通过，迁移前 attach 的 CDP session 保持 |
| capturePage / surface | 有条件：首次隐藏加载可能无 surface；首帧 warm-up 后通过 | 有条件 | 通过 | 通过 | 通过 | 有条件：冷启动无首帧时失败；先渲染后迁移通过 |
| CDP screenshot | 通过；冷隐藏页首次截图约 1.7 s | 失败/超时（本轮） | 通过 | 通过 | 通过 | 通过，迁移后 session 保持 |
| 鼠标 / 键盘输入 | 通过；hidden View 实测落地 | 通过 | 通过 | 通过 | 通过 | 有条件：后台 View setVisible(true) 后通过 |
| 前台焦点隔离 | 通过（既有 E2E） | 未测 | 通过（本轮） | 通过（本轮） | 失败风险：窗口仍 visible 且可抢焦点 | 通过，3 轮回读焦点仍在主窗口 |
| Canvas / WebGL | 通过 | 通过 | 通过 | 通过 | 通过 | 未测 |
| Video / Audio / WebRTC | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 |
| window.open / dialog | dialog 通过；popup 未测 | 未测 | 未测 | 未测 | 未测 | 未测 |
| 文件上传 / 下载 | 上传通过；下载未测 | 未测 | 未测 | 未测 | 未测 | 未测 |
| 100 次切换稳定性 | 不适用 | 未测 | 不适用 | 不适用 | 不适用 | 通过，3 轮 |
| CPU / RAM / GPU / wakeups | 短时样本；需有效 60s A 基线 | 短时样本 | 60s：Tab CPU 1.95%、RSS 324 MB、wakeups 241/s；GPU CPU 2.78% | 60s：30 FPS，Tab CPU 1.08%、RSS 258 MB、wakeups 124/s；GPU CPU 2.78% | 短时样本 | 未完成可比长采样 |
| 生命周期 / 崩溃恢复 | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 |

## 已知量化观察

- 矩阵探针全量一次：9 种配置，3 项失败，集中在 B 的 CDP screenshot / surface freshness。
- F 迁移压力：3 轮，每轮 100 次；循环耗时约 24–31 ms；身份、状态、CDP、WebSocket、截图、输入均通过。
- A 冷隐藏新标签页：首次 rAF=0；第一次 CDP screenshot 约 1.67–1.69 s；第二次 surface screenshot 约 25 ms；截图后 rAF 开始增长。
- A 已初始化 hidden View 动态 throttle：true 时 rAF=0、timer 降频；false 时 rAF/timer 恢复；网络、截图和输入仍可用。
- C / D 60 秒资源采样：C 约 60 FPS，D 约 30 FPS；D renderer CPU/RSS/wakeups 更低，但 GPU RSS/wakeups 更高，帧率不同不能直接判定整体优劣。
- D 当前探针配置 setFrameRate(30)，输出 640×480；不能把该分辨率与普通窗口的 1280×896 直接比较而忽略 DPR。
- A 的 showInactive 长采样因测试窗口被遮挡、rAF 停止而作废；需要不被遮挡的可见窗口重新采样。

矩阵仍是阶段性证据。完整评分必须等到至少三轮方案矩阵、60 秒同负载资源采样和特殊能力测试完成后再给出。
