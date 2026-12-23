# Task plan — DeepSeek V4 DSML 未识别

## 目标

用户贴出 `<｜｜DSML｜｜ calls>...<｜｜DSML｜｜ invoke name="shell">...`，在 BFace 里没有被识别。
查清与现有 DSML 兼容实现的关系，补上新格式，加回归测试，验证不影响现有工具协议。

## 步骤

1. 用 `parseListenableReply` 复现旧行为（应为 `chat`）。
2. 对照现有 V3.2 DSML 解析器与 DeepSeek V4 grammar。
3. `src/main/ai_agent_protocol.js` 增加 V4 DSML 解析（含网关 mangled 形式）。
4. `tests/test_ai_agent.js` 增加 A-2h：canonical `tool_calls` + mangled `calls`、`string="false"` 数字、多行 shell heredoc。
5. 全量测试。
6. 更新 planning 并提交。

## 不在本次范围

- 不改提示词，不新增工具。
- 不发布新版本，不改 UI。

## 第二轮（m12494）

1. 复现实机 351 字 V4 DSML → `invalid / empty_js`。
2. 支持 `args`/`arguments` 单参数 JSON 包（`string="true"`）；直铺参数保持。
3. A-2h 加 act/js 两个 args 包 shape；全量测试；提交、构建、安装、恢复页签。
