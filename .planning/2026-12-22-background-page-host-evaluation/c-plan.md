# C 方案充分测试计划

## 边界
本阶段只验证 Electron 层的 C 宿主可行性：一个可见前台 BrowserWindow + 每个后台页面一个独立、show:false 的 BrowserWindow。使用独立 Electron 进程、独立 user-data-dir、独立本地 fixture；不改 src/ 生产代码，不连接或关闭用户正在使用的 BFace 实例。

本测试不能冒充 BFace 产品集成验收：现有 PageManager 仍管理 WebContentsView，C 尚未接入标签页生命周期、工具路由和 UI。

## 测试矩阵与验收标准
1. 多页面隔离：六个不同 origin 后台页面分别承载媒体、上传、下载、JS/Fetch/WebSocket、Canvas 2D/WebGL、Canvas 游戏；所有窗口独立创建，主窗口保持可见和焦点。
2. 后台调度：前台静态页面与前台 Canvas 页面两个阶段，后台 Canvas/Game rAF 均值 >= 55 FPS；后台 timer、Fetch、WebSocket 持续推进。
3. 媒体：后台视频可播放、currentTime 推进；音频策略如实记录，不把 muted autoplay 等同用户授权播放。
4. 文件：下载通过 Electron will-download 真实落盘并校验字节；上传通过 Chromium DevTools Protocol 的 DOM.setFileInputFiles 选择文件，服务端回读校验文件名/长度/内容。
5. 输入与视觉：对隐藏 WebContents 发送鼠标/键盘输入并由页面事件回读；每个后台窗口 capturePage 非空；主窗口焦点不得被后台窗口抢走。
6. 浏览器能力：覆盖 window.open 拦截/新窗口创建回调、权限请求回调、窗口隐藏/恢复、单个后台窗口关闭重建、其他页面存活。
7. 稳定性与资源：至少 120 秒运行；每 10 秒采样页面计数器和进程组 CPU/RSS/Renderer/GPU 数；无意外退出、崩溃或其他页面连带失效。
8. 可重复性：完整集成测试至少连续三轮；每轮使用独立临时目录和端口。单轮通过不视为最终通过。

## 证据分级
- PASS：有页面/服务端/文件系统/进程状态可回读证据。
- PARTIAL：能力存在但受系统权限、自动化手势或宿主策略影响，未达到真实用户路径。
- FAIL：在隔离条件下可重复失败。
- NOT TESTED：当前 harness 无法代表真实产品集成，不能推断为支持。

## 后续决策门槛
C 只有在功能矩阵、生命周期、三轮稳定性和同负载 A/C 资源对照完成后，才可进入架构决策。即使 Electron 层测试通过，仍须单独设计 PageManager/WS/MCP/窗口关闭与恢复的产品集成测试。
