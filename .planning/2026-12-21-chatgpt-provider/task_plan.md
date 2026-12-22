# ChatGPT 平台适配

## 目标（用户 2026-12-21 22:59）

为 BFace 适配 ChatGPT：地址栏 AI 按钮的打开/跳转/自动发送/登录检测，以及聊天页
页内监听与 BFace/电脑工具调用；实测、测试、提交、构建安装并清理测试标签。

## 已核实事实

- 当前 HEAD `9f75861`，工作区只有始终未跟踪的 `AGENTS.md`。
- BFace 已安装，WS 9223。新增的测试标签是 **tab 14**，`Agent 2` 组，
  `agent:1797865235856-8xwdqs`，`https://chatgpt.com/`，**未登录**。
- 页面是 ChatGPT 的 unauth-mweb 界面。可见 textarea：
  `textarea#mobile-composer-prompt`（placeholder 询问 ChatGPT，aria-label 与 ChatGPT 聊天）。
  发送按钮 `button[aria-label="发送消息"]`，生成时变成 `button[aria-label="停止生成"]`。
- 未登录页面有登录/免费注册入口；document.cookie 仅 `oai-did` 等匿名 cookie。
  用户 tab 12 也显示相同未登录页面。不存在登录态。
- 文件上传有三个隐藏 input（`#octane-mobile-composer-photos-input` 等），
  另有“添加文件等”菜单按钮；后续需实测上传/截图回传。
- 已用可信 CDP 输入 `请只回复：ChatGPT 地址栏测试 OK` 并点击发送按钮。
  点击后 textarea 清空、按钮变“停止生成”，但 60s+ 没有回答、body 没有用户消息；
  network 只见 pending 的 analytics fetch。需继续查请求是否真正发出。

## 下一步

1. [已完成] 诊断发送阻塞：确认是慢网络；等待 2–3 分钟可成功，不需登录。
2. [已完成] 实测入口/DOM：`data-message-role`、普通 id、data-message-streaming、markdown。
3. [已完成] provider + reader idAttribute + widget 锚点 + 浮框高度 + 登录提示。
4. [已完成] 聚焦 tests：provider 42、agent 45、UI 19、tabbar 55。
5. [已完成] 全量 tests → README 更新 → commit `c86ec7e` → build/install → 恢复用户标签。
6. [已完成] 实机验证 widget 顶栏锚点、面板、电脑操作开关、注入按钮。
7. [已完成] ChatGPT trustedInput + blur、登录态 union 选择器、idAttributes、header slot 锚点、
   截图附件 selector 修复 → 全量测试 → commit → build/install → 登录态实机自动发送、监听、
   read_page、computer screenshot 附件回传 → 清理。

## 约束

- 遵循 AGENTS.md：根因架构、简单、有证据、写盘、每改一次 commit。
- 不提交 `AGENTS.md`。

## 2026-12-22 01:02 状态

- 已回退 `be1f5a6` 的 `need_type` type 切换（多行 Enter 风险 + 证据混入身份限额），
  回到 `wc.insertText` + blur；全量 159 files / 2711 passed，待 commit。
- 匿名 ChatGPT 目前持续 400；最终自动发送/监听端到端验证需登录或等限额恢复。
- 回退已提交 `a31e0d4` 并 build/install；用户 8 个标签已恢复，测试标签与本地服务器已清理。


## 2026-12-22 08:34 完成

- 最终安装构建对应 commit `4dfb5c4`；全量 159 files / 2714 passed。
- 登录态 ChatGPT 实机端到端通过：自动发送、监听、read_page、computer screenshot
  （`screenshot_attached:true`，会话内图片附件）。证据与结论见 findings.md 末尾。
- 已停止监听、关闭电脑操作与面板；用户标签 2–9 保留，ChatGPT tab7 当前对话激活；
  测试标签和本地测试服务器已清理；`AGENTS.md` 仍未跟踪、未提交。
