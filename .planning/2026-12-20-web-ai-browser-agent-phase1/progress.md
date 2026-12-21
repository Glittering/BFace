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

### 试跑反馈三：空地址栏打开豆包仍不弹登录（底层重构）
- 根因不是选择器：当前豆包页有 `button[data-testid=to_login_button]`，cookie 也确实
  没有登录态；但 `askAi` 在导航后的 `if (!prompt) return { ok:true }` 直接跳过了
  登录门禁。agent 的 `sendAiPrompt` 也各自散落了一份登录检查。
  另外，已在未登录豆包页时再次点 AI 会 `navigate(chatUrl)` 重新载入并把刚点开的
  登录弹窗冲掉，随后看起来“又没弹出来”。
- 收敛为 `ensureChatLogin()` 单一门禁：`askAi` 空输入也会执行；`sendAiPrompt`
  入口也会检查（显式 agent 走这条），所以没有调用方能绕过。登录仍是打开聊天页
  的前置条件，不是发送消息的附带检查。
- 已在未登录的 provider 聊天页时不重复 `navigate`（`isProviderChatPage` +
  cookie missing）。已在登录弹窗打开时再点 AI，弹窗保持、不再 reload。
- 删除所有 `LOGIN_SETTLE_MS`/固定 5 秒轮询窗口；`buildAutoSendScript` 在页面里
  安装一次 DOM MutationObserver：出现“下载电脑版 + 权益”弹窗就点关闭；它随页面
  卸载消失，由事件触发，不靠猜时间。登录入口加 `data-testid="to_login_button"`
  稳定选择器。
- 隔离全新 userData（9299）真实验收：从 example.com 空地址点 AI，约 2.4s 后登录
  弹窗出现；弹窗开着再点 AI，弹窗保持（timeOrigin 未变，无 reload）；关闭后
  再点 AI，101ms 重开；带目标点击仍只开弹窗、ProseMirror 内容为空；agent 入口
  新开标签页约 2.5s 弹登录、未写入内容。`window.__bfacePromoWatcher=true`。
- 新增 AI-26（空输入门禁）/AI-27（未登录聊天页不重载）；AI-11/19/25 按新契约
  调整。全量 156 files / 2617 tests 通过（第二次；首次 GPN-14 独立复跑通过，
  属并行 suite 的 10ms 时序毛刺）：`/tmp/bface-login-gate-full-tests-2.log`。

### Phase 8：常驻会话与豆包页内注入/监听控件
- 读了用户给的真实记录 `https://www.doubao.com/chat/38461267546740482`：4 条助手
  消息，`final` 后面还有一条未回填的 `open_url(eastmoney)`；中间没有新用户消息。
  现结构里 final 就 return、另有 120s/8 步上限与全局 aiAskRun 取消，这是“用一次
  就停”的结构性原因。
- 新增页内控件 `src/preload/ai_agent_ui.cjs`，只挂在豆包 `/chat/` 页（共享
  `ai_providers.getAgentProviderForUrl` 判定），closed ShadowRoot；包含
  「注入提示词/再次注入」「开始/停止监听」「换一个目标页」「收起」，状态由主进程
  单向推送。点击只向主进程发意图，payload 不直接改状态。
- 重写 `src/main/ai_agent.js`：按 tab 的常驻状态机。监听开启后没有总时长/步数
  上限，收到 final 只记录、继续监听；收到工具 JSON 才执行并回填；只有用户停止、
  tab 丢失或 dispose 才结束。另一个 `ai:ask` 不再能通过 `aiAskRun` 取消它。
- 所有入口统一：地址栏的「用豆包操作浏览器」走 `startFromAddressBar`
  （新开聊天、目标页沿用原 tab）；手动打开豆包则用页内按钮注入/监听。每条消息按
  `data-message-id` 只消费一次，旧历史消息先入基线，防止把旧工具调用当新回复。
- 修复 `buildAutoSendScript` 的旧缓存：输入被站点清空后仍存在 `window.__aiBrowserAsk`
  该文本条目，导致相同提示词二次注入不再重填；现在缓存只在编辑器里确有该文本时有效。
- 真实验收（隔离源码实例 9299，拷贝 public profile，未碰用户 9223）发现的三个问题
  均已修复并复验：
  1. 控件原来 fixed bottom-right 盖住了豆包发送按钮（坐标命中控件而非发送），提示词
     留在编辑器却不发，状态还误报 injected。改到 top:64px; right:18px 后真实点击
     注入，提示词发送成功；后续按钮都用 `sendInputEvent` 真点击验证。
  2. 新对话 URL 会 `/chat/` → `/chat/local_…` → 正式 id 连续改写，原逻辑误判
     “切换对话”把 injected 清掉。现在用已见消息 id 锚点 + `local_` 规范化识别；
     只有新 DOM 与此前消息 id 无交集才重置并提示重新注入。
  3. 切换到旧记录时若加载中还读旧 DOM 会误认成同对话，把记录里未回填的 open_url
     批量执行。现在循环在 `webContents.isLoading()` 期间不做切换判断；修后重放
     “新对话监听 → 切到用户给的记录”不再执行任何旧调用，状态变成
     「已切换对话 · 请再次注入提示词」，listening=true、injected=false。
- 隔离实例实际验证：页内真实点击注入 → 正常回复；发目标“读当前目标页标题/验证码”
  → 豆包 read_page → 双面执行 → 回填 → final（PERSIST-8842）；final 后同一窗口
  继续发“打开 second.html 读标题暗号” → open_url → read_page → final（SECOND-9917）；
  再次点注入 → 相同提示词重新发送且模型回复（步骤不增）；停止/恢复按钮分别停止与
  恢复监听；恢复后用 final 再验证一次；地址栏入口另开新对话并完成 read_page/final，
  原监听 tab 保持 listening。
- 测试：新增 14 条 agent 状态机 + 4 条控件测试，AI provider 加 2 条；
  `npx vitest run`：157 files / 2630 tests 全部通过（/tmp/bface-agent-phase8-full-2.log）。

### Phase 8 构建与安装版验收
- `node scripts/build_dmg.cjs --skip-dmg` 成功（3.5.1，app 486.1MB），asar 确认含
  `src/preload/ai_agent_ui.cjs` 以及新 `ai_agent.js`。
- `node scripts/install_app.cjs --force` 安装成功；旧包备份保留。
- 为用主进程 inspector 验证，重启安装版；在**自己新建的测试对话**
  `38461284136728834` 里真实点击页内注入按钮 → 状态 injected=true → 豆包回复；
  随后输入目标，豆包 read_page → 安装版实际执行 → final（PERSIST-8842）。
  验证结束已通过监听 off 停止，只保留「已停止监听」状态；没有在安装版对原记录
  再执行任何工具。
- 已关闭 inspector(9242)、停掉 local fixture；当前 9223 安装版保留两个标签：
  `同花顺`（target）与用户给的豆包记录（active），并把目标切回同花顺。
- **必须如实告知用户**：源码隔离实例虽然 userData 是拷贝的，但登录的是同一个
  豆包账号，会话在服务端共享；在加 `isLoading` 守卫前的复现中，误把用户给的记录
  里未回填的旧 open_url 当成新调用，向该真实记录追加了几轮东方财富工具回填。
  修复后已阻止此类旧记录执行（A-13 与源码重放验证）。未删除/改动原记录来掩盖。

### Phase 9：同组目标 + 标题栏入口（用户反馈）
- 用户指出：普通标签页的调用应该只操作普通标签，无痕组应只在本组操作；
  右下悬浮控件挡内容，想放到豆包标题栏“收起/展开侧栏 + 新建”的右边。
- `ai_agent.js` 的 `targetCandidates` 加 `tab.group === pageManager.groupOfTab(chatTab)`
  过滤；最近的 recentActive 仍按时间优先，但只在该组内选。没有同组可用页时
  target 为 null（UI 显示“未找到可操作页”），绝不从其他组/无痕组回退。
- `ai_agent_ui.cjs` 从 fixed 右下 258px 卡片改成标题栏内的 32px 高按钮：
  `<B> BFace 双面 • 未监听`，默认关闭面板，点一下才展开；面板绝对定位在按钮下方
  （标题栏直接子级，不会左组 overflow-hidden 裁切）；点外部/Escape 收起。
- 锚点是 topbar 的 `[data-testid=create_conversation_button]`（排除 sidebar-skills 内
  同名按钮），host 插在其左组之后的 header 直接子位置。MutationObserver 在 React
  重排、侧栏收起/展开后把 host 挂回；非豆包 host 不安装 observer。
- 单测：新增 A-14 group 隔离（human 不选 private；private 只选 private；无同组
  候选时为 null）、UI-1 位置/不 fixed、UI-3 外部/Escape 关闭、UI-4 重排自动挂回。
  全量 157 files / 2631 tests 通过（/tmp/bface-agent-phase9-full-1.log）。
- 构建安装后真实检查：安装版标题栏 host 位于 x=376,y=8 宽163，紧贴 create 右侧；
  点击展开面板、面板未被裁切；侧栏收起/展开后 host 跟着移动（x96↔376）仍挂回；
  未在记录页触发任何注入。最后恢复两个标签：记录 active，同花顺同组 target，
  状态为未监听、injected=false、steps=0。

### Phase 10：状态可见性 + 删除旧入口 + 监听能力标记（用户反馈）
- 标题栏 BFace 按钮加 1px 边框与底色，未监听/监听中显式区分（监听中绿边浅绿底、
  绿文字+绿点；busy 橙点）；旧“普通文字像非按钮”的问题修复。
- 删除 AI 列表的「用豆包操作浏览器」`[data-agent]` 按钮、分隔线、mousedown 防失焦
  和点击分支；main 的 `ai:ask {agent:true}` 分支、runtime 的 `startFromAddressBar`
  一并删除，启动监听的唯一入口是豆包页内标题栏按钮。
- AI 平台下拉每行出现能力小胶囊：豆包「支持监听」绿色、DeepSeek「不支持监听」灰色
  （由 `listAiProviders().agent` 渲染）。菜单 190px 高度保留，未改其它交互。
- 测试：更新 TB-32 断言菜单无 legacy agent 项、两类 badge 正确；删除 TB-35 与 A-10。
  全量 157 files / 2629 tests 通过（/tmp/bface-agent-phase10-full-1.log）。
- 构建安装后真实截图检查（安装版）：header 按钮有边框，inactive 与模拟 active 的
  绿边/浅绿底两种状态都清晰；AI 菜单显示 DeepSeek「不支持监听」、豆包「支持监听」，
  无「用豆包操作浏览器」行。最后恢复 record active + 同花顺 target，未监听、未注入。

### Phase 11：多标签工作集 + 自动操作不抢前台（用户反馈，严重）
- 定位抢占：`ai_ask.js` 的无条件 `wc.focus()`（sendAiPrompt 初始、pressEnter、
  clickAt）绕开 PageManager 既有 auto 焦点伪造策略；每次监听回填都在走它。
  删除直接 focus，新增 `preparePageInput`（auto=CDP Emulation.setFocusEmulationEnabled、
  never=否、always=旧行为）。runtime 无 setActive，新页 show:false。
- 定位“只能一个标签”：协议只有固定 targetTab + read_page/open_url/final；
  open_url 在同 tab navigate。新增工作页游标和同组标签工作集；协议加
  list_tabs/open_url(新后台页)/navigate/switch_tab/close_tab；prompt 与解析都更新。
  `newTabInGroup` 支持 opts 并透传 show:false；PM-PRIV-8 钉住不切 activeTab。
- 单测：A-15/16/17（新页后台+切回、list_tabs 同组不含私密、close_tab 限制），
  AI-9b（不用 wc.focus，只用焦点仿真），AI-9 改为断言 focus 次数 0；PM-PRIV-8。
  全量 157 files / 2634 tests 通过（/tmp/bface-agent-phase11-full-1.log）。
- 安装版实测：多标签任务 list_tabs→open_url→read_page→switch_tab→read_page→final
  成功，新页同组后台、原页保留、activeTab 未变；Calculator 前台 30s/242 次采样
  0 次双面；Calculator 前台再注入，12s/96 次采样 0 次双面，回复仍到。
- 最后恢复干净窗口：原记录 active、同花顺为同组目标、listening=false/steps=0；
  已关闭 inspector、停本地 fixture；9223 安装版在线。

### Phase 12：新对话空页控件消失修复
- 现场：当前 tab 的 `location.pathname` 是 `/chat` 不是 `/chat/`，且顶部只有
  `siderbar_close_btn`、没有顶部 create_conversation_button；旧路径判定直接
  reject（无 observer），旧 anchor 又只找顶部新建按钮，两处一起导致 host 不挂。
- 修：provider URL 接受 `/chat` 与 `/chat/`；chatKeyOf 对两者返回空会话；
  next new-chat anchor 首选顶部 sidebar toggle（open/closed 两 testid），
  create 按钮仅兜底。测试加 AI-2b `/chat`、A-12 从 `/chat` 启动、UI-5 删掉
  顶部新建按钮仍能挂到 header-left 后。
- 全量 157 files / 2635 tests 通过（/tmp/bface-agent-phase12-full-1.log）；
  构建安装后打开 `/chat`，DOM host 存在于标题栏 x336,y8，截图显示按钮可见。
  当前安装版 9223 留下并激活了 `/chat` 新对话页，便于用户直接确认。

### Phase 13：无痕 1 对话的 open_url 未执行
- 现场读回原对话（无痕:1 tab5）：助手正文“我先帮你开第一个脑洞向的站点。\n
  {"tool":"open_url","args":{"url":"https://absurd.website/"}}”，非 streaming。
  原因不是无目标页（open_url 本来会自己同组开新页），而是旧解析器要求整条回复
  就是 JSON，带一句中文说明就归为 chat 不执行。
- 修复 parseListenableReply：允许前导说明，取最后一个 fence 或以 `}` 结尾的尾部
  完整 JSON；不再误执行夹在正文中间的示例。A-2/A-18 覆盖。
- 补 A-13 读回复在途的新导航竞态：readReplies 回来后若 wc.isLoading 则丢弃重读；
  再走 handleSpaConversationChange。A-19 覆盖“无痕组无初始目标，前导说明+open_url
  仍在本组开新页、不切 activeTab”。
- 全量 157 files / 2637 tests 通过（/tmp/bface-agent-phase13-full-1.log）；
  构建安装（3.5.1）并用原消息文本验证 parseListenableReply 得到 tool=open_url；
  当前窗口已用同账号打开该对话（human 组）并显示页内控件。

- 安装版再次实测（重装重启后同账号打开该对话，当前组在 human）：重新注入后，模型本轮
  输出“我继续打开第二个：无限缩放艺术 ZoomQuilt。\n{"tool":"open_url",...}” → 解析器识别 → 真实新建
  Zoomquilt 标签（title=Zoomquilt - The infinitely zooming image, target id=2,
  state steps=1/toolCalls=1），证明前导说明不再吞掉命令。旧的 absurd.website 消息
  按基线设计没有自动补跑；随后已 listen_off。重启会销毁临时无痕组，这是无痕设计。

### Phase 14：第一性原理复审，回退过度兼容
- 复审结论：`e01d7a0` 的 trailing/fence 容忍属于“内容问题代码化”，已回退。
  `parseListenableReply` 恢复为只认整条 JSON 或整条 json fence；前导说明+JSON 当
  普通聊天，不执行。纯 JSON 但 tool/args 不合规仅置错误状态（“不符合工具协议，
  本次未执行”），不再自动发 correction message；保留读回复在途导航竞态守卫。
- 消除重复：ai_ask 不再自建焦点策略，复用 PageManager._emulatePageFocus;
  runtime 的 noteActiveTab 与 index 的 MRU 更新重复，删掉 runtime 的。
- 保留根因级且通用的：常驻 tab 状态机、同组多标签工具、标题栏控件与 URL 适配、
  焦点修复（无 wc.focus）、旧入口删除、状态/能力标记；未新增 click/fill 等功能。
- 全量 157 files / 2637 tests 通过（/tmp/bface-agent-phase14-full-1.log）。

### Phase 15：扩展网页操作工具（通用原语，复用 PageManager）
- 新增 get_tree(query?)、act(action,target,...)、fill(field,value)、js(<=5000)。
  get_tree 的 interactive 树压缩到 12.7KB、可 query/limit；act 直接转
  executeAction（既有全部动作词，alias 归一），fill 直接转 fill，js 直接转 evaluate。
- 新增单测 A-20（树压缩/过滤/limit）、A-21（直接命中 getTree、executeAction、fill、
  evaluate 参数与错误）、A-22（get_tree→act→fill→js→final 的常驻状态机路由）。
- 全量 157 files / 2640 tests 通过（/tmp/bface-agent-phase15-full-1.log）。
  build/install 后的真实页面验收另记。
- 安装版真实页面验收：构建安装并重启后，tab1 `/chat` + tab2 同组 human 的本地表单页
  （输入“姓名”、按钮“提交姓名”、#out）。启动监听后注入一条协议内的 get_tree 回复，
  BFace 实际执行 getTree（仅当前工作页）并把压缩结果回填豆包；豆包接着自己完成
  `fill`→`get_tree`→`act click`→`read_page`→`final` 的完整闭环：状态 steps=7、
  toolCalls=6、target=本地页、无 error；fixture 输入框值=测试用户，#out=已提交：测试用户,
  #state=已点击提交。随后 listen_off。过程中无新建浏览器控制层，act 走既有 CDP 点击。
- 当前安装版在 chat tab `/chat/38461336774235138`，同组另有验收页 tab2（本地 8766）。

### Phase 16：本机 shell 通道
- 开始：按用户确认的两点方案实现——核心一个 shell 原语；不内建 computer-use。
- 已查清接点：mcp_tools/mcp_server、ws_server 的 TABLESS/TAB_OWN 与 dispatch、
  ai_agent 的 parse/execute/state、preload 面板、test_ai_agent/UI/MCP 预算测试。
- 实现：新增 system_shell（一次性、非交互、cwd 默认 home、timeout 默认 30s/最大
  300s、stdout+stderr 共 32KB、超时杀整个进程组，POSIX login shell / Windows
  cmd /d /s /c + windowsVerbatimArguments）；WS `ui.shell`、MCP `browse_shell`、
  Web AI `shell` 同一实现。
  豆包会话增加默认 false 的 systemEnabled，面板按钮明确显示「本机命令：关闭/已开启」。
- 单测：新增 test_system_shell 5 条；AI 解析/状态机 A-23、UI-6、WS-SHELL-1/2、
  timeout T7；按有意变更更新工具数/annotation/预算/文档计数。
- 第一次全量：158 files / 2651 passed / 1 failed——MCP_INSTRUCTIONS 1693 > 1500。
  删掉新加的常驻说明（工具 schema 已足够；不抬预算）后复跑：
  **158 files / 2652 tests passed**（/tmp/bface-shell-full-2.log）。
- 构建 `node scripts/build_dmg.cjs --skip-dmg` 成功（486.2MB app，asar 确认含
  system_shell.js/shell_limits.js/新 preload）；`install_app.cjs --force` 成功。
- 安装版实际验收（macOS，3.5.1）：
  - WS `ui.shell` 回 `{ok:true,exit_code:7,stdout:"cwd=/private/tmp hello",stderr:"oops"}`；
    另一个 `printf post-restart-ok` 正常重启后仍可用。
  - 真 MCP Client 连接：tools/list=18 且含 browse_shell；callTool 返回 exit_code 0、
    stdout `mcp-shell-ok`。
  - 真豆包页：`systemEnabled` 初始 false；合成一条协议内 assistant 消息 shell →
    steps=1/toolCalls=1，页内出现 `system_disabled`，标记文件不存在（命令没执行）。
    经会话开关开启后同一路径执行 `printf bface-live-ok > /tmp/...; cat ...`：
    文件内容 `bface-live-ok`，steps=2/toolCalls=2，工具结果回填页内。
    观察到副作用后立刻关闭开关；最终 state systemEnabled=false，再 listen_off。
    说明：触发消息是人工合成的，只证明真实 runtime/安装版路由与授权，不是豆包
    自主决策的全流程。没有真实操作该测试命令之外的系统。
  - 用 CDP pierce closed shadow 实际点击面板的「本机命令」按钮：状态日志 true→false，
    截图 /tmp/bface-shell-ui.png 确认按钮/面板真实渲染。面板默认关，styles 正常。
  - 验收后 normal restart 关掉 9242 inspector；9223 上 pid 61481、about:blank 一个 tab。
    测试创建了豆包新对话 38461303144266754（可能留在账号历史里）。

### Phase 17：真实豆包没有用 BFace shell
- 用户实机反馈：聊天 38461371865033474 中，说“使用 shell，读这个项目”，豆包
  回答云沙箱 Linux 没有 /Users 目录。经 SIGUSR1 临时开 inspector 读运行中 runtime：
  systemEnabled=true/listening=true/injected=true/steps=0/toolCalls=0；说明用户开关
  是开的，但豆包根本没输出 BFace 工具 JSON，走的是自带云沙箱。
- 修复提示词的范围矛盾（浏览器-only → 任一 BFace 工具；本机命令不要换云沙箱；
  「系统操作」→「本机命令」；“仅当开启” → “未开启会返回 system_disabled”）。
  已更新 A-1 回归断言；待构建安装后，用 npm start 真实验一次。
- 全量 158 files / 2652 tests 通过（/tmp/bface-shell-prompt-full-1.log），重新构建
  安装。按用户要求停止安装版后用 **npm start** 启动源码（pid 63339，窗口
  visible+focused，9223 正常）；SIGUSR1 临时读 runtime，验证后已关闭 9229。
- 真实新对话 38461337179829250：注入修正提示、system_on、通过 BFace act 在豆包
  输入框输入“使用shell，…读一下这个项目”并 Enter。随后 runtime
  steps=1/toolCalls=1 → steps=3/toolCalls=3；页面有 3 条“BFace 工具 shell 返回”，
  模型执行 `ls -la`、`cat package.json`、`find src`。确认现在**会用 BFace shell**
  （旧对话 38461371865033474 的 steps 一直是 0，走云沙箱）。
- 第 4 次回复 JSON 里含非法的 `\\(` 转义，严格解析报 invalid_json；没有加宽容。
  验收结束已 listen_off + system_off（systemEnabled=false），窗口留在新测试对话；
  原对话未动。npm start 进程和窗口保留给用户继续试。

### Phase 18：提示词补 JSON 转义示例
- 用户建议在提示词里明确指出 `\(` 与 JSON 的 `\\(` 的区别。加了一行 + A-1 断言；
  全量 2652 tests 通过，重建安装并用 npm start 重新启动（pid 65254）。
- 真实新对话 38461205889643010 复测：同样先说“使用shell，读项目”。前 3 次 BFace
  shell 成功，第 4 次仍把单个 `\(` 写进 JSON（position 145 invalid_json）。
  网络抓包 seq 846 的请求体确认新提示词已原样送达（不是漏提示词）。
- 结论：该示例准确但不足以保证模型遵守；没有为此放宽解析或继续堆规则。
  已 listen_off + system_off；9229 关闭；npm start 保留。

### Phase 19：invalid JSON 自动重试一次
- 实现用户选的方案 2：invalid_json 时由 BFace 发一条带 JSON.parse 错误详情的
  纠正消息，让模型只重新输出合法 JSON；一次后仍错就停。仅 JSON 语法错重试，
  unknown_tool 等语义错误不重试；valid/chat/final/stop/inject/切对话复位标记。
- A-24/25/26 新测 + 全量 **2655 tests** 全通过。
- 重建安装、npm start（pid 67014），新对话 38460588803155458 实测：
  同样“使用shell读项目”，最终 **steps=9 / toolCalls=6**，3 次 invalid_json 都自动
  纠正成功，6 次 BFace shell 执行，最后给出项目概览。没有人工重发。
  验收后 listen_off + system_off，9229 关闭，窗口仍可见且 focused。

### Phase 20：DSH computer-use 桥 → 用户否决 → 已 revert
- 3453cb7 接 DSH cua-mcp，用户判定“怎么去搞 dsh 了”，方向错误：需要的是 BFace
  自己的 computer-use，不是 DSH 依赖。执行 `git revert 3453cb7`（5dfe73a），
  重新构建/安装并用 npm start 启动；源码/asar 中已无 computer_use.js 与 computer 工具。
- 回退后全量两次在无关旧测试 GPN-14/A-13 上 2s 超时（当时 load≈10）；各自隔离重跑
  通过，属既有并发时序 flake。待用户确定“BFace 自己实现”还是“内置 MCP client
  安装 computer-use”后再做。

### Phase 21：BFace 自己的 macOS computer-use
- 用户拍板：BFace 只要两个工具，一个 shell、一个自己的 computer-use。写 native Swift
  helper（AX + Quartz）＋ JS 会话，不接 DSH、不做 MCP host。
- 新 `native/computer_use_macos.swift`、`src/main/computer_use.js`、`tests/test_computer_use.js`；
  build_dmg 编译/复制 helper，package script build:computer。
- 单测新增 A-27/28/29、UI-7、CU-1/2；全量 159 files / 2662 tests 通过。
- 真实安装/源码实测：helper tree/click/type/screenshot；真实豆包用 BFace computer 在
  计算器算 7+8 → 15，steps9/toolCalls8。收尾 listen_off + computer_off，计算器清零、
  前台恢复到 WorkBuddy，9229 关。
- 修前发现 activate 会静默失败：NSRunningApplication.activate/AXFrontmost 都不可靠；
  改用 NSWorkspace.openApplication(activates:true) + RunLoop pump 等前台真正切过去。
  type 改为每 grapheme 一个 unicode 事件（之前一次带多字符 Calculator 只吃第一个）。
  重新编译/安装/npm start（pid 83309）；build helper 与 app Resources 的 hash 一致。

### Phase 22：全面审计（2026-12-21）
- 开始读全链：豆包 preload 控件/注入、reply 程序、监听状态机、提示词与 parser、发送、
  shell、原生 computer-use helper 与打包。
- 已确认高危：
  - `/chat` → 已有会话、`local_…` → 另一个已有会话的 URL 变化跳过消息锚点检查，
    会把历史工具 JSON 当新回复执行（H1）。
  - sendAiPrompt / 登录门禁只查 hostname，不查聊天 path；在豆包其它页面会往
    页面里任意 textarea 写 BFace 内容（H2）。
  - 对话切换时清 pendingInject，用户刚点的「注入」被静默吞掉（M3）。
  - 切换对话后 systemEnabled / computerEnabled 仍保留，新对话不需重新授权（M5）。
  - 可信点击/回车结果被忽略，发送失败仍报 ok（M6）。
- 生命周期/可靠性：停监听不取消已启动的 shell；旧 helper 的 exit/error 事件会清掉
  新 helper 的 pending；activate 未切到前台仍报成功，后续 type/key 会进旧 app；
  长时间 type 必然超过 30s 请求超时；截图失败/取消路径遗漏临时文件；工具结果截断
  不是合法 JSON；session 在非监听 tab 关闭后不回收；UI destroy 不清导航监听。
- 下一步按上面排序做修复并用回归测试钉住。
- 已落地修复：
  - 拆出 `ai_agent_protocol.js`（纯提示词/JSON 协议）与 `ai_agent_tools.js`（页面观察与工具
    路由）；`ai_agent.js` 只留每 tab 的会话状态机。豆包 URL / DOM 规则收回 provider 配置。
  - 严格整条 JSON 解析（不再从坏 JSON 里挑子对象执行）；截断结果仍是合法 JSON；
    对话切换全走消息锚点；新增带随机标记的提示词原文锚点，解决真实豆包
    `local_… → 永久数字 id` 时消息 id 尚不存在、误判切换的问题。
  - 切换/离开对话撤销 system + computer 授权；/chat/ 空白新对话保留排队 inject；
    SPA 路由变化（popstate / pushState+DOM 更新）向主进程 hello 重新同步空闲会话。
  - tool 执行中 URL 规范化不会丢回填；旧滚动历史插到已见锚点前只入基线不执行；回复
    扫描仅取尾部 80 条，会话文本缓存只留当前 prompt。
  - 自动发送改走 PageManager 共享 CDP（不再私自 attach），CDP 准备有 1s 上限；
    发送前校验 provider chat path；click/Enter 真实失败返回 send_failed。
  - shell 支持 AbortSignal；timeout/abort 杀进程组 + 事先抓到的 setsid 后代，等
    后代退出后再回执；正常退出+后台占 stdout 不再吊住；stale helper exit 不污染新
    helper；工具结果 18k 截断保持合法 JSON。
  - 原生 helper：type 最多 2000 字；激活未成功不再报 ok；type/key/scroll/坐标 click
    校验 PID 与焦点窗口，type 期间每字符重验前台；安全字段不读 AXValue；错误 code
    保留；截图失败/缩放失败清理临时文件；helper 打包按 arch 独立并稳定 ad-hoc 签名。
- 验证：全量 159 files / **2687 tests** 通过（S-5..S-8 多次单跑复验）；build+安装成功，
  dmg 143.2MB，`verify_build` 全绿（asar 内 130 文件一致，helper arm64）。
- 真实验收：豆包标题栏控件位置/尺寸正常；真实 `/chat/` 注入后 `local_… → 永久 id`
  仍保持 computer 授权。第一次恰逢 loginwindow 锁屏，activate 被新安全闸拒绝，
  未向锁屏/旧前台输入。锁屏解除后补测成功：豆包依次 list → activate → tree →
  click 6、+、7、=，steps=9/toolCalls=8，final 报 6+7=13；native tree 确认计算器
  显示 `6 + 7` 和 `13`。随后全部清除清到 0，恢复原前台 DeepSeek Harness，
  停监听/关电脑操作，标签回到 about:blank，9229 已关。
- 安装版从 app 内启动 helper list：accessibility/screen_recording 均 true。
- 收尾：停监听、computer_off，9229 关闭；最终源码 npm start pid 94589 在 about:blank。

### Phase 23：DeepSeek Web AI（2026-12-21 中午）
- 用户要求把 DeepSeek 也接入豆包同一套页内监听/工具链，并调试好。
- 现状：DeepSeek 只有地址栏 AI 发送配置，没有 agentReply / agentUi；已打开其现有
  `/a/chat/s/<uuid>` 会话做 DOM 侦察。`.ds-message` 无 data-message-id，需要用
  DOM 节点稳定标记/位置指纹；助手正文是 `.ds-assistant-message-main-content`。
- 下一步查输入、发送按钮、流式结束信号、header 锚点，然后落 provider 配置和测试。
- 完成：
  - DeepSeek 的 `chatPathPattern` 限定 `/` 与 `/a/chat/s/<id>`，登录路由 `/sign_in` 明确
    返回 login_required；不会把其它 DeepSeek 页面当聊天页。
  - provider 增加 DeepSeek `agentReply`：`.ds-message` / `.ds-assistant-message-main-content`；
    消息无原生 id → 按 document/path 作用域 WeakMap 稳定打标，SPA 换对话重置序列并用 path
    前缀，避免旧 id 碰撞（同 URL reload 顺序相同仍可对齐）。
  - DeepSeek 生成中识别：主发送按钮的 `.ds-loading` 或启用态方形 stop icon；生成结束前
    不消费助手消息，避免半截 JSON 当指令。
  - 顶栏控件挂在 `._2be88ba` 第一个 `.the-header` 后，实际截图确认 BFace 按钮在标题组
    与右侧分享/新对话按钮之间，不覆盖按钮；控件由 preload 挂载，按钮点击/面板开关由 UI 单测覆盖。
  - 真实 DeepSeek 端到端：根路径点注入后自动发送提示词并变成 `/a/chat/s/<id>`，授权和
    listening 保持；shell 测试 `steps=2/toolCalls=1`，stdout `DS_DEEPSEEK_OK`，final 正确；
    computer list `steps=4/toolCalls=2`，screenshot `steps=6/toolCalls=3`，
    `screenshot_attached:true`，DeepSeek 能描述注入的系统截图。
  - 真实对话切换（SPA/导航到另一对话）后状态： listening true / injected false /
    systemEnabled false / computerEnabled false / status 已切换对话；旧上下文工具不执行。
  - 全量 159 files / **2691 tests** 通过；构建 dmg 143.3MB、安装和 verify_build 全绿。
  - 收尾停监听/关权限，about:blank，9229 关闭，恢复 DeepSeek Harness 前台。
