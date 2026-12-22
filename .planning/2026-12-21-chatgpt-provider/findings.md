# Findings

## 2026-12-21 23:01–23:03 初始活体观测（tab 14，未登录）

- URL: `https://chatgpt.com/`，标题 `ChatGPT: Chat, Work, Create & Code with AI`，lang zh-CN。
- body 文本：`登录 免费注册 新聊天 图像 地图 插件 ... 我们先从哪里开始呢？ ... 与 ChatGPT 聊天`
- 可见 textarea：`#mobile-composer-prompt`，rect ~[435,333,618,24]→输入后 [435,355,618,24]；
  `aria-label="与 ChatGPT 聊天"`, `placeholder="询问 ChatGPT"`。
- 发送按钮：`aria-label="发送消息"`；发送后变 `aria-label="停止生成"`。
- 隐藏 input: `#octane-mobile-composer-photos-input` (accept image/* multiple),
  `#octane-mobile-composer-files-input`, `#octane-mobile-composer-camera-input`。
- 修改前 aria 按钮：登录、免费注册、打开/关闭边栏、你都有哪些功能？、添加文件等、开始听写、发送消息。
- dialog: `#mobile-new-chat-dialog` 与 `#mobile-auth-dialog` 是隐藏的。点击发送后也仍 display:none。
- 用 `ui.act type` 后 input.value = prompt，发送按钮当时仍有 aria-label=发送消息；
  `ui.act click` 目标 `data-ai-id=bface-chatgpt-send` 返回 success，但之后页面仍无回答。
- 点击后 60s+：input.value 仍是 prompt，button=停止生成，body 无 user message；
  页面显示正常的“我们先从哪里开始呢？”。network 未见 /backend-api/conversation 请求，
  只有 pending 的 analytics fetch（15:01:50、15:02:45）。
  → 待确认：发送未发生？站点 UI 卡住？请求没被 network 捕获？代理未生效？
- tab12（用户 tab）同样未登录；cookie 都只有 oai-did 匿名。tab14 是新建的 Agent 2 组。

## 现有实现参考

- `src/shared/ai_providers.cjs` 提供四个区域：address-bar provider fields,
  `agentReply` selectors, `agentUi` selectors, `attachmentInput`。
- `buildAutoSendScript` 先登录检测、找输入框、填内容、找发送按钮；
  provider 可通过 `trustedInput: true` 走主进程 `insertText`。
- 目前 PROVIDERS 只有 deepseek/doubao/qwen；default deepseek。
- tests: `tests/test_ai_providers.js` AI-1 断言 provider 列表，TB-32 断言菜单项。
- `tests/test_ai_agent.js` A-2d 千问 DOM 读取；`tests/test_ai_agent_ui.js` UI-10b。

## 2026-12-21 23:09–23:19 网络阻塞证据（暂不能据此判登录要求）

- 首次 tab14 发送后同样卡“停止生成”，约 2 分钟后页面显示
  `Chat stopped unexpectedly` + `Retry`。发送按钮点击触发了
  `POST /unauth-mweb/conversation/prepare`（tab12 第二次尝试，15:14:57Z 起
  pending >2min；第一次尝试在 15:01:13Z 的自动 prepare 200 用了 8.8s）。
- tab12 完整加载后重试一次仍卡住，未出现 user message；使用
  `window.stop()` 后 pending 资源被中止，页面回到 landing，不能作为发送方案。
- 与此同时该会话有 21 个 lazy JS 资源 pending（15:04 起），
  `ui.evaluate` 的 await fetch('/backend-api/me') 30s 超时；但 shell
  `curl` 同一接口 /chatgpt.com/cdn-cgi/trace 曾在 1s 内 200。
- shell `curl -4` 到 chatgpt.com 连接超时；`curl -6` 15s 下载 145797B 后超时。
  23:19 重载 tab12 显示 BFace 错误页 `ERR_SOCKET_NOT_CONNECTED -15`。
  → 当前“梯子”对 ChatGPT 不稳定，不能把发送失败当登录墙；需要网络稳定后再测。
- tab12 在重载后变成错误页；tab14 已关闭；其它用户标签保持原样。

## 2026-12-21 23:24–23:33 网络恢复后匿名对话成功 + 完整 DOM

- 23:24 `curl chatgpt.com/cdn-cgi/trace` 恢复 200（connect 0.26s、total 5.27s）。
  `ui.navigate` tab12 重新加载约 17.5s 后可用。旧草稿仍留着。
- 点击发送后约 2 分钟没有对话请求；在 15:27:39Z
  `POST /unauth-mweb/conversation/prepare` 200，15:27:48 页面正文出现
  user `请只回复：ChatGPT 已接通` 和 assistant `ChatGPT 已接通`。
  URL 变为 `https://chatgpt.com/uc/<uuid>`。**发送后不要只等几秒就判失败**；
  网络慢时可能 2.5 分钟才出结果，超过约 3 分钟再处理。
- 成功 DOM：
  - `main[data-slot=conversation]` > `ol[role=list][aria-label=对话][data-conversation-transcript]`
  - user `li[data-message-role=user][id=<uuid>]`
  - assistant `li[data-message-role=assistant][id=<uuid>][data-message-complete]`
    内含 `div[data-assistant-markdown][data-assistant-markdown-root]`；
    `innerText` 正是回答文本。无 `data-message-id`、无 article。
- 流式：点击后瞬间新增 streaming assistant `li`，`id="pending-<uuid>"`,
  带 `data-message-streaming`；回答期 `markdown` 可能还是空串。
  完成时 `pending-...` 换成正式 uuid、移除 `data-message-streaming`、加上
  `data-message-complete`（并保留 `data-assistant-content-started`）。
  → 读取器必须等 streaming=false；消息完成后 uuid 会变化。
- composer 保持 `textarea#mobile-composer-prompt`，发送按钮
  `button[data-composer-submit][data-send-label=发送消息][data-stop-label=停止生成]`。
  顶部 `header` rect [260,0,1004,61]：第一个可见子节点是空 SPAN
  [260,0,1004,53]，最后子节点是登录/免费注册组 [1106,9,142,44]；
  `button[aria-label=关闭边栏]` 的 closest('header') 为 null。
- 消息 `id` 是普通 id 属性，现有读取器 `readAgentMessageIds` 非 stamp 分支
  写死了 `[data-message-id]`；需要把 id 属性选择器/属性名 generalise。
- 源 `/tmp/bface-chatgpt-stream-observations.jsonl` 是 17 秒 1s 一次的真实
  n/ids/attrs/text 观测；`/tmp/bface-chatgpt-success-main.html` 是成功 DOM。

## 2026-12-21 23:33–23:37 已落代码与验证

- provider：`chatgpt`，`#mobile-composer-prompt`，`button[data-composer-submit]`，
  路径 `^/(?:$|(?:uc|c)/[^/]+/?)$`，没有 loginSelectors（匿名可用），
  agentReply：assistant `[data-message-role="assistant"]`、user `[data-message-role="user"]`、
  text `[data-assistant-markdown]`、普通属性 `id`、生成态 `[data-message-streaming]`、
  attachmentInput `#octane-mobile-composer-photos-input`。
- 读取器新增可选 `idAttribute`（默认 `data-message-id`），
  `readAgentMessageIds` 按 `cfg.id`/`cfg.idAttribute` 取 id；ChatGPT 的
  `data-message-role` 和普通 `id` 因此可用。
- UI：`header` + `header > span:first-child` 锚点，`nav` 侧栏排除；
  AI 浮框高度改为 `88 + 34 * providerCount`（3→190，4→224）。
- 登录失败提示从写死“豆包”改为 provider.loginTip/provider.name。
- 已加测试：AI-6d（匿名填值不误拦）、AI-36（地址栏自动发送）、A-2e（chatgpt id 属性与流式）、
  A-8b（监听登录提示）、UI-10c（挂载）、TB-32（4 选项/高度）。
  聚焦跑：provider 42、agent 45、ui 19、tabbar 55 全部通过。

## 2026-12-21 23:37–00:05 实机确认：JS 填 React textarea 会原生提交 400，必须可信输入

- 全量 `npm test` 159 files / 2711 tests 通过；README 更新后 commit `c86ec7e`，
  build/verify/install 成功，重装后恢复 8 个用户标签：
  2 DeepSeek、3 豆包、4 千问、5 千问、6 百度搜索、7 ChatGPT、8 Gemini、9 Google 搜索（7 active）。
  测试时 tab7 是用户 ChatGPT 入口；之后不要再乱恢复旧 /uc 会话 URL。
- 安装后真正顶栏 `header` 成功挂上宿主：`document.getElementById('__bface_agent_ui__')`
  的 parent 是 `header`，前一个兄弟是空 `span`，后一个是登录组；rect
  x284 y14.5 w171.72 h32，说明 `header > span:first-child` 锚点在真实页面成立。
- 在 tab7（ChatGPT /）、widget 面板打开、电脑操作已开启后，点“注入”：
  `ui.act {target:'bface-review-widget', params:{at:{x:350,y:258}}}` 成功把提示词
  写进 composer（可见处理中）。面板在高处时按钮所在的可点区域是宿主元素上的 y≈58..260；
  y=264 命中 FOOTER，按坐标点击前必须实测 `elementFromPoint`/hit-test 区域。
  （`ui.act` 目标是 host 时，只有该坐标真的命中 host 才有效；不能把 host 当全屏代理。）
- 第一次自动发送后：主 HTTP 事件是 `POST https://chatgpt.com/`（Document，400）而不是
  Conversation API。请求 body 是 `application/x-www-form-urlencoded`，含
  `conversationState=...&prompt=<完整 BFace 提示词>&oai-session-id=...`，10548B；
  页面显示纯 `Bad Request`（11 bytes）。这不是网络错误，是浏览器原生 form 提交。
- 用 `ui.evaluate` 走 `buildAutoSendScript` 的 native value setter + input 事件后：
  textarea 值有 27 字，发送按钮 `aria-disabled` 从 true 变 null（页面 enabled），
  随后用可信 CDP 点它仍然是同一个 400 Bad Request。**按钮启用不等于 React 提交状态成立**。
- 根因判断：ChatGPT 的 React 受控 textarea 只接受真实可信输入；在页内 JS 改 value/input
  只会让 DOM/启用态更新，React 内部提交逻辑仍是旧状态，最终走原生 submit。
  因此 ChatGPT 必须 `trustedInput: true`，由主进程 `webContents.insertText` 输入。
  `ai_ask` 的 `need_type` 路径已经在 DeepSeek/Qwen 上跑通，不需要为 ChatGPT 写特例。
- `buildAutoSendScript` 修正：把 `trustedInput` 分支从 contenteditable-only 提到所有
  editable 的通用分支；非 CE 先 focus/select 再返回 `need_type`。Qwen/DeepSeek/Doubao
  的旧有 contenteditable/JS 填值语义保持。
- 注意：该函数的 auto-send 代码整体是一个 JS 模板字符串。在注释里写反引号会截断模板
  导致 `payload is not a function` 以及测试 worker 100% CPU 假死；已去掉反引号。
- 证据链补完：`tests/test_ai_providers.js` 的 `ui.act type` 会在输入成功后主动 blur
  （`src/main/ws_server.js` type 动作 `blurAfterInput`，注释明确说 React textarea
  内部 state 要 blur 后才提交）。主进程 `sendAiPrompt` 的可信输入分支此前只
  `wc.insertText(text)` 从未 blur，所以 ChatGPT 状态还是旧值。
- 因此把 blur 提交收在 `buildAutoSendScript` 的通用 alreadyFilled 分支（仅
  `trustedInput && !contenteditable`），不新增 RPC、不特判 ChatGPT；`ui.act type`
  与自动发送共用同一语义。
- 更新后：provider 聚焦 42 passed、全量 159 files / 2711 tests 通过（日志
  `/tmp/bface-chatgpt-blur-tests.log`）。下一步：commit → build/verify/install →
  实机重测自动发送/监听/read_page/截图回传 → 清理。

## 2026-12-22 00:20–00:52 自动发送复测：公共匿名身份 400，全新无痕身份正常

- 装上 blur 修复后的构建，回到 ChatGPT 重新注入并自动发送。结果又是
  `POST https://chatgpt.com/`（Document 400 Bad Request），条目的 body 仍然是
  `application/x-www-form-urlencoded` 的 `conversationState=...prompt=...`。
- 检查 `POST /unauth-mweb/conversation/prepare`：第一次成功发送与失败发送都调用且都
  返回 200，并发起时 `conversationState.messages=[]`。它也被页面预取调用，不能当
  “已经提交”的证据。`ui.network_list` 每页最多 200 条。
- 给 `ui.act type` 后等 45s 再点发送仍 400。因此不是页面 hydration 未完成的短时竞态。
- 通过 `ui.new_tab {url:'https://chatgpt.com/', private:true}` 创建全新无痕标签：
  `group:'无痕 1'`, `profile:'~private-1'`。同一 DOM、同一 `ui.act type`（可信输入）、
  同一发送按钮，第一条 `private fresh OK` 成功后，第二条 `private second OK` 也成功。
  对照：公共匿名标签（tab7/tab11）成功过前两条后，无论刷新还是新开 tab 都 400。
  → 不是输入/点击/页面冷启动代码的问题；是共享匿名 identity 的会话状态（疑似匿名
  额度/临时封禁）。**不要为这个状态继续加代码特例**；验证用全新无痕身份或登录账号。
- 在 UI 里验证发现：`ui.act type` 会重写/清理 `data-ai-id`（读取的旧 id 会变）；
  输入后再 `ui.get_tree` 取新 id 才能点发送。业务自动发送不依赖该 id，用页面值
  自己找发送按钮，不受此影响。
- 检查 PageManager：`type` 是光标处插入，`setContent` 是整段替换（`_inputViaCdp`
  的 `replace` 参数）。ChatGPT 自动发送路径改回语义正确的 `action:'type'`；
  对应单元测试的 action 断言更新。provider 42 passed，全量待跑。

## 2026-12-22 00:54–01:02 无痕复测与回退 `type` 切换

- 装上把 `need_type` 改成 PageManager `type` 的构建（commit `be1f5a6`）后，公共
  匿名 ChatGPT 再次 400；新建无痕 2（tab13，`~private-2`）手动 `ui.act type`
  单行提示并点击发送也 400（仍是 `POST https://chatgpt.com/` Document 400，
  `conversationState.messages=[]`）。此前无痕 1 连续成功两条、随后失败。
  匿名发送状态可能按 IP/更广范围受限，不能拿 400 反推某种输入方式。
- 审阅 `src/main/pm_cdp_input.js`：`_inputViaCdp` 按 `\n` 分段，段间发受信
  Enter key。ChatGPT 输入框回车会发送；若用 `type` 输入多段 BFace prompt，
  可能在第一段就触发发送。`be1f5a6` 的 `type` 切换有实质风险。
- 证据复盘：`ui.act type` 成功样本是全新无痕身份 + 短单行；自动失败样本都是
  可能已额度受限的身份；没有同一身份/同一输入方式的对照。不能证明
  `wc.insertText` 不触发 React；blur 也只是基于 `ui.act` 观察和源码。
  **已回退**到 7e03448 的 `need_type`：`wc.insertText` + `buildAutoSendScript`
  alreadyFilled 分支 blur。`git checkout be1f5a6^ -- src/main/ai_ask.js
  src/shared/ai_providers.cjs tests/test_ai_providers.js` 后全量
  159 files / 2711 tests passed（`/tmp/bface-chatgpt-revert-tests.log`）。
- 当前状态：匿名 ChatGPT 的发送尝试全部 400。真实 ChatGPT 上已核实的：provider
  DOM/流式 id、widget/面板、电脑操作开关、此前 4 次手动可信输入发送（2 公共
  + 2 无痕）。**尚未在安装构建上跑通自动发送→监听基线/工具**；最终验证需要
  登录账号或等匿名限额恢复/换出口 IP。
- 01:03 提交回退 `a31e0d4`；01:03 重建 DMG、verify_build 通过、install --force
  完成（安装版本与 a31e0d4 源码一致）。重装后只恢复用户原有 8 个标签（2–9），
  关闭全部测试标签，停掉本地测试服务器。回退后的 ChatGPT 页面加载正常
  （标题/textarea/agent UI 都在），但匿名发送限额未恢复，未再强试。
- 01:05 尝试补完实机验证所需的登录：点 ChatGPT 顶栏“登录”成功打开
  `#mobile-auth-dialog`（内含 Google/Apple/电话/邮件入口）。点“使用 Google
  账户继续”跳到 `accounts.google.com/v3/signin/identifier?...`，要求输入 Google
  邮箱或电话号码（`#identifierId` 空）——BFace 里没有可用的 Google 登录账号，
  没有输入任何账号密码。已导航回 ChatGPT 根页并重新打开登录弹窗留在 tab7，
  等用户登录后继续自动发送 → 监听 → 工具回传实测。

## 登录态 ChatGPT（用户 08:18 已登录）的 DOM —— 与匿名页是两套布局

- 登录后 `chatgpt.com` 根页标题 `ChatGPT`；没有 `#mobile-composer-prompt`/textarea，
  输入框是 `div.ProseMirror[contenteditable="true"][role="textbox"][aria-label="询问 ChatGPT"][data-composer-markdown]`。
  UI 树 role=textbox；点击后出现 `button[aria-label="发送"]`（不是移动端的“发送消息”）。
- header 仍是 `<header>`，但直接子元素是 3 个 slot：`data-app-shell-header-slot="start"`、
  `data-app-shell-main-titlebar="true"`、`data-app-shell-header-slot="end"`；没有直接 `<span>`。
  原 `header > span:first-child` 锚点挂载失败（host absent）；用 start slot 作锚点。
- 消息没有匿名页的 `data-message-role`。真实 DOM：
  - assistant 容器 `div[data-turn-response="answer"][data-transcript-key="assistant-message-0"]`，
    正文 `div[data-dil-response]`（innerText = 纯回答，无 “ChatGPT 说：” 前缀）；
    消息 UUID 在嵌套 `div[data-dil-message-id][data-dil-response]` 的属性 `data-dil-message-id`。
  - user 容器 `div[data-accepted-prompt-id="…"]`（innerText = 完整用户文本）。
  - 没有 data-message-role / data-message-id / article / data-turn 等匿名选择器。
- streaming：发送后 `button[aria-label="停止"]` 出现（0.8–5.2s），结束后变回“开始语音”；
  `[data-turn-response=answer]` 在约 2.8s 出现第二个，其 `data-dil-message-id` 一出现就是最终 UUID
  （不是匿名页的 pending uuid）；正文逐步增长。`data-talvt-turn-state` 在 0.8s 时还是 complete，
  2.8s 才 in_progress，5.2s 回 complete —— **不能用它单独判定生成中**；用 stopping 按钮全局判定。
- 图片文件输入：`input[type=file][accept="image/*"][multiple]`（aria-label=添加照片）是
  登录态 composer 的图片上传 input；id `_r_7v_` 是 React 随机 id，不能当选择器。
  另有 `#octane-mobile-composer-photos-input`（匿名） → union。

## 2026-12-22 08:24–08:29 登录态实机链路 + 截图附件 selector 修正

- commit `e41168d` 构建/安装后，登录态 ChatGPT（tab8）实测：注入提示词后
  **自动发送成功**，ChatGPT 回“好的，请告诉我接下来要完成什么任务。”；
  监听态正常。发送“请调用 BFace 的 read_page 工具读取操作页，然后只调用
  final 告诉我页面标题”后，BFace 收到 `{"tool":"read_page","args":{}}`，
  执行 read_page（操作页 Google 搜索），把结果作为用户消息回填，ChatGPT 调用
  `{"tool":"final","args":{"text":"Google 搜索"}}`。登录态选择器与 id 读取
  （data-dil-message-id）实机有效。
- 再让它调用 `computer` screenshot：截图成功（ok,width1470,height956,scale2），
  但 `screenshot_attached:false`，`screenshot_error` 为
  `target looks like visible text, not a data-ai-id: "#octane-mobile-composer-photos-input, input[type=\"file\"][acc..."`。
  原因是 `src/shared/ref_guard.cjs` 的 `looksLikeCssSelector` 字符集不含逗号，
  upload 的 `refShapeError(..., {allowSelector:true})` 因此拒绝了逗号分组选择器。
- 修正 provider：`attachmentInput` 只留一个匿名/登录都匹配、且选择器枚举合法的
  `input[type="file"][accept="image/*"][multiple]`；测试改同一断言。聚焦
  provider 43 tests passed。待 rebuild/install 后复验真实截图回传。
- 旧匿名 `data-message-role`/`data-assistant-markdown`/`data-message-streaming`/id 的选择器
  继续保留成 union。多 id 属性需要通用 `idAttributes`（replyListScript 与 readAgentMessageIds
  都要遍历）：匿名用 `id`，登录态用 `data-dil-message-id`。
- 修改：provider 的 input/send/agentReply/generating/attachmentInput/headerAnchor 全部改 union；
  reader 支持 idAttributes；测试：AI-1 断言新选择器、AI-6e(contenteditable JSDOM) 新增、
  A-2f(登录态回复)新增、UI-10d(登录态 header slot 挂载)新增。聚焦 provider43 / agent46 / UI20 通过。

## 2026-12-22 08:29–08:34 最终实机端到端通过（登录态，安装构建 `4dfb5c4`）

- 全量 `npm test`：159 files / 2714 tests passed（08:29，/tmp/bface-chatgpt-attachment-tests.log）；
  commit `4dfb5c4`；build/verify/install 成功。重装后恢复用户 8 标签，ChatGPT 在 tab7
  （`/c/6b29c1f0-801c-83ea-8560-6ea4a091e28b`，title 登录状态回复）。
- 登录态 ChatGPT + 安装构建实机通过：
  1) header start slot 锚点挂载 BFace host，面板操作页 = Google 搜索；电脑操作开启；
     注入提示词 → 自动发送 → ChatGPT 回复“好的，请告诉我接下来要完成什么任务。”；
  2) 发送 read_page 协议 → ChatGPT 调 `{"tool":"read_page","args":{}}` → BFace 回填
     `title:"Google 搜索"` 等结果 → ChatGPT final `{"title":"Google 搜索"}`（截图
     /tmp/bface-chatgpt-loggedin-tool-roundtrip.png）；
  3) 发送 computer screenshot 协议 → ChatGPT 调 `{"tool":"computer","args":{"action":"screenshot"}}`
     → BFace 截图(ok,width1470,height956,scale2) → 新工具结果
     `{"ok":true,"width":1470,"scale":2,"height":956,"screenshot_attached":true}`。
     会话 DOM 出现图片 `<img alt="bface-computer-8E4B8436-2780-41AC-A7B6-393C80E1ADBA.webp"
     src="data:image/png;base64,...">`，ChatGPT final
     `{"tool":"final","args":{"text":"screenshot_attached 为 true。"}}`。
     最终证据截图 /tmp/bface-chatgpt-attachment-proof.png。
- 拆掉 `attachmentInput` 的逗号分组选择器（改单个 `input[type="file"][accept="image/*"][multiple]`）
  是 screenshot 附件从 false→true 的关键；`ref_guard` 的 selector 枚举不接受逗号，这个
  限制本身合理，不应为站点特例绕过。
- 08:34 清理：点“停止监听”→ 未监听；点电脑操作：关闭 → 关闭；点 host 关面板。
  最终截图 /tmp/bface-chatgpt-attachment-final.png 显示 host `未监听`、无面板；tab7
  仍是 ChatGPT 当前对话，tab2–9 为恢复后的用户页，无测试标签，本地测试服务器已停。
- 代码终态：HEAD=`4dfb5c4`；工作区仅未跟踪的 AGENTS.md。新增测试：AI-6e、A-2f、UI-10d
  等，全量 2714 passed。先前匿名 400/无痕限额的诊断仍成立，但不影响登录态最终验证。
