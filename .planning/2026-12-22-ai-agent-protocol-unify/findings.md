# Findings

- 原实现 `parseListenableReply` 只在整条文本是 JSON 或单个 json 围栏时解析为 tool；说明文字+JSON、两段说明+JSON 都按 `chat`，因此 `handleReply` 在没有执行任何工具的情况下标回“监听中·等待下一条消息”。这正是用户观察到的“每句话都说继续”。
- 原 `parseAgentAction`/`parseAgentActionObject` 只认识 `{tool,args}`；不支持 OpenAI `tool_calls/function_call`、Anthropic `tool_use` 或 DSML。
- DeepSeek DSML 的 `tool_calls` 外层是 `<|tool_calls_begin|>`/`<|tool_calls_end|>`，内部每个 call 由 `<|tool_call_begin|>`/`<|tool_call_end|>` 包裹，payload 含 `<|tool_sep|>` 和 JSON `{name,arguments}`。模型常见输出会把 `|` 变全角 `｜`、空格插在分隔符中把 `_` 变成 `▁`，解析前需归一。参考 HF `deepseek-ai/DeepSeek-V3.2-Exp` README。
- `handleReply` 的 chat 分支直接 `pushState` 返回；invalid 分支最多重试一次；tool 分支执行后回填 `buildToolResultMessage`；final 分支继续监听。因此只需要扩 `parseListenableReply` + 更新 prompt/回填格式，不需要动状态机。
- 旧测试 A-18 断言“说明+JSON不执行”，A-30 断言整条 JSON 限制，已按新语义更新。`open_url` 直接调用 `openSessionTab`，不计入 harness `toolCalls`；A-18 改为断言 `state().target.url`。
- 选“最后一个合法候选”而不是“最后一个候选”：已实测并加回归，避免说明后附带的反例/坏示例把可执行调用遮蔽。
- 回填 JSON 宽度：`buildToolResultMessage` 在不超过 `MAX_TOOL_RESULT_TEXT` 时用 2 空格缩进和 ```json 围栏；超长仍走紧凑合法 JSON。LLM 输出侧通过提示词要求 ```json 代码块+2空格缩进，不在 vendor 聊天 DOM 上注入格式脚本（避免为四家 UI 做脆弱的 DOM 改写）。

## 22:40 实机发现并修复：模板字符串吃了 `\s` 的反斜杠

- 混排解析实机成功：ChatGPT 输出“正文+```json read_page```”后，`parseListenableReply` 提取工具并调用 `read_page`；回填后页面显示“第 1 步 BFace 工具 read_page 返回…”。
- 但回填的工具结果两次都卡在 composer 里不发送（`window.__aiBrowserAsk` 键数 0、ce 文本长度 219、stop=false），30s 后回到监听；直接点“发送”才成功，说明问题是 `buildAutoSendScript` 没把自己填入的文本认成 `alreadyFilled`。
- 根因：`src/shared/ai_providers.cjs` 的 `buildAutoSendScript` 是 Node 模板字符串；里面写的是 `replace(/\s+/g, '')`，生成的浏览器脚本实际变成 `replace(/s+/g, '')`（只删字母 s，不删空白）。换行/空白因此无法归一；pretty 的 ```json 回填经 contenteditable 解析后 textContent 与 cfg.text 的空白不同（实测 ct197 vs tt175），于是每一轮都再返回 `need_type`，主进程最多 insertText 3 次后超时。
- 修复：源码里这两处改成 `\\s+`（生成脚本能看到 `/\\s+/g`）。修复后现场评估同一段文本：首次 `filled`，隔 220ms 后 `click:1120,648`；`window.__aiBrowserAsk` 键恢复（227 长）。新增 `AI-6f` 回归：contenteditable 填充后 `<p>` 块间 textContent 与 prompt 换行不同，也必须进入 filled 而不是 need_type。
- 这是已有缺陷，被之前“一行 JSON 的文本空白偶然相等”掩盖；本次 pretty 回填暴露。它不是另一个特例补丁，而是把原定“空白归一”的意图真正生成到位。

## 22:43 安装 c746f17 后的实机端到端
- 恢复 tab2=旧 ChatGPT 会话，tab3=about:blank；把 tab2 导航到 `/` 新聊天，host rect `[272,10,171.7,32]`。点 widget 的“注入提示词”（350,258）后，3045 字系统提示自动发出（不是手工点），ChatGPT 回复“好的，我等你说明具体目标…”。
- 发一条要求“一句话说明+单独 read_page JSON”的消息：3s 时 ChatGPT 回复“我先读取当前工作页。\n\nJSON\n{...read_page...}”（n=2），监听器**自动**执行 read_page，把结果填入 composer（ce=219），**无需人工点击**，4s 时 ce=1 且开始生成，6s 时 n=3，回复“当前工作页是空白页（about:blank）…请告诉我接下来要完成什么任务。”，7s stop=false。
- 这就是用户要的“AI 回文字+JSON也能自己继续”的端到端证据。截图 `/tmp/bface-protocolfix-tool-auto-continue.png`。
