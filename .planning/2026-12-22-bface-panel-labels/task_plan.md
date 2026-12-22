# BFace 面板：操作页简化与开关改名

## 目标

用户要求（2026-12-22 23:30）：

1. “操作页”现在每个 agent 都能自己 list/switch/open/close 页面，是否还有用；
2. “本机命令”看不懂，改叫“操作双面”；下面的“电脑操作”改叫“操作电脑”。

## 落地

- [x] 确认语义并决定：保留“当前操作页”只读状态；删除“换一个”和 `next_target` 路径。
- [x] `src/preload/ai_agent_ui.cjs`：改文案、删按钮/CSS/事件；保留 `state.target` 展示。
- [x] 删除主进程已无入口的 `nextTarget` / `next_target` action。
- [x] 同步 `src/main/ai_agent_protocol.js` prompt、README、工具文案。
- [x] 同步 UI/agent 断言并全量测试。
- [ ] 提交、构建安装、实机核对新文案。
