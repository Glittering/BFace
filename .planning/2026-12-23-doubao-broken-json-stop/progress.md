# Progress — 豆包发出工具 JSON 后静默停止

- 接到用户 m14666 的排查请求后，读 tab20 真实消息和 DOM：第 28 步后 assistant 的 shell
  代码块 JSON 缺 1 个闭合 `}`，`JSON.parse` 失败，页面无 streaming、仍“监听中”。
- 跑旧 `parseListenableReply` 得 `{kind:'chat'}`，确认是“坏 JSON → 静默聊天”漏判。
- 改 `src/main/ai_agent_protocol.js`：无合法候选时探测带工具调用形状的坏 JSON，返回
  `invalid_json` 让既有一次重试接手。
- 改 `tests/test_ai_agent.js`：A-2 新增两个坏 JSON 形状 + 非 JSON 花括号 chat 负例；
  新增 A-24b 集成测试（缺括号说明文字 → 重试 → 修正后 shell 执行）。
- `vitest run tests/test_ai_agent.js`：59 passed。

## 下一步

全量测试 → 更新文档/进度 → 处理工作区 batch 未提交改动的提交隔离问题 → commit →
需要时构建安装并实机验证。
