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
