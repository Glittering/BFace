# Findings — DeepSeek V4 DSML 未识别

## 现象

用户（m11681）贴出的回复是 DeepSeek V4 的 DSML 工具调用：

```
<｜｜DSML｜｜ calls>
<｜｜DSML｜｜ invoke name="shell">
<｜｜DSML｜｜ parameter name="command" string="true">cd ... && cat > COLD_START_PLAN.md <<'EOF' ... EOF</｜｜DSML｜｜ parameter>
</｜｜DSML｜｜ invoke>
</｜｜DSML｜｜ calls>
```

它被 BFace 当成普通聊天文本，没有调用 `shell`。

## 根因

`src/main/ai_agent_protocol.js` 原先只支持 DeepSeek V3.2 的旧 DSML：

```
<｜tool▁calls▁begin｜><｜tool▁call▁begin｜>function<｜tool▁sep｜>{...}<｜tool▁call▁end｜><｜tool▁calls▁end｜>
```

用户这条是 **DeepSeek V4 的 DSML**（`dsml_token = "｜DSML｜"`，`<... tool_calls>` + `<... invoke>` + `<... parameter>`，`string="true|false"` 决定值是原文还是 JSON）。经过网关时反解码器又把它变成了 mashed/mangled 形式：双竖线、`calls` 而不是 `tool_calls`。

参考：
- https://huggingface.co/deepseek-ai/DeepSeek-V4-Pro/raw/main/encoding/encoding_dsv4.py
- https://github.com/bestony/pi-dsml （README 说明 grammar；`request.ts` 处理 mangled form）

严格来说这不只是“DSML 兼容性不行”：**旧格式兼容，新格式未兼容；而且 BFace 把未识别的回复静默转成了 `chat`，从 UI 上看不出解析失败**。

## 修改

`src/main/ai_agent_protocol.js`：

- `dsmlAttr(attrs, name)` — 从标签属性里取 `name` 值。
- `parseDsmlV4ToolCalls(text)` — 支持 `<｜DSML｜tool_calls>` / `function_calls` / `calls`、单个/多个 `invoke`、`parameter name string="true|false"`；`false` 结果 `JSON.parse`，true/缺省保留原文；容忍 `<<｜DSML｜｜ ...>` 双杠/缺字变体；只接受有关闭标签的块。
- `parseListenableReply` 现在先跑 V4 候选，再与旧 JSON / V3.2 DSML 候选一起选最后一个可用工具调用。

`tests/test_ai_agent.js` 新增 `A-2h`：
- mangled `<｜｜DSML｜｜ calls>` + 多行 heredoc shell 工具（`timeout_ms` 用 `string="false"` 测数字）。
- canonical `<｜DSML｜ tool_calls>` + `get_tree query=搜索`。

## 证据

- 修复前：`parseListenableReply(sample)` → `{kind:'chat'}`。
- 修复后：同上 → `{kind:'tool', action:{name:'shell', args:{command:<137 字符原文>, timeout_ms:5000}}}`；命令逐字相等。
- `npm test`：**162 files / 2743 tests passed**，日志 `/tmp/bface-dsml-v4-tests.log`（EXIT 0）。
- `src/main/ai_agent_protocol.js:436`、`tests/test_ai_agent.js:412`。

## 未做 / 已知边界

- 截断的 V4 DSML 块不解析（与 V3.2 旧解析的 truncated fallback 不同）——收到完整回复才处理时通常不会遇到。
- 不匹配的 `string` 值按原文返回，不抛错。
- 未重新打 DMG / 安装 / 发版。本轮仅代码 + 测试。

## 提示词优化（m11882）

旧提示词 3086 字符，同时宣传 OpenAI `tool_calls`、`function_call`、Anthropic `tool_use` 和简写四种形状，又说“优先用 OpenAI 通用形状”——模型收到的选择太多，还给 DSML 留了自由发挥空间。

新提示词 2295 字符（约少 26%）：
- 只宣传一种 canonical 形状：Markdown json 代码块里的 `{"tool":"工具名","args":{...}}`。
- 明确“这是纯文本协议；不要假设存在原生工具通道，不要输出 DSML/XML 标签或平台自带的 tool_calls”。
- 保留所有有事故背景的护栏：shell 不是云沙箱、操作双面/操作电脑开关、open_url 保留原页、JSON 反斜杠转义、每次一个工具、完成即止。
- `buildToolResultMessage`、`buildInvalidJsonRetryMessage` 的提醒同步改成同一标准形状，不再提 OpenAI/Anthropic 备选。
- 解析器仍兼容其余格式；只是不再把它们写进提示词。
- `tests/test_ai_agent.js` A-1 更新并加入 `prompt.length < 2500` 与 retry message 断言。全量 `npm test`：162 files / 2743 tests passed。

## 补：V4 `args` 单参数包 JSON 的形式（m12494）

- 用户又贴出两条被漏掉的 DSML：`invoke name="act"` / `invoke name="js"`，参数不是
  直接平铺（`query`、`command`……），而是单个
  `<parameter name="args" string="true">{"action":"click","target":"e:button-236"}</...>`。
- 复现：`parseListenableReply` 对原始回复返回 `{kind:'invalid',error:'empty_js'}`。
  根因：`parseDsmlV4ToolCalls` 把 `args` 当成普通参数名，结果是
  `{args:'{"js":"..."}'}`；`parseNamedToolCall('js', …)` 取不到 `args.js`。
  这个形状是“一个名为 args 的 string 参数承载整包 JSON”，不是工具本身的参数名。
- 修复：新增 `unwrapDsmlArgs(args)`。当 V4 这次调用只有一个参数、且名字是
  `args`/`arguments` 时，把字符串 JSON.parse（或已是对象则直接用）；解析失败报
  `invalid_json`/`invalid_args`。`parseDsmlV4ToolCalls` 在 `parseNamedToolCall`
  前调用它。直接平铺的旧写法（`query`/`command` 等）不受影响。
- 回归：A-2h 增加 `js` 的 `args string="true"` 与 `act` 的 `args string="true"`
  两种真实失败形态。用实机最后一条 DSML 原文验证，解析成
  `{kind:'tool',action:{type:'tool',name:'evaluate',args:{js:"(()=>{…})()"}}}`。
- 全量 `npm test`：162 files / 2745 tests passed（`/tmp/bface-dsml-args-tests.log`）。

## 附：步骤 1 后等待“下一条消息”——chat 确认过早

- 实机：tab3 有 1 步记录（evaluate 工具结果已回填），最新回复含完整 `js` 工具 JSON，
  但界面状态变成「监听中 · 等待你的下一条消息」。实机原文 `parseListenableReply` → tool，
  因而并非解析器失败。
- `src/main/ai_agent.js` 的 `handleReply` 仅在 `kind==='chat'` 时把文字置成
  `监听中 · 等待你的下一条消息`；工具分支会置 `已回填 … · 等待回复`。因此这一状态说明
  循环曾把该回复判为 chat（很可能读到流式初始的不完整文本 + streaming=false）。
- 旧 `ensureLoop` 在 `handleReply` 前 `s.seen.add(next.id)`；一旦半截文本被认成 chat，
  同一 DOM 节点的后续 JSON 永不再消费。修：`chatAcks`（id→文本）做临时确认，
  文本变了重新评估；只有非 chat 结果才 `seen.add(id)`；reset/baseline 清空。
  A-43 在旧代码上失败、修复后通过；全量 162/2746 passed。
