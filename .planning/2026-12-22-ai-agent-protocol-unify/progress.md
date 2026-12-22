# Progress

- 2026-12-22 22:11 — 用户提出四点协议改进（m09427）。
- 22:14 — 查清 `parseListenableReply` 严格限制、`handleReply` 执行链、现有测试 A-18/A-30。
- 22:18 — 改 `src/main/ai_agent_protocol.js`（标准形状、混排提取、DSML、DSML 归一、pretty 回填、prompt）。
- 22:22 — 改 tests：A-1/A-2/A-2g/A-18/A-30 及截图/超时 pretty 空格断言；`tests/test_ai_agent.js` 47/47。
- 22:23 — `npm test` 160 files / 2726 tests passed（`/tmp/bface-protocol-tests.log`）。
- 22:24 — 提示词把“建议”改为“请用 ```json 代码块+2空格缩进”，收紧可读性说明。
- TODO: 最终全量测试、commit、build/verify/install、在真实 ChatGPT/豆包上跑一轮混排/DSML 验证。
