# Findings

## 监听按钮的现状与语义

- `startListening` 设置 `listening=true`、重置基线/epoch，然后跑循环；它本身
  不发送。`injectPrompt` 在 `listening=false` 时直接返回 `not_listening`。
  也就是说注入必须有开始监听这一前置步骤。
- `stopListening` 不是简单切一个布尔值：清 pendingInject/pendingGoal、
  `epoch+1`、`busy=false`、`needsBaseline=true`、中止会话 shell、
  关闭会话 computer、清 `expectReply`，然后显示已停止监听。
- `setSystemEnabled(false)` 只 `abortSessionShell`；
  `setComputerEnabled(false)` 只 `closeSessionComputer`。两者都不会停止
  监听循环，也不会清空待注入/已入队内容；`read_page/get_tree/act/js/...`
  这类网页工具本来就不受这两个开关限制（只有 shell/computer 被 gate）。
  因此「取消两个勾选」≠「停止监听」。

## 建议

- 「开始监听」可以去掉：注入时自动 `listening=true` 并进入循环，点击
  「注入提示词」就是开始。若重新点注入，重新发送提示词即可。
- 「停止监听」应保留：它是停止循环、取消排队、终止正在运行的 shell/computer
  的总闸。缺少它，用户若只关掉两个权限，监听循环仍会解析回复并继续调用网页工具。
- 若用户坚持只要两个权限开关，就需要重新定义「两个都关 = 停止执行」，这会
  失去「只听/只操作网页」而不授权本机的使用方式。

## 发送间隔实现

- `src/shared/ai_pacing.cjs`：`secondsToCents`、`normalizeSendPacing`、
  `sampleSendDelayMs`。随机值在 `[interval-jitter, interval+jitter]` 的
  `interval+jitter-low+1` 个 0.01 秒刻度里等概率取一个；端点可取，
  例如 5±1 → 4001 个整数分点，4000ms…6000ms，步长 10ms。
- `src/main/ai_agent_settings.js`：`createAiAgentSettingsStore` 读/写
  `{version:1, sendInterval, sendJitter}`，校验失败不改内存态。
- `src/main/ai_agent.js`：`stateFor` 增 sendInterval/sendJitter/pacingError；
  `deliverPrompt` 等待并显示「等待发送间隔 · X.XX 秒后发送…」；
  `updateSendPacing` 保存并清所有会话 pacingError；`handleUi` 处理 set_pacing。
- `src/preload/ai_agent_ui.cjs`：新增发送间隔/随机 ± 输入与保存按钮；错误提示
  变红，键盘 Enter 也保存；`send(action, extra)` 可带额外字段。
- 等待被切成 ≤250ms 片段，停止/重启后旧 epoch 的循环会尽快退出。
- 测试：pacing 3；agent 54（A-45 4000/6000ms、A-46 3600s 等待中停止重开）；
  UI 22（UI-7b）；全套 163 files / 2755。
- 实机验证注意：控件在 closed shadow root 内，`ui.evaluate` 读不到 shadowRoot，
  `ui.get_tree` 也不包含这些节点。点击 panel 必须用宿主元素的 data-ai-id +
  屏幕坐标（OCR 的 y 轴以底边为原点）；输入时先 CDP 点击字段，再用
  `document.execCommand('selectAll')` / `insertText` 写入 shadow 内的焦点输入框。
  保存点击后主进程状态回推，提示更新为 4.00–6.00 秒随机，设置文件已写入。
