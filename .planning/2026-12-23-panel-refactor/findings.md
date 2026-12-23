# Findings — BFace 监听面板重构

## 旧界面问题

- 同一个监听状态出现两次（标题栏 chip 与面板状态条），「当前操作页」又单独占一行。
- 两块整行红色开关（操作双面/操作电脑）视觉权重最高，压过了注入与监听主操作。
- 发送间隔的「间隔 ± 随机」需要心算区间（4.25–6.75），还要点保存，反馈慢。
- 与用户真实心智不符：大家想的是「最小等多久、最大等多久」，不是中心值加减浮动。

## 新结构依据

- 标题行承载状态（未监听/监听中/处理中）和当前操作页，状态色跟随状态：
  监听中绿、处理中蓝、未监听灰；标题省略号保护长页面标题。
- 发送间隔在权限按钮上方：它和「每次发送前等待…」提示是一组高频输入。
  两个 50px 输入框 + 中间 `–` + 单位 秒。
- 权限变成一行等宽 checkbox 风格按钮（`role` 仍由 `aria-pressed` 表达），
  28px 高、蓝色勾选、无红色。
- `.pacing` 不再有大边框盒；整体以间距和细线分组，保持紧凑（面板 258px 宽）。

## 数据/事件链

- `src/shared/ai_pacing.cjs`：`normalizeSendPacing({min,max})` 校验
  `invalid_min` / `invalid_max` / `min_exceeds_max`。0–3600 秒，最多两位小数。
  `sampleSendDelayMs({min,max}, random)` 把整分数端点等概率映射到毫秒，含两端。
- `src/main/ai_agent_settings.js`：v2 持久 `sendMin/sendMax`；旧 `sendInterval/sendJitter`
  自动换算为 `interval-jitter` 到 `interval+jitter` 两端点。
- `src/main/ai_agent.js`：`sendPacing={min,max}`；状态推送 `sendMin/sendMax`；
  `deliverPrompt` 在 `max > 0` 时调用采样等待。错误消息改成最小/最大语义。
- `src/preload/ai_agent_ui.cjs`：两个输入框的 `change` → `set_pacing`；`editingPacing`
  用 focusin/focusout 防止状态刷新覆盖正在编辑的数；`pacingError` 显示时保持用户输入。

## 实机验证（2026-12-23，安装 392cc4c 后的 3.5.2）

- 标题行右侧合并为 `未监听 · 盘中宝`（截图中当时选中的操作页），
  状态条、间隔、权限、主按钮顺序与字号正常；输入框 58px 能完整显示 `3600.00`。
- agent widget 是 closed shadow root，`ui.get_tree` / `document.querySelector` 看不到内部
  输入框。验证时用 host 的坐标点击（min 1120,149；max 1193,149）聚焦，
  `document.execCommand('selectAll'/'insertText')` 写入，再用 `ui.act press Tab` 触发真实的失焦 `change`。
- `sendMax=6.00` → `~/.ai-browser/ai_agent_settings.json` 立即（无保存按钮）变成
  `version:2, sendMin:0, sendMax:6`；提示变为「每次发送前等待 0.00–6.00 秒」。
- `min=7.00, max=6.00` → 红字「最小间隔不能大于最大间隔」，保留用户输入，设置文件不变。
- 改回 `0.00/0.00` → 磁盘为 `version:2, sendMin:0, sendMax:0`，提示恢复
  「0 秒 = 不等待；精确到 0.01 秒」。
- 截图证据：`/tmp/bface-panel-refactor-max6-blurred.png`、`/tmp/bface-panel-refactor-invalid.png`、
  `/tmp/bface-panel-refactor-restored.png`（及对应 `-crop.png`）。
