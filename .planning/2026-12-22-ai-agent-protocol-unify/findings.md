# Findings

- 原实现 `parseListenableReply` 只在整条文本是 JSON 或单个 json 围栏时解析为 tool；说明文字+JSON、两段说明+JSON 都按 `chat`，因此 `handleReply` 在没有执行任何工具的情况下标回“监听中·等待下一条消息”。这正是用户观察到的“每句话都说继续”。
- 原 `parseAgentAction`/`parseAgentActionObject` 只认识 `{tool,args}`；不支持 OpenAI `tool_calls/function_call`、Anthropic `tool_use` 或 DSML。
- DeepSeek DSML 的 `tool_calls` 外层是 `<|tool_calls_begin|>`/`<|tool_calls_end|>`，内部每个 call 由 `<|tool_call_begin|>`/`<|tool_call_end|>` 包裹，payload 含 `<|tool_sep|>` 和 JSON `{name,arguments}`。模型常见输出会把 `|` 变全角 `｜`、空格插在分隔符中把 `_` 变成 `▁`，解析前需归一。参考 HF `deepseek-ai/DeepSeek-V3.2-Exp` README。
- `handleReply` 的 chat 分支直接 `pushState` 返回；invalid 分支最多重试一次；tool 分支执行后回填 `buildToolResultMessage`；final 分支继续监听。因此只需要扩 `parseListenableReply` + 更新 prompt/回填格式，不需要动状态机。
- 旧测试 A-18 断言“说明+JSON不执行”，A-30 断言整条 JSON 限制，已按新语义更新。`open_url` 直接调用 `openSessionTab`，不计入 harness `toolCalls`；A-18 改为断言 `state().target.url`。
- 选“最后一个合法候选”而不是“最后一个候选”：已实测并加回归，避免说明后附带的反例/坏示例把可执行调用遮蔽。
- 回填 JSON 宽度：`buildToolResultMessage` 在不超过 `MAX_TOOL_RESULT_TEXT` 时用 2 空格缩进和 ```json 围栏；超长仍走紧凑合法 JSON。LLM 输出侧通过提示词要求 ```json 代码块+2空格缩进，不在 vendor 聊天 DOM 上注入格式脚本（避免为四家 UI 做脆弱的 DOM 改写）。
