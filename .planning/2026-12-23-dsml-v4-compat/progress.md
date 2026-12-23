# Progress — DeepSeek V4 DSML 未识别

## 2026-12-23

- 09:41 用户贴出 DSML 原文（m11681），问为什么没识别。
- 09:42 用 `parseListenableReply` 复现：返回 `chat`。对照旧 V3.2 token 形态，确认是未覆盖的 V4 `tool_calls/invoke/parameter` + mangled `calls` 形式。查了 V4 编码器与 pi-dsml。
- 09:43 在 `src/main/ai_agent_protocol.js` 添加 `dsmlAttr`、`parseDsmlV4ToolCalls`，接入 `parseListenableReply`；在 `tests/test_ai_agent.js` 加 `A-2h`。
- 09:44 聚焦 A-2h 通过；`npm test` 162 files / 2743 tests 全绿，退出码 0。
- 09:45 写 `.planning/2026-12-23-dsml-v4-compat/{findings,progress,task_plan}.md`，准备提交。

## 当前状态

- 修改（未提交）：`src/main/ai_agent_protocol.js`、`tests/test_ai_agent.js`、`.planning/2026-12-23-dsml-v4-compat/`。
- 未打 DMG，未安装，未发布；用户尚未收到根因回复。
