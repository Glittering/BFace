# Progress — 步骤上限疑问与多步工具执行

## 2026-12-23

- 查明 BFace 无总步数/总时长上限（`ai_agent.js:47/597/684`；测试 :1685）。
- 确认当前只有“一次回复一工具”的协议约束，`parseListenableReply` 只取最后一个合法调用。
- 曾加提示词与回填消息、README 说明“无总步数上限、不要自行设停”，补了测试断言（ea1c420）。
- 用户 m14628 否决“没有总步数/总时长上限，不要自行设停”这句话：若无限制则 LLM 不会自说上限，
  纯浪费上下文。已还原上述提示词改动，仅保留本调查和撤回记录。
- 撤回后全量测试：163 files / 2756 tests 全部通过（日志 `/tmp/bface-step-limit-revert-tests.log`）。
- 用户确认实施后，完成监听端 batch 首版：解析器只接受 2–5 个经过原工具参数校验的浏览器操作；runner 串行复用既有 executeSessionTool，失败即停，返回逐步结果。停止监听/会话切换会阻止剩余步骤。

## 已完成的实现与回归

- 提示词明确 JS 与 batch 分工：页面内连续逻辑优先现有 js/evaluate；batch 只编排已确定的 BFace 浏览器操作，不支持结果插值/条件/循环；shell/computer 排除。
- 没有新增 browse_batch MCP 工具，没有新增本地脚本文件执行系统；MCP schema 保持不变。
- 新增协议、顺序执行、失败停止、停止监听取消等测试；专项 tests/test_ai_agent.js：58/58 通过。
- 全量 npm test -- --reporter=dot：163 个测试文件、2760 项测试全部通过；git diff --check 通过。
- 目前完成的是单元/集成 harness 验证，尚未进行真实网页 AI 会话的人工验收。

## 后续验收

- 在当前 source-run BFace 版本中用一个真实网页任务验证：网页 AI 一次回复发出 2–3 个无需中间判断的原生浏览器操作，BFace 只回填一次聚合结果；同时确认页面内 JS 仍走现有 js/evaluate。
- 如果真实场景暴露结果体积、页面导航或 DOM 变化方面的问题，再基于证据调整；暂不扩展为通用脚本/流程引擎。

## 2026-12-24 复核与修复

- 复核 batch 实现与提示词：修复聚合结果截断丢步骤、steps 超前计数、提示词缺少“一条回复一个调用”“不编造结果”“batch 允许范围”以及 js 表述矛盾（详见 findings 同日）。
- 专项 tests/test_ai_agent.js：60/60 通过；全量 npm test 163 files / 2762 passed（`/tmp/bface-batch-review-tests.log`）。
- 下一步：全量 e2e、提交、3.5.3 全平台发版/安装/推送。
- 在 README.md / README-CN.md 的 Web AI 监听段补 batch 用法（2–5 步浏览器工具、按序、遇错即停、一次回填；依赖中间结果仍分轮，页面内逻辑用 js/evaluate）。
- 全量 e2e（`npm run e2e:all`，base 9410）：31 套件 / 1059 断言 / 0 失败，EXIT=0（`/tmp/bface-e2e-3.5.3.log`）。
- 发版至 v3.5.3：`node scripts/release.cjs patch --full-test --notes /tmp/bface-release-3.5.3-notes.md --platforms=darwin-arm64,darwin-x64,win32-x64,linux-x64`。
- 12:32 首次发版尝试：版本号写入 3.5.3 后被 release.cjs 的全量串行测试拦下（1 failed / 2761 passed；脚本只保留末尾 25 行，看不到失败用例，未见具体断言）。已 `git checkout -- package.json package-lock.json server.json src/shared/version.js` 回退版本号。单独跑 `npx vitest run --no-file-parallelism --reporter=dot` → 163 files / 2762 passed（`/tmp/bface-release-fulltest-rerun.log`），判断为偶发、未能定位。
- 改 scripts/release.cjs：全量测试失败时把 `stdout+stderr` 完整写入 `os.tmpdir()/bface-release-tests-<to>.log`，并打印末尾 80 行与日志路径（原来只打印 25 行且不留存）。重新发版。

## 2026-12-24 发布完成（v3.5.3）

- 重跑发版成功：commit `0e52801 chore(release): v3.5.3` + tag `v3.5.3` 已推送；GitHub Release 已建；4 平台产物上传成功（darwin-arm64/x64 dmg、win32-x64 portable zip、linux-x64 tar.gz、SHA256SUMS.txt）；npm `@glittering0717/bface@3.5.3`（及旧包名 `@glittering0717/ai-browser@3.5.3`）发布并等到 registry 索引；install_app 已安装并启动 3.5.3；`e2e/shipped_ws.cjs` PASS=22。
- 首次 `mcp-publisher publish` 401 `token_expired`（缓存 JWT 已过期约 35h）。重走 `mcp-publisher login github` 时，本机到 github.com 网络不稳定（超时/EOF），publisher 的轮询一遇网络错就退出。改为从 registry `/v0/health` 取 `github_client_id`，用 curl 自行完成设备流（每个 HTTP 步骤重试；浏览器里用 Glittering 授权），拿到 GitHub App 用户 token（`ghu_`）后 POST `/v0/auth/github-at` 换 registry JWT，写入 `~/.config/mcp-publisher/token.json`。随后 `mcp-publisher publish`：`✓ Server io.github.Glittering/BFace version 3.5.3`。
