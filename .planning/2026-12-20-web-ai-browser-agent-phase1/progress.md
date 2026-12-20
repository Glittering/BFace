# Progress

## 2026-12-20
- 已建立隔离计划目录；旧根目录审计计划与本任务无关。
- 下一步：对比豆包与 DeepSeek 的回复读取和协议遵循。

### Phase 1 对比结果
- 原 BFace 的已有豆包会话可发；实测 400 字单段协议提示词 → `{"tool":"read_page","args":{}}`；
  发回假 `read_page` 结果 → `{"tool":"final","args":{"text":"Example Domain"}}`。
- 豆包能读到回复流：`data-streaming=true` → `false`；消息列表会裁剪旧消息，
  判断新回复要看最后一条 `data-message-id`，不能看条数。
- DeepSeek 当前所有身份都在 `/sign_in`，无游客入口，不能做聊天测试。
- 选择：**豆包**作为第一阶段平台。

### Phase 2–4 完成
- 收敛工具：`read_page` / `open_url` / `final`；每轮只准一个 JSON。
- 新增 `src/main/ai_agent.js`（循环、解析、回复/流式读取、步数/时间/取消、页面截断）。
- `src/main/ai_ask.js` 抽出 `sendAiPrompt` 复用填发送。
- `src/main/index.js` 的 `ai:ask` 有显式 agent 分支：只在该分支动态 `import('./ai_agent.js')`。
- `src/renderer/tab_bar.html` AI 浮层增加「用豆包操作浏览器 · 实验」；不会切换默认平台。
- 测试：AI agent 7 条；AI provider 25 条；tabbar 55 条全通过；
  全量 156 files / 2613 tests 全绿（/tmp/bface-ai-agent-final-tests.log）。
- 真实 E2E：已有豆包会话（cookie 写回隔离实例）下，读页→打开第二页→读页→final 全部成功，
  详见 e2e-2026-12-20.md。新建无会话 profile 发不出去（退到 from_logout），已记入 findings。

### 交付
- commit `e9a0117 feat(ai): add opt-in Doubao browser agent` 已推送 `origin/main`。
- 临时隔离实例、fixture server、测试 tabs 与原会话的 inspector 均已关闭；
  原浏览器仍为 tab 1、tab 3，active 恢复为 tab 3。

### 登录提示修正（用户试跑反馈）
- 第一版 agent 用 `skipLoginCheck` 绕过登录按钮，结果未登录时没有弹出登录窗/提示。
  已去掉绕过：agent 与普通 AI 搜索复用同一登录检查；点豆包入口后若未登录，先点开
  登录窗并提示“豆包需要先登录：已打开登录窗口，请扫码登录后再点一次 AI 按钮发送”。
  不再继续填内容或发送。
- 新增 A-8 覆盖：agent 收到 `login_required` 时不发送、原样返回错误并提示登录。
  当前全量 156 files / 2613 tests 通过（/tmp/bface-ai-agent-login-fix-tests.log）。

### 试跑反馈二：迟到下载广告 / 无目标点击
- 实测新 profile：登录按钮约 3.5/4.4s 出现，下载电脑版广告约 5.4/7.6s 出现，
  即迟到 1.9–3.2s。原逻辑一看到登录就返回，后续没人清广告。
- `ai_ask.js` 登录后增加 5s 清场窗口（按 pollMs 换算次数，测试可无等待跑完）：
  `buildAutoSendScript` 先在每轮顶部 `dismissPromoDialog()`，再走登录判断；
  迟到广告也在这 5s 内被关闭。`waitForLoginEntry` 的 missing-cookie 分支同样加。
- `tab_bar.html`：点「用豆包操作浏览器」但地址栏没有目标时，聚焦并全选地址栏，
  显示「请先在地址栏输入要让 AI 完成的目标，再点这个入口」；不再静默。
- 新增 AI-25、TB-35 覆盖。全量 156 files / 2615 tests 通过
  （/tmp/bface-ai-agent-promo-login-tests.log）。
