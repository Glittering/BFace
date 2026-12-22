# 执行记录 — 后台页面运行与执行宿主架构评估

## 2026-12-22 初始状态

- 代码库：/Users/Zhuanz/Documents/trae_projects/ai-browser
- 分支：main；计划建立时 HEAD：00935d0。
- 项目版本：BFace 3.5.1；Electron 45.5.0；macOS 27.3；Apple M4；24GB RAM。
- 工作区存在用户未跟踪文件 AGENTS.md；不触碰、不提交。
- 当前 PageManager：活动页 native View visible=true；后台页仍 attached、visible=false；后台 WebContents 不销毁；页面创建时 setBackgroundThrottling(false)；后台 screenshot 自动选择 surface。
- 已有证据：PageManager/contract/imports 462 PASS；corner compositing PASS；shot_ws 31 PASS；compositing_ws 33 PASS；Doubao/DeepSeek 未登录页面切换 10 轮通过；后台真实页面 screenshot 成功。
- 仍待验证：真实登录内容、主题双向切换、长时间运行、resize/fullscreen、媒体/弹窗/下载回归。
- 必须区分“整个 BrowserWindow 隐藏”和“后台标签页隐藏”。
- 本轮仅建立计划和矩阵，不改生产渲染代码。

## Phase 0 — 待执行

- [ ] 检查现有 background E2E 覆盖和缺口。
- [ ] 运行相关单测/E2E，重建当前 A 基线。
- [ ] 建立跨宿主独立 fixture 与资源采样器。
- [ ] 输出 A 方案能力、延迟和资源数据。
