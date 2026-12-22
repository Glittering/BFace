# 后台页面宿主对照测试矩阵

| 维度 | A attached/hidden View | B detached View | C hidden BrowserWindow | D Offscreen | E 屏幕外 Window | F 混合按需 |
|---|---|---|---|---|---|---|
| WebContents/Session 身份 | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 |
| Cookie/localStorage/IndexedDB | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 |
| JS timer | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 |
| requestAnimationFrame | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 |
| WebSocket/Fetch | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 |
| document.visibilityState | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 |
| DOM/AX/CDP | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 |
| capturePage/paint | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 |
| CDP screenshot | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 |
| DOM click/type/scroll/upload | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 |
| sendInputEvent mouse/key | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 |
| Focus/IME/selection | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 |
| Canvas/WebGL | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 |
| Video/Audio/WebRTC | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 |
| window.open/dialog | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 |
| 文件选择/下载 | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 |
| 前台焦点/鼠标隔离 | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 |
| 100 次切换稳定性 | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 |
| CPU/RAM/GPU/能耗 | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 |
| 生命周期/崩溃恢复 | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 |

状态定义：
- 完全支持：当前平台/版本实测通过，无关键限制。
- 有条件支持：通过但存在节流、焦点、首次绘制、格式、平台或主线程限制。
- 不支持：API/架构不能满足或实测失败。
- 未测：没有可靠证据，不得推断。

每条测试记录：方案、用例 ID、配置、动作、页面侧回读、Electron 侧回读、截图/日志、耗时、CPU/RSS/GPU、结果和限制。
