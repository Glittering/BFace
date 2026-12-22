# A 架构 Agent 视觉渲染专项验证计划

日期：2026-12-22
范围：独立 Electron 测试进程；不改 src/ 生产代码；不连接或关闭用户正在使用的 BFace 实例。

## 问题与假设

验证 Agent 操作后台 Canvas/游戏/视频时，是否能在不切换用户当前页面、不抢用户焦点的情况下恢复必要渲染；并验证缩小渲染区域是否降低资源消耗。

候选布局：
- hidden：后台 View setVisible(false)，现有默认行为。
- offscreen：View 保持 visible，但 bounds 移到主窗口内容区之外。
- underlay：View 保持 visible，放在不透明活动页下方。
- activation：短时把目标 View 提到最上层，再恢复用户页面；记录窗口焦点和用户可见层状态。

渲染尺寸：
- full：1000x760。
- 640x360。
- 320x180。

媒体观测：
- 视频播放状态、currentTime、requestVideoFrameCallback 帧计数、视频解码尺寸。
- 对目标 WebContents capturePage，记录 PNG 字节数与图像 hash；多次截图 hash 变化作为可观察画面更新证据。
- Canvas/Game 同时记录 rAF 计数和绘制状态。

## 测试用例

1. hidden、offscreen、underlay 对照：静态前台，后台 Canvas/Game 和视频运行；记录 rAF、video frame callback、currentTime、截图 hash、CPU/RSS。
2. 三种布局都验证截图/输入；activation 期间不得改变 BrowserWindow 前台焦点。若需要将 View 置顶才能渲染，则明确标记为会影响用户画面的方案，不宣称无干扰。
3. full、640x360、320x180 依次运行相同 Canvas/Game 负载；比较 FPS、CPU、RSS、截图像素尺寸和内容可辨识性。
4. 每个 case 至少 20 秒 pilot；出现稳定候选后再做 3×120 秒长时验证。

## 验收标准

- 后台普通 JS、Fetch、WebSocket 继续推进；视频 currentTime 和帧回调分开统计。
- 用户当前页面截图/可见内容不变，窗口焦点不变，鼠标输入仍命中用户页面。
- Agent 目标页截图非空、画面帧持续更新、输入事件能回读。
- 320x180 只有在截图尺寸确实下降、画面仍足够 Agent 识别、资源指标可重复下降时才有意义；单纯缩小 View 的 CSS bounds 不等于降低 GPU 解码分辨率。
- 不以短时 CPU 单一值作为功耗结论；至少报告 CPU/RSS、renderer/GPU process 数和渲染帧率。
- 测试不通过或观测不足时保留现状，不修改生产代码。

## 当前边界

- offscreen bounds 可能被父 View 裁剪，不能假定它一定持续绘制；必须实测。
- underlay 即使被不透明 View 遮挡，也可能持续绘制并增加 CPU/GPU 成本。
- 视频解码、视频帧回调、页面截图和显示器最终合成是不同层次，分别报告。