# AI agent 协议兼容与自动续跑

## 用户诉求（2026-12-22 m09427）

1. AI 回复中文+JSON（或代码块）时也能提取工具调用并自动执行，不再卡在“等待下一条消息”；最终可直接回答或 final。
2. 优先使用行业通用调用格式（OpenAI tool_calls/function_call，兼容 Anthropic tool_use），降低模型格式负荷。
3. DeepSeek 的 DSML 工具调用自动归一/转换后执行。
4. JSON 在页面/回填中格式化，清晰可读。

## 目标

- 只改协议解析与提示词/回填消息；不改模型输入框、监听状态机、工具执行语义。
- 保持一条回复最多执行一个工具；final 只完成当前任务、监听不退出。
- 保持旧 `{tool,args}` JSON 兼容。

## 已做

- `src/main/ai_agent_protocol.js`：新增 OpenAI / Anthropic 归一；混排文本/围栏里最后合法工具调用提取；DSML 归一；工具结果 fenced pretty JSON；提示词更新。
- `tests/test_ai_agent.js`：更新旧严格语义测试，新增标准格式+DSML+混排最后有效候选+pretty 回填断言。
