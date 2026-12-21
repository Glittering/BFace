# Task Plan: Web-AI driven browser agent — Phase 1

## Goal
对比豆包与 DeepSeek，选出一个起点，落地第一阶段能力：用户在地址栏明确发起后，
网页版 AI 通过简单文本协议调用少量双面浏览器工具；提示词、解析和轮询只在任务
进行时加载，任务结束即停止。

Phase 8 起按用户直接要求改为**豆包页内常驻会话**：页内按钮可注入/再次注入
提示词、开始/停止监听；监听不因 final/步数/总时长/另一次 AI 请求结束，
直到用户停止或关页。

## Current Phase
Phase 15 (complete)

## Constraints
- 第一版只做低风险浏览器阶段：先导航、读页面；不做任意 JS、点击/填写、桌面控制。
  **（Phase 15 用户明确覆盖：允许 Web AI 通过既有 PageManager getTree/executeAction/
  fill/evaluate 做网页的点击、输入、选择、滚动、JS 等操作；仍然不做桌面控制。）**
- 不一直注入脚本、不常驻定时器、不改全站页面；只在一次显式任务期间工作。
  **（Phase 8 用户明确覆盖：监听只在用户打开时运行，控件只在豆包聊天页，监听期间
  按 tab 必要轮询；关闭即无轮询。）**
- 页面是远端 AI，只把必要且截断后的观察结果作为数据发回；工具权限由双面校验。
- 复用现有页面能力与 AI 发送逻辑，不造第二套浏览器控制层，不新增端口。

## Phases

### Phase 1: 对比与选择
- [x] 核对豆包/DeepSeek 当前登录与发送条件
- [x] 小样本测试回复读取、生成完成判断和文本协议遵循
- [x] 选起点并记录证据、取舍（选豆包；DeepSeek 当前无可用登录身份）
- **Status:** complete

### Phase 2: 最小设计
- [x] 定义收敛的只读工具集和协议（read_page/open_url/final）
- [x] 定义浏览器侧读回复/等完成、解析、执行、回填、停止的最小闭环
- [x] 定义显式触发入口及按需加载/释放边界（AI 菜单的豆包实验入口；主进程动态 import）
- **Status:** complete

### Phase 3: 实现
- [x] 实现协议/解析/循环与页面读回复适配
- [x] 接入显式触发入口，保持默认路径不变
- [x] 补齐中断、超时、步数、上下文截断
- **Status:** complete

### Phase 4: 验证
- [x] 单测覆盖解析、非法输出、上限、取消、按需加载
- [x] 真实环境完成一次端到端浏览器任务（见 e2e-2026-12-20.md）
- [x] 回归相关 AI/UI 测试；全量测试
- **Status:** complete

### Phase 5: 交付
- [x] 复查 diff、更新记录
- [x] 提交并推送（e9a0117，origin/main）
- **Status:** complete

### Phase 6: 用户试跑修正
- [x] 登录提示在未登录时弹窗并提醒（去掉 agent skipLoginCheck）
- [x] 登录提示后保留 5s 清场窗口，关闭迟到的下载电脑版广告
- [x] 无目标点「用豆包操作浏览器」时聚焦地址栏并明确提示
- **Status:** complete

### Phase 7: 登录门禁归位（用户反馈：空地址打开豆包不弹登录）
- [x] 复现根因：空输入在导航后、登录检查前直接 return；已登录 cookie 缺失也未阻止
- [x] 把登录门禁放到“打开聊天页”层，普通 AI、空输入、显式 agent 共用 `ensureChatLogin`
- [x] 已在未登录聊天页不重复 reload（会冲掉已打开的登录弹窗）
- [x] 去掉 5s 轮询清场窗：页面内 DOM 观察器处理迟到下载广告
- [x] 隔离全新 profile 真实点 AI（空输入/重击/关闭后重开/带目标/agent）验证
- **Status:** complete

### Phase 8: 常驻会话（用户反馈：沟通一次后再调用没反应）
- [x] 读用户给出的豆包会话记录，确认“一次后失灵”的具体现场
- [x] 把一次性 `runBrowserAgent` 循环改为按标签页常驻的监听状态机
- [x] 豆包页内注入 BFace 控件：注入/再次注入提示词，开始/停止监听
- [x] 监听不因 final、步数、总时长或另一次 AI 请求退出；只有用户停止/关页才停
- [x] 修掉相同提示词二次注入时页面发送缓存不重填的问题
- [x] 单测覆盖多轮、final 后继续、重新注入、停止、跨标签互不取消
- [x] 构建安装，在用户当前豆包会话做真实多轮验收
- **Status:** complete

### Phase 9: 同组操作 + 标题栏入口（用户反馈）
- [x] 目标页只从豆包聊天 tab 的同组里选；普通组不跨无痕组，无候选不回退
- [x] 悬浮卡片改成豆包标题栏「侧栏开关 / 新建」右侧的入口按钮
- [x] 默认只占标题栏按钮位置，点击才展开面板；点外面/Escape 关闭
- [x] 侧栏收起/展开与 React 重排后重新挂回同一入口；非豆包 host 不装 observer
- [x] 单测覆盖组隔离、标题栏位置、面板开关、重排重挂
- [x] 构建安装，安装版真实检查标题栏位置、展开面板、侧栏切换
- **Status:** complete

### Phase 10: 状态可见性 + 删除旧入口 + AI 能力标记（用户反馈）
- [x] 标题栏 BFace 控件加边框/底色，明显区分未监听与监听中
- [x] 删除 AI 下拉里的「用豆包操作浏览器」旧入口及其 main/runtime 分支
- [x] AI 选项按 `agent` 能力显示「支持监听 / 不支持监听」小标记
- [x] 单测覆盖旧入口不存在、能力标记、按钮 active 状态
- [x] 构建安装，安装版截图检查状态按钮与 AI 列表
- **Status:** complete

### Phase 11: 多标签工作集 + 不抢用户焦点（用户反馈）
- [x] 查清单页根因：协议只有固定 targetTab，open_url 同 tab navigate
- [x] 加同组标签工作集与游标工具：list_tabs/open_url(新后台页)/navigate/switch_tab/close_tab
- [x] open_url 默认开同组后台新页（show:false），原页/activeTab 不变
- [x] 删除自动路径无条件 wc.focus；改页面焦点仿真，遵 AI_BROWSER_FOCUS 策略
- [x] 单测覆盖多标签、同组隔离、close 限制与不调 wc.focus
- [x] 安装版实测多步标签切换 + Calculator 前台采样确认 0 次抢焦点
- **Status:** complete

### Phase 12: 新对话空页控件消失（用户反馈）
- [x] 复现 `/chat`（无尾斜杠）被 provider 判定拒绝、空页头部无新建按钮
- [x] URL 判定接受 `/chat` 与 `/chat/`，chatKeyOf 对两者一致
- [x] 标题栏锚点优先用顶部侧栏开关，新建按钮只做兜底；保留 non-closed-ShadowRoot
- [x] 加 AI-2b `/chat`、A-12 从 /chat 启动、UI-5 空页无新建按钮测试
- [x] 全量测试、构建安装、安装版 /chat 页面截图确认
- **Status:** complete

### Phase 13: 无痕 1 会话的 open_url 未执行（用户反馈）
- [x] 读原消息：前导中文说明 + 末行 JSON，streaming=false
- [x] 修解析器：容忍前导说明/末尾 fence，仍拒绝正文中间示例
- [x] 补 readReplies 在途时开始导航的竞态保护
- [x] A-18/A-19 复核无目标无痕组 open_url；A-2 加解析变体
- [x] 全量测试、构建安装并用原消息验证解析 → open_url
- **Status:** complete

### Phase 14: 收益/复杂度复审与回退
- [x] 复审各轮改动：区分根因能力、用户要求、内容问题、重复实现
- [x] 回退 trailing JSON 容忍与自动纠错消息（模型内容不合规不当代码兜底）
- [x] 保留导航竞态保护；焦点策略复用 PageManager，删重复 MRU 更新
- [x] 全量测试 157 files / 2637 tests
- **Status:** complete

### Phase 15: 更多网页操作（用户明确扩展）
- [x] 盘点并复用 PageManager.getTree/executeAction/fill/evaluate，不造第二套控制层
- [x] 加 get_tree（压缩 interactive 树）/act（既有全部动作词）/fill/js（限长）
- [x] 无站点特判；加结果大小上限和 query/limit，避免上下文爆炸
- [x] A-20/A-21/A-22 + 全量 157 files / 2640 tests
- [x] 构建安装并做真实页面验收（豆包自主 fill→act→read→final，页面值确认）
- **Status:** complete

### Phase 16: 本机 shell 通道（用户选定方案）
- [x] 核心 `system_shell`：一次性命令、cwd/timeout、输出上限、超时杀进程组
- [x] 现有 MCP 工具 `browse_shell` + WS `ui.shell`，复用同一实现；不加插件系统
- [x] 豆包 Web AI：`shell` 工具默认关闭，当前会话面板显式开启后可用
- [x] 不内建 computer-use；不联网下载工具（后续可选 computer-use MCP 由用户接入）
- [x] 单测 + 全量测试 + 构建安装 + 真实 WS/安装版验收
- **Status:** complete

### Phase 17: 豆包不用 BFace shell（用户实机反馈）
- [x] 复现并读取 runtime 状态：开关已开/监听中，但 steps=0，模型走了豆包云沙箱
- [x] 修根因：提示词把 shell 排除在“需要输出 JSON”的 BFace 工具之外；统一「本机命令」称谓
- [x] 重测真实豆包：新的 BFace shell 调用进入 runtime 并实际执行
- [x] 全量测试、构建安装、用 npm start 打开并确认
- **Status:** complete

### Phase 19: invalid JSON 自动重试一次（用户选方案 2）
- [x] invalid_json 保留 parse 错误详情，BFace 发通用一次性纠正请求
- [x] 一次后仍 invalid_json 就停；仅 JSON 语法错重试，语义错误不重试
- [x] A-24/25/26 + 全量 158 files / 2655 tests
- [x] 安装 + npm start + 真实豆包验证：3 次 invalid_json 都被修正，最终 6 次 shell 完成
- **Status:** complete

### Phase 20: computer-use via DSH（用户判定方向错误，已撤回）
- [x] 尝试让 Web AI 的 computer 工具转接 DSH `cua-mcp`，提交 3453cb7
- [x] 用户指出：豆包网页→BFace 注入→BFace 操作电脑，不该多出 DSH 依赖
- [x] `git revert 3453cb7` → 5dfe73a，删除 DSH 桥、computer 工具、截图上传和文档
- [x] 重新构建安装并用 npm start 启动；运行版确认不再含 computer_use 桥
- [ ] **待定**：BFace 自己实现 computer-use，还是 BFace 内建 MCP client 安装 computer-use
- **Status:** reverted / pending decision

### Phase 21: BFace 自己的 computer-use（macOS 原生助手）
- [x] 不依赖 DSH/MCP：`native/computer_use_macos.swift` 小 JSON-lines 助手，AXUIElement + Quartz
- [x] `computer` 单工具：list/tree/activate/click/set_value/type/key/scroll/screenshot
- [x] 每次会话一个懒启动助手；tree element refs 是真实 AXUIElement，下一次 tree 使旧 id 失效
- [x] `computerEnabled` 独立开关（默认关）；截图按点分辨率附到当前豆包对话
- [x] 构建：`npm run build:computer`，build_dmg 编进 `Contents/Resources/computer-use-helper`
- [x] A-27/28/29、UI-7、CU-1/2；全量 159 files / 2662 tests 通过
- [x] 真实豆包实测：用 computer 页面算 7+8=15（steps9/toolCalls8）
- **Status:** complete

### Phase 22: Web AI → shell / computer-use 全面审计
- [x] 审计注入控件、监听状态机、提示词/协议、自动发送、shell、computer-use 的全部边界
- [x] 修高危：对话切换重放旧回复、在非聊天页误发、排队注入被切换吞掉、桌面输入错投
- [x] 修生命周期：停监听/关权限/关 tab/退出时取消 shell、关闭 helper、释放会话
- [x] 修可靠性：CDP 唯一 owner、发送失败回执、shell 进程树/超时/后台子进程、helper 旧进程竞态
- [x] 补回归测试，跑全量测试、构建安装并做真实页面/桌面抽查
- [x] 复查最终 diff 与文档；提交并推送
- **Status:** complete

### Phase 23: DeepSeek Web AI 接入
- [x] 摸清 DeepSeek 登录态、输入/发送、消息 DOM、流式状态与 URL 结构
- [x] 配好 provider 的 agentReply / agentUi，必要处支持无 data-message-id 的消息身份
- [x] 接上页内控件、注入、监听、回填，修复站点差异
- [x] 单测 + 全量测试；构建安装
- [x] 真实 DeepSeek 端到端：注入/监听/工具调用/final
- [x] 复查 diff、文档并提交推送
- **Status:** complete

## Key Questions
1. 两个站点的回复 DOM、流式完成信号、登录/拦截是否可可靠识别？
2. 模型是否稳定只按协议输出一次工具调用，并把工具结果当数据继续？
3. 如何证明“不用时不占资源”：无注入、无定时器、无后台循环？

## Decisions Made
| Decision | Rationale |
|----------|-----------|
| 先只做低风险工具 | 页面内容可能诱导模型；任意 JS/写操作和桌面控制风险过高 |
| 工具执行在 BFace 主进程完成 | 网页只产生结构化文本，页面不直接连 9223 |
| 单独显式入口、默认关闭 | 满足使用才加载，不改变现有发送行为 |
| 一步只调用一个工具，最多 8 步、总时限 120s | 原型先证明闭环，控制上下文与等待时间 |
| 第一阶段用豆包 | 本机已有可用会话；DeepSeek 在所有现有 profile 都只有登录页 |
| 登录检查是“打开聊天页”的前置条件 | 打开和发送是两个动作，不能让空输入绕过登录门禁 |
| 未登录且已在聊天页时不重载 | 重载会销毁已经打开的登录弹窗，留下“什么也不发生”的假死 |
| 迟到下载广告用页面级 DOM 观察器 | 广告比登录按钮晚出现，固定清场时间窗是时序赌博；观察器随页面卸载销毁 |
| 会话监听按 tab 持有，不由全局 `aiAskRun` 取消 | 用户在同一个豆包窗口里持续沟通；另一个 AI 请求不能把正在工作的会话悄悄停掉 |
| 页面内控件负责注入与开关，主进程负责读取/执行/回填 | 用户在豆包页随时可恢复协议；一条消息只进入监听器一次，失败不清会话 |
| 常驻会话没有总时长/步数上限 | “长期沟通”不能被 120s/8 步的结构上限截断；只由用户停止或关闭标签页结束；单次发送失败只显示错误、不撤监听 |
| 系统能力只加一个 `shell` 原语，MCP 也暴露 | OS 已有通用接口；不按 open_app/click_screen 等桌面动作扩工具，不内建 MCP 客户端/插件下载器 |
| Web AI 的 shell 按会话显式开启，默认关 | 豆包会读不可信网页；外部 MCP 客户端本身是用户主动配置的调用通道 |
| 开关后不做命令正则/逐条审批 | 机制与策略分离；命令内容无法可靠判安全，显式授权就是信任边界 |
| 工具名 `browse_shell` / RPC `ui.shell` | 沿用现有 browse_/ui.* 命名约定（预算、发现性与 skill 引用测试都钉着前缀） |
| 不加常驻 instructions 句子 | 常驻预算是 1500 字符；工具自己的 description/schema 已说明，实测加一句超预算，删掉 |

## Errors Encountered
| Error | Attempt | Resolution |
|-------|---------|------------|
| planning-with-files init script failed (CRLF parsing) | 1 | 手工创建同格式的隔离计划文件 |
