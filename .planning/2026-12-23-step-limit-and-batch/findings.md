# Findings — 步骤上限疑问与多步工具执行

## 查无 BFace 总步数上限

- `src/main/ai_agent.js:47` 的注释明确写常驻会话没有总时长/步数上限；
  `:597` 只有 `s.steps += 1`，`:684` 只是把 `s.steps` 传给
  `buildToolResultMessage` 当“第 N 步”标签。没有 `maxSteps`/上限比较/截断。
- `tests/test_ai_agent.js:1685` 断言 agent 源码不含 `maxSteps`。
- 旧 `.planning/2026-12-20-web-ai-browser-agent-phase1/task_plan.md:206` 的“最多 8 步、120 秒”
  是已废弃原型；同文件 :213 已写明常驻会话无总上限，不能当现行为。
- `rg` 搜全仓、`~/.ai-browser/logs`、`~/.dsh` 日志均无“步骤上限”原句。
  `~/.ai-browser/logs/error.jsonl` 只有 13:10:58 tab7 跳到 DeepSeek `/sign_in` 的 dom 事件
  （元素“发送验证码”），不是步骤报错。
- 那句话的来源仍未确认；BFace 当前不会因为步数停。用户 m14628 认为若 BFace 和服务端都没设限，
  LLM 不会自己说“到了上限”，所以真实限制若存在应当在服务器侧或别处，不应靠提示词纠正。

## “一次回复一个工具”才是当前真实约束

- `src/main/ai_agent_protocol.js:54`：“每次只调用一个工具，等 BFace 回填结果后再继续；不要编造工具结果。”
- `parseListenableReply`（`src/main/ai_agent_protocol.js:503-531`）取**最后一个合法工具调用**；
  一条回复写多个 JSON 不会依次执行。`buildToolResultMessage` 一条结果对应一步。
- 所以当前每做一步通常要：网页 AI 回一条 → BFace 执行 → BFace 把结果作为新消息发回
  → 网页 AI 再回。这才造成来回多、耗时和发送次数多。
- `buildToolResultMessage` 的“第 N 步”只是递增标签，不是剩余额度。

## 曾加的提示词：已撤回（用户否决）

- ea1c420 曾在 `buildAgentPrompt`、`buildToolResultMessage` 和中英文 README 加“没有总步数/
  总时长上限，不要自行设停”的措辞。
- 用户 m14628 否决：如果 BFace 没设上限、服务端也没有，LLM 不会自己说到了上限；
  这句话没有逻辑作用，只是浪费上下文。现已撤掉；不要用提示词去防止模型自我设停。
- 下一步若用户追问真实来源，应查网页/AI 侧或平台策略；本地源码与日志只能证明 BFace 无此限制。

## 多步模式：已采用方案

能预知时值得：

- 已知表单流程：填字段 → 点击 → 等待 → 读取/截图，这些步骤不依赖中间结果。
- 已知页面路径的连续读取、滚动、截图等只读操作。
- 减少 2–4 次网页消息往返，发送次数和等待时间都会降。

不能强行合并：

- 点击后 DOM/ID 会变，“先看结果再决定下一步”的交互必须等下一轮。
  若后续步骤拿的是旧 id，batch 必须 fail-closed，返回当前树，让模型重选。
- 批量执行中授权/会话切换/验证码/风险检查被触发时必须立即中止，不能把后续副作用步骤跑完。
- 这是“一条回复多个工具”的执行层批处理，不是给 BFace 自己加一个会思考的 agent；
  后者成本/权限/失控面完全不是一个量级。

已采用协议：`{"tool":"batch","args":{"calls":[{"tool":"act",...},{"tool":"read_page",...}]}}`
或 `{"tools":[...]}`；解析器返回有序数组，runner 每步校验工具/权限，遇错即停，
最后把逐步结果压缩后合成一条工具结果消息回填。设单批合理性上限（例如 5 个）是防跑飞，
不是总步数上限；提示词需明确“依赖中间结果就必须分轮”。

## 否决/未选方案

- 直接允许一条回复里的多个 JSON 全部执行：当前解析只取最后一个，静默丢掉前几个更糟；
  必须改解析+runner+错误语义并有测试，不能“先放了再说”。
- 无限循环/自动连续发多条不等回复：会绕过用户观察和授权切换，也会放大错误操作的副作用。
- 在 BFace 内再塞一个自动决策 agent：违背“网页 AI 是大脑”的定位，工作量和风险都更大。


## 实现补充（2026-12-23）

- batch 仅支持浏览器工具：read_page、list_tabs、open_url、navigate、switch_tab、close_tab、get_tree、act、fill；不包含 evaluate，因为页面内脚本已有 js/evaluate；不包含 shell/computer/final，也不允许嵌套。
- batch 范围固定为 2–5 步，所有子调用先完整校验，执行时逐步检查会话 epoch；工具失败、停止监听或会话切换时不执行后续步骤。
- 外部 MCP Agent 不增加 browse_batch；它本身已经能顺序调用 MCP 工具，额外 schema 会增加常驻上下文。
- 不需要本地写入 JS 文件：现有 evaluate 直接执行页面内脚本。

## 2026-12-24 复核：实现与提示词的问题及修复

- **聚合结果超限会丢后续步骤（bug，已修）**。`buildToolResultMessage` 对整条结果用 `serializeToolResult(..., 18000)`；batch 的聚合 JSON 一旦超限就整体变成 `{truncated,preview}` 字符串，后面的 step 从证据里消失。`read_page` 单步正文上限近 6000 字，4 步就超过 18000，连提示词自带的 read_page+get_tree 示例也可能触发。修法：`executeSessionBatch` 先按 `floor((MAX_TOOL_RESULT_TEXT-800)/calls.length)` 给每步等额预算，每步结果先 `serializeToolResult` 再 `JSON.parse` 回对象；单步超限只缩自己的 preview（带 `truncated`/`original_chars`），聚合必 <18000。A-22e 覆盖 5 步（4×6000 字 read_page + get_tree）：5 条都在、第 5 条 get_tree 数据完整、汇总 ≤18000。
- **steps 计数超前（bug，已修）**。首版 `handleReply` 预先把 `calls.length` 加进 `s.steps`，失败或取消时未执行的步骤也显示成“已处理 N 步”。改为 `executeSessionBatch` 每真正开始一步 `s.steps += 1`；非 batch 仍在 handleReply 加 1。A-22c 失败批次 steps=2（不是 3），A-22d 中断 steps=1。
- 未改：合法 JSON 但语义错误不自动纠正（A-26 明确如此）；batch 子调用错误（invalid_batch_size/invalid_batch_tool/invalid_action…）仍由用户再次注入后重试，不在 runner 内改 prompt。

### 提示词复核（修复前的问题）

- 首版把旧的 `每次只调用一个工具，等 BFace 回填结果后再继续；不要编造工具结果。` 整句删掉，没有补回“一条回复只输出一个工具调用 JSON”“不要编造结果”；模型若一条回复写多个 JSON，解析器只取最后一个，前几个静默不执行。
- batch 段没写允许的子工具范围；“页面内连续逻辑优先 js”与 js 描述“只有 get_tree/act/fill 做不到时才用”互相矛盾；模型把 js/shell 放进 batch 会得到 invalid_batch_tool 并直接停监听。
- open_url/navigate 的“保留原页”规则出现两次；prompt 已到 2493 字，测试上限 2500。
- 修法：恢复约束（“一条回复只发一个”“不要编造工具结果，等 BFace 回填后再继续”）；batch 明确“只能放浏览器操作工具，不能放 js/shell/computer，也不能嵌套”；js 改为“页面内的检查、计算、等待等连续逻辑优先用一段 js 一次完成，普通元素操作仍用 get_tree/act/fill”；删重复句；batch 示例里的 read_page/get_tree 省略空 args。基础 prompt 2494 字（<2500，仍单行）。未重加“无总步数限制”之类已被否决的句子。

### 验证

- `npx vitest run tests/test_ai_agent.js`：60 passed。
- `npm test`：163 files / 2762 tests passed（`/tmp/bface-batch-review-tests.log`）。
- 环境注意：受限沙箱中 `/bin/ps` 被拒 → `tests/test_system_shell.js` S-7 收集不到 setsid 后代而误报；完整访问权限下同测试 8/8 通过、全量也通过。与本改动无关。

## 2026-12-24 MCP Registry 认证补充

- registry `/v0/auth/github-at` 只接受 `ghp_` / `github_pat_` 或通过 `mcp-publisher login github` 设备流取得的 GitHub App 用户 token（`ghu_`）；`gh auth token` 的 `gho_` 被拒（401）。
- `mcp-publisher login github` 的 `github_client_id` 不在二进制里，来自 registry `GET /v0/health`（本次 `Iv23liUydBbI7Z2Q9bOZ`）。设备流 token 端点可用 JSON POST（`Accept: application/json`）。
- 本机到 github.com 抖动；自写 curl 重试脚本（每步可重试、轮询遇网络错继续）才完成登录。`mcp-publisher publish` 成功。
