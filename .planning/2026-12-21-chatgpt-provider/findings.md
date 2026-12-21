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
