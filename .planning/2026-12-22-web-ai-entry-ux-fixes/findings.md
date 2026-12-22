# Findings

## 实机证据（commit 6ae8e74 的已安装构建）

- 豆包 tab3 有 host；ChatGPT `/` 也有 host，但 rect 为 0×0。
- 千问 tab5 URL `https://www.qianwen.com/chat`，`getAgentProviderForUrl` 返回 null（正则不匹配无 id 的 `/chat`）；页面无 host。tab4 `/chat/<id>` 正常。
- ChatGPT `/`：`document.querySelectorAll('header')` 有两个，第一个 rect 0×0，第二个 rect [0,0,1264,52]；两个都有 `[data-app-shell-header-slot="start"]`。host 在第一个 header 里，因此不可见。
- 新聊天标签的 DOM 结构：`header > [data-app-shell-header-slot="start"]`；`createAiAgentUi` 的 findHeaderAnchor 用 `header > span:first-child`、`header [data-app-shell-header-slot="start"]` 两个选择器。
- ChatGPT 登录态上一次完整验证时标签在 y=10~42（有 header 内边距），这次新聊天落在 0×0 壳中，属于另一个路径。

## 决定

- Qwen 正则改为 `^/(?:$|chat(?:/[^/]+)?/?$)`：同时接受 `/chat`、`/chat/`、`/chat/<id>`。
- `findHeaderAnchor`：有排版时优先选有正尺寸 header 的 anchor；没有布局（JSDOM）保留旧回退。`apply()` 在 host 仍 connected 但自身 0×0 时，尝试找到另一个可见 header 并迁移。
- ChatGPT `agentUi.hostGapLeft = 12`; `placeHost()` 每次重算时设置 host marginLeft。
- 不改变操作页选择规则（沿用 Phase 9 的同组 recentActiveTabs 设计）；修好 Qwen 后会跳过它。ChatGPT 显示 Google 是用户最近活动非 AI 页面，可在面板里换目标。

## 实机复核（87e0c7b 安装后）

- Qwen `/chat` 页 host 已出现：[812.3,14,171.7,32]；ChatGPT `/` 页 host 在唯一可见 header 内：[272,10,171.7,32]，`style.marginLeft=12px`。
- 豆包面板的操作页变为 `chatgpt_百度搜索`，不再是千问；千问 `/chat` 已被识别为 AI 聊天页并从可操作候选里排除。
- ChatGPT 面板仍显示 `Google 搜索`——当前会话是首次打开时按最近活动非 AI 页解析的结果。要操作别的页面，点「换一个」；这是 `resolveTargetTab` 的既有规则，不是 Qwen bug 的残留。

## 追加（08:57）：ChatGPT 顶栏目测点击没反应

- 用户报告新开 ChatGPT tab 里双面标签点击没反应。tab10 host rect `[272,10,171.7,32]`，`ui.act` CDP 点击可以打开面板；所以不是 JS 监听或遮挡到 DOM 的普通问题。
- 根因：host 被挂在 ChatGPT 的可见 header内，该 header computed `-webkit-app-region: drag`（Electron 窗口拖拽区）；真实鼠标落在拖拽区会拿去拖窗口，click 不会到 shadow 内按钮。CDP `Input.dispatchMouseEvent` 绕过拖拽区，所以自动化仍能点开。
- 修：`:host` 规则（在 `all: initial` 后）加 `-webkit-app-region: no-drag`。不能在 `host.style` 断言：JSDOM 会直接丢弃不认识的 vendor 属性；测试改为断言 `controller.mounted.shadow` 的 style 文本包含该声明。实机安装后应查 getComputedStyle(host).webkitAppRegion === 'no-drag'。
- 约束：尝试 cua OS 真实点击验证时 `getApp('com.glittering.ai-browser')` 返回 `APP_ACCESS_TIMED_OUT`（审批超时），按规则不重试；用 computed style + 发布后请用户点一次确认。

## 安装后核对（b1238ef）

- 安装后恢复 9 个用户页签（旧 tab10 → 新 tab8 active；旧 tab2–7 → 新 tab2–7；旧 tab8 → 9；旧 tab9 → 10）。
- tab7/8 的 ChatGPT host 都在可见 header 内 rect `[272,10,171.72,32]`；父 header computed `webkitAppRegion=drag`、pointer-events:none；**host computed `webkitAppRegion=no-drag`**（装前是 none），即新 CSS 生效。tab5 千问 `/chat` host 仍在 `[812.31,14,171.72,32]`。
- 真实 OS 鼠标点击未能复核（cua 审批超时）；CDP 点击和 computed no-drag 证据已有。发布后需要用户点一次确认。
