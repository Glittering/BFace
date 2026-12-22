# C 方案测试结果

日期：2026-12-22  
环境：macOS，项目 Electron 45.5.0；独立 Electron 进程、本地 fixture、独立临时下载目录。  
生产代码：未修改。

## 1. 三轮 120 秒集成稳定性测试

测试脚本：e2e/background_host_c_full_matrix.cjs  
报告：evidence/C/run-1.json 至 run-3.json

| 轮次 | 断言 | 失败 | 平均 CPU | 峰值 CPU | 平均进程组 RSS | 峰值 RSS |
|---|---:|---:|---:|---:|---:|---:|
| 1 | 25 PASS | 0 | 54.57% | 62.4% | 1701.7 MB | 1715.8 MB |
| 2 | 27 PASS | 0 | 56.77% | 64.1% | 1683.2 MB | 1695.7 MB |
| 3 | 27 PASS | 0 | 53.80% | 65.7% | 1680.3 MB | 1692.8 MB |
| 平均 | 全部通过 | 0 | 55.04% | — | 1688.4 MB | — |

每轮均为六个不同 origin 的后台 BrowserWindow，加一个可见前台窗口；每 10 秒采样一次，持续 120 秒。稳定阶段进程数约 25，其中 Renderer 约 7、GPU process 约 3。

### 已验证通过

- 六个后台 BrowserWindow 均为 show:false，六页均加载完成；六个窗口的 capturePage() 均返回非空图像。
- 前台静态页面时，后台 Canvas 与游戏 rAF 三轮分别约 60.33/60.33、59.97/59.97、60.13/60.13 FPS。
- 前台 Canvas 页面时，后台 Canvas 与游戏 rAF 三轮分别约 60.33/60.33、60.20/60.20、60.07/60.03 FPS。
- 后台 timer 约 20 Hz，Fetch 约 4 次/秒，WebSocket 约 4 条/秒，120 秒阶段无页面 JS/网络错误。
- 后台视频每轮累计播放约 118.8–119.0 秒；通过隐藏页面的输入事件解除静音后，muted=false、paused=false。
- 上传文件 77,824 字节，服务端校验文件名、长度、内容一致。
- 下载文件 262,144 字节，真实触发 will-download 并完整落盘。
- 隐藏 BrowserWindow 的 sendInputEvent 鼠标和键盘事件均由页面侧计数器确认收到。
- 后台 window.open 能创建独立隐藏 BrowserWindow；弹窗没有抢焦点或显示出来。
- 隐藏主窗口再恢复时，后台游戏循环仍继续推进。
- 关闭并重建单个后台窗口，其他页面继续运行。
- 两轮额外执行了 forcefullyCrashRenderer()：均收到 render-process-gone（reason=killed），重建该页面后 JS/Fetch/WebSocket 恢复，其他后台页面继续运行。
- 120 秒期间前台宿主窗口保持可见；没有任何隐藏窗口取得焦点。

## 2. 资源成本

三轮六页 C 负载平均进程组 CPU 约 55.04%，平均 RSS 约 1.69 GB，进程数约 25（7 Renderer、3 GPU process）。

此前 A 六页不同 origin 干净基线：CPU 平均约 22.2%，RSS 平均约 1.686 GB，约 15 个进程（11 Renderer、1 GPU process）。

这不是严格等帧率的效率对照：A 的后台 Canvas/Game 在该基线中平均约 21 FPS，C 稳定约 60 FPS。C 用更高 CPU 换来了约三倍的后台图形帧产出；两者 RSS 总量接近，但 C 进程数量和 GPU process 数量更多。不能据此宣称 C 单位帧能耗更低，也不能把 CPU 差异全部归因于窗口本身。需要后续同样帧率/同样页面负载的 A/C/D 基准，才能做严格能效比较。

## 3. 仍未覆盖的项目

- 权限探针只验证了 navigator.permissions.query() 和 session permission check；没有真实触发权限请求回调（permissionRequests 为空）。摄像头、麦克风、地理位置、通知等权限仍未验收。
- 上传通过 CDP DOM.setFileInputFiles 选择文件，未验证原生系统文件选择对话框在隐藏窗口上的行为。
- 还未做真实网站长时间兼容性、登录态/下载策略差异、IME、拖放、剪贴板、显示器热插拔、窗口缩放/全屏等完整产品边界测试。
- 六页测试共用 Electron default session；没有验证每页独立 session / incognito partition 的隔离策略。
- 隐藏 BrowserWindow 中页面 document.visibilityState 仍报告 visible。这有利于后台页面持续渲染，但网页会误以为自己处于前台；兼容性与功耗策略需要单独评估。
- 当前测试只证明 Electron 隐藏窗口能稳定承载后台页面，不等于 BFace 产品集成已经通过。

## 4. C 的产品集成关键阻碍

额外探针：e2e/background_host_c_embed_probe.cjs

尝试将隐藏 BrowserWindow 的主 webContents 包装为 WebContentsView 并加入可见主窗口，Electron 45.5.0 明确拒绝：

options.webContents is already attached to a window

因此 C 的页面不能像普通 WebContentsView 一样直接从隐藏 BrowserWindow 搬进现有主窗口。若用户要求始终只有一个可见的圆角主窗口，C 不能直接替换 A。可能的产品路线只有重新设计显示层（例如独立内容窗口覆盖主 UI，或隐藏 BrowserWindow 内嵌一个可迁移的 WebContentsView，或走 Offscreen）；这些都属于不同架构，必须另行验证，不能把当前 C 结果当作已解决。

## 5. 当前判断

- 后台执行/图形可靠性：通过。C 是目前 A/C/D 中唯一经过三轮六页 120 秒稳定性验证、且在两种前台内容下都持续约 60 FPS 的方案。
- 资源：有代价。CPU 显著高于 A 的低帧率基线；内存接近，进程与 GPU process 更多。
- BFace 单窗口产品集成：未通过/未设计。关键 webContents 不能直接嵌入现有主窗口；独立窗口的显示、圆角裁切、焦点、缩放、DevTools 和窗口管理还没有完整方案。
- 决策：暂不替换 A，不改生产代码。C 保留为后台高帧率渲染候选；先解决“后台独立渲染、前台仍呈现为单一圆角窗口”的宿主/显示边界，再决定是否值得进入实现阶段。
