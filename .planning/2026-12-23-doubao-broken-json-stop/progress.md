# Progress — 豆包发出工具 JSON 后静默停止

- 接到用户 m14666 的排查请求后，读 tab20 真实消息和 DOM：第 28 步后 assistant 的 shell
  代码块 JSON 缺 1 个闭合 `}`，`JSON.parse` 失败，页面无 streaming、仍“监听中”。
- 跑旧 `parseListenableReply` 得 `{kind:'chat'}`，确认是“坏 JSON → 静默聊天”漏判。
- 改 `src/main/ai_agent_protocol.js`：无合法候选时探测带工具调用形状的坏 JSON，返回
  `invalid_json` 让既有一次重试接手。
- 改 `tests/test_ai_agent.js`：A-2 新增两个坏 JSON 形状 + 非 JSON 花括号 chat 负例；
  新增 A-24b 集成测试（缺括号说明文字 → 重试 → 修正后 shell 执行）。
- `vitest run tests/test_ai_agent.js`：59 passed（工作区还带着未提交 batch；commit
  单独状态测得 55 passed）。
- 全量：`npm test -- --reporter=dot` → 163 files / 2761 tests passed（exit 0）。
- 用 `git apply --cached` 只暂存 invalid-JSON 的 4 个 hunk + 本目录 planning，提交
  `9693f56`；batch 改动没有混入，仍在工作区未提交。
- 构建 v3.5.2 成功（143.4 MB），verify_build 通过（138 个 src 文件逐字节一致），
  install_app --force 安装成功；恢复 6 个人工页签、活跃 ChatGPT 页。截图中的豆包
  对话属于 human 页签 id20 → 恢复后 id6，未重启它的监听。
- 没有再次发送真实豆包消息（避免继续增加账号风控）；现场原文 + 单测 + 状态机回归
  已覆盖“坏 JSON 说明文字 → invalid_json → 一次纠正重试”。

## 收尾

本次修复已完成。`docs/operations/` 及 batch WIP 是开工前已有的无关工作区改动，未碰。
