# Findings — 豆包发出工具 JSON 后静默停止

## 现场（tab20，2026-12-23 16:00 左右）

- URL `https://www.doubao.com/chat/38460705814611202`，title `BFace代理工具说明 - 豆包`。
- 页面有 4 条 assistant `[data-testid="receive_message"][data-message-role="assistant"]`；
  第 4 条 `data-message-id` 在子元素 `[data-message-id]` 上，值为 `64927744650347778`，
  `message_text_content` 的 innerText 长度 484，`[data-streaming="true"]` 在整个文档中为 0。
- 该条正文先解释 GitHub Pages 源，再给出：
  ```text
  json
  {"tool":"shell","args":{"command":"cd ... docs ...", ...}
  ```
  实际字符统计：`{` 2 个、`}` 1 个；`JSON.parse` 报
  `Expected ',' or '}' after property value in JSON at position 334 (line 1 column 335)`。
- 这是模型漏写外层 `}` 的 **语法错误**，不是 shell 命令本身的问题；第 1–28 步已正常往返。
- 截图：`/tmp/bface-tab20-listening.jpg`（页面顶部显示 `BFace 双面 · 监听中`，末尾
  JSON 没执行，没有“第 29 步”）。

## 根因

- Doubao 的 reader 返回该条 `text`（innerText 已不含 Markdown 三反引号），
  `parseListenableReply(text)` 旧逻辑先只收集 `extractJsonObjectSpans` 里能 JSON.parse
  成功的对象；坏 JSON 不在其中，剩余兜底又要求整条文本首尾都是 `{...}`，于是返回
  `{kind:'chat'}`。
- `ensureLoop`/`handleReply` 的 chat 分支：`chatAcks.set(id, text)`，不记 seen；
  下一轮 `chatAcks.get(id) === text`，同一文本不再处理；状态一直显示“监听中”。
  现有 `invalid_json` 一次性重试机制因此根本没被触发。
- 之前的 A-24 只覆盖“整条回复是非法 JSON”的路径，没有覆盖“说明文字 + 坏的 JSON 块”
  —— 而真实模型输出正是这一种。
- 修复方向（底层契约）：只要响应明显表达了工具调用意图但 JSON 不合法，就归为
  `invalid_json` 交给既有重试；不能因为 JSON.parse 失败就当成普通聊天。

## 实现选择

- 在 `src/main/ai_agent_protocol.js` 新增 `looksLikeToolCallText` 与
  `findMalformedToolCall`：没有合法候选时，扫描每个 `{` 起的余下文本，若存在
  `"tool"`/`tool_calls`/`function_call`/`function`/`function_call|tool_use`/`name`+args
  这类工具调用形状且 JSON.parse 失败，返回 `invalid_json` 及 parse detail。
- 不尝试自动补括号/自动修复 JSON（会把不确定内容执行成副作用）；复用原有
  `buildInvalidJsonRetryMessage` 的一次性纠正，成功继续、再次非法就停。
- 该改动独立于工作区里 15:52 已存在的未提交 batch 首版改动；那些改动未回滚。

## 验证

- 直接对页面取到的 484 字原文运行：修复前 `{kind:'chat'}`（2026-12-23 16:01）；
  修复后 `{"kind":"invalid","error":"invalid_json","detail":"Expected ',' or '}' ..."}`。
- `tests/test_ai_agent.js` 新增说明文字 + 缺右括号 JSON 的解析断言与 A-24b 集成回归；
  59/59 通过，日志 `/tmp/bface-malformed-json-agent-tests.log`。
- 提交 `9693f56` 后，在工作区 stash 掉 batch 改动、用 detached worktree 测该 commit
  单独状态：`tests/test_ai_agent.js` 55/55 通过（`/tmp/bface-jsonfix-commit-tests.log`）；
  59 这个数字包含未提交的 batch 测试，不是提交本身。
- 全量测试（当时工作区含 batch 首版）：163 files / 2761 tests passed，exit 0，日志
  `/tmp/bface-malformed-json-full-tests.log`。
- 构建 v3.5.2：DMG 143.4 MB（`/tmp/bface-jsonfix-build.log`）；`verify_build`
  确认 asar 内 src 138 个文件逐字节一致；`install_app --force` 后恢复 6 个人工页签、
  活跃页为 ChatGPT。安装时工作区 batch WIP 用 git stash 暂存，随后原样 pop 恢复。
