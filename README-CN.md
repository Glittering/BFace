<h1 align="center">BFace · 双面</h1>

<p align="center">
  <b>人和 AI，双面共生。</b><br>
  你登录，它干活。<br>
  <b>授权可见，操作任何后台。</b>
</p>

<p align="center">
  <em>以淘宝、群晖、npm 为例——任何你每天登录的后台，都能是下一个。</em>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/Glittering/BFace/main/docs/marketing/hero-loop.gif" alt="BFace · 双面：人和 AI，双面共生。你登录，它干活。授权可见 · 操作任何后台。以淘宝、群晖、npm 为例——任何你每天登录的后台，都能是下一个。" width="820">
</p>

**AI 已经会操作浏览器了，但它登不进你的后台。**

扫码、2FA、滑块、支付——它卡住；靠截图猜页面——又贵又容易点错。BFace 是一个常驻登录、对人可见、由本地 AI Agent 驱动的桌面浏览器：这些要人的步骤，你在同一个真实窗口里顺手接一次，登录态留在本机，Agent 接着在你已登录的会话里干活——页面读语义树（不靠截图），Canvas 白板从绘制层直接读字（不靠 OCR），一个浏览器还能同时伺候几个 Agent、几个账号。

**授权可见，操作任何后台。** 淘宝、群晖、npm 只是三个例子：你的 CRM、投放后台、自媒体、财务系统、OA、学校或公司门户——任何需要登录的地方，人机共窗，你随时看得见 Agent 点了哪、填了什么；要人接手的扫码、2FA、支付，你顺手接一下就行。

**给谁用**：要 Agent 打理已登录后台的多平台运营、电商、投放、自媒体，以及想把浏览器接进自己 Agent 的开发者。

**一句话开始**：把[这句安装提示词](#one-line)发给你正在用的 Agent，或终端一行 `npx -y @glittering0717/bface start`。

<p align="center">
  <em>57 秒实录：三句提示词，三个真实后台——在淘宝开个店、在群晖上开个 Docker 部署测试网站、在 npm 创建 Token 再撤销。</em><br>
  <em>画面只有 BFace 浏览器，字幕只有你发出去的那句话。</em>
</p>

https://github.com/user-attachments/assets/620386b5-602b-4be5-b08b-9b1ec3c235e2

<p align="center">
  <sub>视频原文件：<a href="https://github.com/Glittering/BFace/blob/main/docs/marketing/demo_agent_backends.mp4">demo_agent_backends.mp4</a> · 分镜与剪辑规划：<a href="https://github.com/Glittering/BFace/blob/main/docs/marketing/DEMO_VIDEO_STORYBOARD.md">DEMO_VIDEO_STORYBOARD.md</a> · 人机轮流操作原版演示：<a href="https://github.com/Glittering/BFace/blob/main/docs/marketing/demo2.gif">demo2.gif</a></sub>
</p>

| 现在的办法 | 卡在哪 |
|---|---|
| 纯人工操作 | 慢、重复，人被绑在屏幕前 |
| 截图 + 视觉模型 | 认不出页面结构，容易点错，成本高 |
| 无头 AI 浏览器 | 拿不到你的登录态，扫码 / 2FA 就卡死 |
| **BFace 双面** | **人机共窗：人做人的步骤，Agent 做 Agent 的步骤；语义优先不靠猜** |

<p align="center"><b>人能做的，它都能做。</b></p>

<p align="center">
  <a href="https://github.com/Glittering/BFace/blob/main/README.md">English README</a> ·
  <a href="https://github.com/Glittering/BFace/releases">Download</a> ·
  <a href="https://www.npmjs.com/package/@glittering0717/bface">npm package</a>
</p>

> 旧名兼容：项目原名为 `ai-browser`，自 v3.5.0 起统一更名为 **BFace（双面）**；旧 npm 包 `@glittering0717/ai-browser`、CLI 命令 `ai-browser` 与旧 MCP 配置名仍可正常调用。

---

<a id="one-line"></a>
## 一句话开始

**把这句话原样发给你正在用的 Agent：**

> 读一下 <https://github.com/Glittering/BFace/blob/main/llms-install.md>，按里面的说明在我电脑上装好 BFace，并把 BFace 的 MCP server 配到你自己的客户端里；配完提醒我新开会话。

Agent 会自己装好浏览器、登记 MCP。新会话里让它列出浏览器工具，看到 `browse_navigate` / `browse_get_tree` / `browse_act` 等就通了。**如果你更想自己动手**，终端一行：

```bash
npx -y @glittering0717/bface start
```

国内网络下载引擎慢，前面加 `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`；然后把 [接入你的 Agent](#connect) 里那 5 行 JSON 粘进客户端配置（桌面安装包与更多方式见[安装](#install)）。

---

<a id="tests"></a>
## 3 个小测试：5 分钟学会用

每个测试都是「发一句话给 Agent → 看结果」。做完这三个，你就学会了 BFace 的日常：读页面、人机交接、以及它在截图方案全瞎的 Canvas 场景里能做什么。

### 小测试 1 · 30 秒：让它读懂一个页面

> **发给 Agent**：用 BFace 打开 news.ycombinator.com，按顺序列出前 10 条标题和链接。读树时带上 `ax: true`，链接会带 `url`。

**你会看到** Agent 调 `browse_navigate` → `browse_get_tree`，直接给你一张干净的标题 + 链接清单，全程没有截图。

**这说明** 「读页面」读的是语义树：每个可交互元素有稳定 ID，后面的点击、输入都按 ID 来，不靠坐标猜。一次读树是几百 token 的文本，截图要多花几十倍。

### 小测试 2 · 1 分钟：你登录，它继续

> **发给 Agent**：用 BFace 打开 github.com。如果显示未登录，就停下来叫我在浏览器窗口里登录，我回你「好了」你再继续；登录后告诉我右上角的用户名。

**你会看到** Agent 停下来等你。你直接在它打开的真实窗口里登录（密码、扫码、2FA、滑块都归你），回一句「好了」，它重新读页面接着干。

**这说明** 人和 Agent 共用一个窗口：它卡在登录/验证时不会报错退出，你伸手，它继续。登录态留在本机 `~/.ai-browser`，明天、下周它还是登录的。

### 小测试 3 · 2 分钟：在纯 Canvas 白板上写字，再把字读回来

> **发给 Agent**：用 BFace 打开 excalidraw.com，先为本页开启 canvas 捕获并重载（`browse_canvas` 的 `configure`，`reload: true`）；然后选文本工具在画布上写一句「你好，双面」，最后不靠截图、不靠 OCR，把画布上的文字连同字体和坐标读回来。

**你会看到** 一行 JSON——那是 `fillText` 的原始字符串，不是 OCR 猜的：

```json
{
  "text": "你好，双面",
  "font": "20px Excalifont, Xiaolai, sans-serif",
  "at": { "x": 10, "y": 13.2, "width": 937.4, "height": 42.2 }
}
```

**这说明** 纯 Canvas 应用里没有任何 DOM 节点：accessibility tree / Playwright 什么都读不到，截图要 OCR 猜还烧视觉 token；BFace 在 2D 绘制调用层直接取字符串。canvas 捕获默认关闭（包一层 `getContext` 是站点一眼能见的痕迹），所以只为你点名的这一页打开。

---

**目录**

- [一句话开始](#one-line)
- [3 个小测试：5 分钟学会用](#tests)
- [它是什么](#what-is)
- [安装](#install)
- [接入你的 Agent（MCP 必配）](#connect)
- [18 个 MCP 工具](#tools)
- [日常使用（使用者）](#daily)
- [部署与运营（运营者）](#operate)
- [安全与权限边界](#security)
- [故障排查](#troubleshooting)
- [兼容性与已知边界](#limits)
- [文档与支持](#docs)

---

<a id="what-is"></a>
## 它是什么

**一句话定位**：需要登录态、有验证码、又不想让 AI 靠截图瞎猜的浏览器自动化。

**BFace 解决什么问题**

- **登录态持续存在**：浏览器 Profile 和网站会话跨任务、跨重启保留，不必每次从零登录。
- **人和 Agent 使用同一个窗口**：登录、扫码、滑块和人工验证由你完成；浏览器始终是真实窗口，你随时可以抢过鼠标键盘。
- **语义优先，而不是截图优先**：常规页面读取使用角色、标签、值、状态和可执行动作构成的语义树；截图只用于视觉诊断。
- **本地接口**：通过 MCP 接入 Claude Code、Cursor、Codex、Trae 等客户端，也可以直接调用本地 WebSocket JSON-RPC（`ws://127.0.0.1:9223`）或 CLI。

| | 截图 + 视觉模型 | BFace（双面） |
|---|---|---|
| 上下文成本 | 每一步一张图，视觉 token 是文本的几十倍 | 纯文本语义树 |
| 页面一动 | 坐标全废 | 语义节点有稳定 ID |
| 富文本编辑器 | 光标都进不去 | Draft.js / ProseMirror / Quill / CKEditor 同一条通道 |
| Canvas 内容 | OCR 猜 | 绘制层直接取字符串（需开启，默认关闭） |
| 登录态 | 每次临时实例 | 常驻会话，扫一次码长期有效 |

**适合**：需要 Agent 操作已登录后台、管理系统、学校/办公门户或其它真实网站的本地使用者，以及需要长期运行一个共享浏览器的运营者。

**不适合**：无头 CI 自动化、大规模爬取、验证码破解，或取代确定性 Playwright 测试。BFace（双面）是面向本地 Agent 的浏览器运行环境，不是通用测试框架。

**先认识几个名词**

| 名词 | 含义 |
|---|---|
| **BFace 浏览器** | 常驻的 Electron 桌面应用，真的开窗口、真的渲染页面；Agent 通过它干活，人随时可以接手。 |
| **Agent 客户端** | Claude Code、Cursor、Codex、Trae、Claude Desktop 等；通过 MCP 或本地 WebSocket 控制浏览器。 |
| **MCP 接入** | 在客户端配置里注册 `npx -y @glittering0717/bface mcp`。它是把工具递到 Agent 手里的桥，不是浏览器插件。 |
| **标签组** | 浏览器按归属给每个 Agent 会话分一组专属标签页；人的标签页照旧平铺。 |
| **profile（身份池）** | 具名的登录态池：同名标签页共享一份 cookie，不同名互相看不见；不传就用公共池（`public`）。 |
| **数据目录** | 默认 `~/.ai-browser`：浏览器 Profile、Cookie、日志、下载记录都在这里（Docker 下是数据卷 `/data`）。 |

<p align="center">
  <em>Agent 读到的是一棵带角色、标签、值和动作的语义树——按元素 ID 操作，不靠截图猜坐标。</em><br>
  <a href="https://github.com/Glittering/BFace/blob/main/docs/marketing/demo.gif"><img src="https://raw.githubusercontent.com/Glittering/BFace/main/docs/marketing/demo.gif" alt="BFace 语义树演示" width="820"></a><br>
  <sub>复现：<code>npm start</code> 后 <code>node examples/feed-tree.mjs</code></sub>
</p>

---

<a id="install"></a>
## 安装

三种方式按需选一种。**装完 App 或装完技能都还不能直接用，必须完成下一节「接入你的 Agent」的 MCP 注册。**

### 方式 A — 桌面安装包（适合只想用的人）

到 [Releases](https://github.com/Glittering/BFace/releases) 按你的系统与 CPU 架构选附件。不同 Release 提供的安装包可能不同，**以对应 Release 的实际附件为准**；常见命名：

- macOS：`BFace-<版本>-arm64.dmg` 或 `BFace-<版本>-x64.dmg`
- Windows x64：`BFace-<版本>-win32-x64-Setup.exe`（安装版）或 `BFace-<版本>-win32-x64-portable.zip`（便携版）
- Linux x64：`BFace-<版本>-linux-x64.tar.gz`

macOS 构建是完整 ad-hoc 签名、未公证：首次打开若提示“无法验证是否包含可能危害 Mac 的恶意软件”，到 **系统设置 → 隐私与安全性** 点「仍要打开」即可（新版 macOS 已无右键打开绕过），步骤见 [macOS 首次打开说明](https://github.com/Glittering/BFace/blob/main/docs/MACOS-FIRST-LAUNCH.md)。

打包版首次启动会把 BFace 登记为**可选**默认浏览器（macOS 的 URL 声明、Windows 的当前用户浏览器能力登记、Linux 的 `~/.local/share/applications/bface.desktop`），不会覆盖你已有的默认选择。

### 方式 B — npx（通用，也是 MCP 桥）

需要 **Node.js ≥ 22.12.0** 和桌面会话；当前引擎为 **Electron 45（Chromium 156）**。首次启动会准备约 110MB 的 Electron 引擎（只下载一次；npm ≥ 11 默认跳过依赖安装脚本时，启动器会自己下载）。

```bash
npx -y @glittering0717/bface start     # 打开可见的 BFace 窗口
npx -y @glittering0717/bface mcp       # MCP stdio server（客户端配置用的就是它）
npx -y @glittering0717/bface skill install   # 可选：安装随包附带的 Agent 技能
```

国内网络下载 Electron 慢的话，加镜像：

```bash
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npx -y @glittering0717/bface start
```

`skill install` 会更新已装客户端（WorkBuddy、Claude Code、Codex、Trae CN 及 `~/.agents/skills`）的技能目录，并清理旧的 `ai-browser` 托管副本。

### 方式 C — 源码（面向开发 / 贡献者，最重）

没有适配你平台的安装包、安装包出问题，或者你要改代码时使用。`npm install` 会拉完整依赖树（约 276MB），再加 Electron 引擎（约 100MB）。

```bash
git clone https://github.com/Glittering/BFace.git
cd BFace
npm install
npm start
```

下载慢同样设置 `ELECTRON_MIRROR`（或写进项目 `.npmrc` 的 `electron_mirror=`）。装完先确认二进制真的在：`ls node_modules/electron/dist`。启动成功会打开 1280×800 的窗口，终端打印 `BFace WS server listening on ws://localhost:9223`。

---

<a id="connect"></a>
## 接入你的 Agent（MCP 必配）

> 下载桌面 App 或安装 Skill，只会装上软件本体，并不会自动把 MCP 工具注册到每个 Agent。**安装不算完，必须在目标客户端注册下面这段 MCP server 配置，然后新开一个会话**；新会话中应能看到 `browse_navigate`、`browse_get_tree`、`browse_act` 等工具。没有 `browse_*` 工具时，Agent 只会说工具不存在，或退回通用电脑操作——那种方式改值不触发页面事件，保存时提交的还是旧值。

把这段 JSON 加进你的 MCP 客户端配置（现成模板：[examples/mcp-config.json](https://github.com/Glittering/BFace/blob/main/examples/mcp-config.json)）：

```json
{ "mcpServers": { "bface": {
  "command": "npx",
  "args": ["-y", "@glittering0717/bface", "mcp"]
} } }
```

**任何支持 MCP 的 agent 都要配，不是 Trae 专属，装了 App / 装了技能都不算数**。各客户端配置位置（内容都是上面那段 JSON）：

| 客户端 | 配置位置 |
|---|---|
| Claude Desktop | 设置 → 开发者 → 编辑配置（`claude_desktop_config.json`） |
| Claude Code | `claude mcp add bface -- npx -y @glittering0717/bface mcp` |
| Cursor | `~/.cursor/mcp.json`（或项目内 `.cursor/mcp.json`） |
| Codex | `~/.codex/config.toml` 的 `[mcp_servers]` 段 |
| Cline / Roo | 扩展设置 → MCP Servers → Add，粘贴上面的 JSON |
| Trae 中文版 | 设置 → MCP → + 添加 MCP Servers → 手动配置 |
| Windsurf | `~/.codeium/windsurf/mcp_config.json` |
| Gemini CLI | `~/.gemini/settings.json` 的 `mcpServers` |
| Roo Code / Kilo Code | 扩展设置 → MCP Servers → Add |
| OpenCode | `opencode.json` 的 `mcp` 段 |
| Zed | `.zed/settings.json` 的 `context_servers` |
| 其它 MCP 客户端 | 配置文件里找 `mcpServers` 段，上面那段 JSON 通用 |

两个最常见的“配了没反应”：

- **必须新开会话。** 工具列表在会话开始时固定；就算 MCP 面板显示已连接，旧对话也不会突然多出工具。
- **客户端若拿不到 shell 的 PATH，就把 `command` 写绝对路径。** GUI 应用启动时 PATH 往往很精简，裸写 `npx` 会找不到。macOS + Homebrew 用 `"/opt/homebrew/bin/npx"` 最稳，自己的路径用 `which npx` 查。

**30 秒验证**：新会话里让 agent 列出浏览器工具，应该看到 `browse_navigate` / `browse_get_tree` / `browse_act` / `browse_fill`（共 18 个）。如果只看到通用的电脑操作 / 截图工具，说明这个 agent 没连上 MCP——回上面查配置并新开会话。如果你的客户端有按 agent 勾选工具的开关，也要确认 `bface`（旧名 `ai-browser` 仍兼容）已勾选。

**不用自己先启动浏览器。** 第一次 `browse_*` 调用时，MCP server 会探测 9223 端口，没有在听就自动拉起 Electron 并等待最多 30 秒；如果你装了桌面 App 或长期开着一个窗口，所有客户端共用它（再次启动只会聚焦已有窗口）。

> **一个数据目录 / 端口只有一个共享浏览器实例**：每个 Agent 有自己的标签组（可选具名 profile），但共享同一份登录态与下载目录。Agent 用完只关自己的标签页，不关浏览器；停浏览器是运营者的显式操作 `bface stop`。

更偏 agent 的兜底说明可以贴 [examples/AGENT_INSTRUCTIONS.md](https://github.com/Glittering/BFace/blob/main/examples/AGENT_INSTRUCTIONS.md) 到 `CLAUDE.md` / Cursor Rule / 系统提示；自动安装类 Agent 可读更短的 [llms-install.md](https://github.com/Glittering/BFace/blob/main/llms-install.md)。

---

<a id="tools"></a>
## 18 个 MCP 工具

共 18 个，刻意保持很小：每个工具 schema 每轮都会进 Agent 的上下文。唯一清单见 [src/main/mcp_tools.js](https://github.com/Glittering/BFace/blob/main/src/main/mcp_tools.js)。

| 工具 | 干什么 |
|---|---|
| `browse_navigate` | 在你自己或指定 `tab` 里打开页面 |
| `browse_get_tree` | 把页面读成语义树 + 页面上下文（弹窗、必填提示、消息、统计） |
| `browse_act` | `click` / `type` / `setContent` / `clear` / `focus` / `hover` / `scroll_to` / `upload` / `get_value` / `drag` / `press` / `wheel` 等 |
| `browse_fill` | **改字段首选**：`{field,value}` 按可见字段名定位、真实键形输入、blur 提交、回读比对，回执带 `matched`；不会点保存 |
| `browse_diff` | 快照 + 对比，显式返回 `changed` / `unchanged`——**证明操作到底有没有生效** |
| `browse_capabilities` | 探测页面提供什么、该走哪条路（结构化数据 / 语义树 / 指针手势） |
| `browse_repaint` | 窗口显示旧画面时强制重绘，返回 `repaint_count` |
| `browse_downloads` | 列出标签页的下载及落盘路径（异步，点完导出要轮询） |
| `browse_canvas` | 读 canvas 的文字、区域、绘制调用（需开启 canvas 捕获） |
| `browse_evaluate` | 在页面上下文里跑 JS 表达式（5000 字符上限，拒绝 Node 标识符） |
| `browse_scroll` | 滚动页面或把元素滚进视野（仅文档滚动；canvas 用 `browse_act` 的 `wheel`） |
| `browse_wait` | 轮询直到条件成立：按钮可用、弹窗出现、文本包含、URL 包含 |
| `browse_tabs` | 标签页：`list` / `new` / `close` / `switch` / `window` / `keep_alive`；`switch` 默认切自己的目标，加 `show:true` 让人看到；`new` 不抢人正在看的页（除非 `show:true`） |
| `browse_network` | 像 Chrome Network 面板一样查请求：`list` / `get` / `clear` / `configure`（含响应体，敏感头默认脱敏） |
| `browse_auth_state` | 这个标签页还登录着吗？是否被踢到登录页（很便宜，不建树） |
| `browse_screenshot` | 视口 / 元素截图（png/jpeg/webp、clip、fullPage），**诊断用**，不是常规读路径 |
| `browse_errors` | 浏览器记录的最近错误（崩溃、导航失败、RPC 失败）及提示 |
| `browse_shell` | **不是网页工具**：在本机执行一次性 shell 命令（你的系统权限，默认主目录，超时 30s、最长 300s，输出有上限，无沙箱） |

### 常用要点

- `browse_get_tree` 支持 `subset: "interactive"`（省掉纯布局分支）、`mode: "diff"`（只回上次读之后出现/消失的节点）、`ax: true`（走可访问性层，链接会带 `url`）。
- **`type` 追加，`setContent` 替换**：`type` 在光标处写（`params.at`: `end` 默认 / `start` / `cursor`）；整段重填用 `setContent` 或先 `clear`。
- 树的 `value` 超过 200 字会被截断（节点带 `value_truncated` / `value_full_length` / `value_fetch` 提示）；读全文用只读的 `browse_act {action:"get_value"}`。
- **指针手势是一等公民**：`drag`（`dx`/`dy`、`to_x`/`to_y`、`to_target`、锚点 `from_anchor`/`to_anchor`，或 `from_x`/`from_y` 从空白处起手）、`press`（`key` 或 `keys` 序列）、`wheel`（`delta_x`/`delta_y`，`hold:["Control"]` 做画布缩放）。`browse_scroll` 走 `window.scrollBy`，对无限画布无效。
- **`actions` 由行为推断**，不只看 `role`：计算样式是 pointer / drag 光标、有 `draggable="true"` 或 `onclick` 的节点会带上 `click` / `drag`。
- `browse_network` 从标签打开那一刻就开始抓，含 POST 请求体；请求头默认脱敏（`authorization` / `cookie` → `[REDACTED]`），要看加 `include_sensitive_headers: true`。
- 大多数工具接受可选的 `tab`；**省略 `tab` 打你自己的工作页**（解析顺序：点名的 > 你自己的 > 人正在看的 > 第一个）。

### 回执怎么读（别把“失败”当成“页面没内容”）

- **`effect_state`** 是每个操作回执都带的判定：`committed`（已送达并被页面确认，别重试）/ `none`（可证明什么都没发生，重试安全）/ `unknown`（证明不了，先读页面再决定，默认值）。目标找不到时还会带 `ref_diagnosis`：`stale`（读树后该重读引用）/ `never_seen`（从没出现过，重读也没用）/ `present_in_tree`（在树里但 DOM 找不到：iframe、shadow root 或已脱离）。
- **`browse_diff`**：先 `snapshot` 基线，操作后 `diff`，`verdict` 显式给 `changed` / `unchanged`；省略 `js` 时做站点无关的 DOM 快照，并会对挂在 `window` 上的应用数据模型做指纹（Canvas 应用拖节点、改控件时 DOM 一动不动也能判 `changed`）。
- **`browse_capabilities`**：不熟站点先问它——返回树的规模与角色分布、canvas 数、同源 iframe、应用全局对象、已调用的 JSON 端点，以及推荐路线：`L1_structured_data`（读写应用自己的模型）/ `L2_semantic_tree` / `L3_pointer_gestures`。
- **读失败不伪装**：`context.sources` 逐源报 `status` 与 `reason_code`；`browse_auth_state` 读失败返回 `logged_in:null`（未知，不是未登录）；`modal_appeared` 从未完整观察时返回 `satisfied:null`；`page_coverage` 量不了时给 `null` 而不是 0。

更完整的契约、参数细节与 canvas 说明见 [docs/AGENT-REFERENCE.md](https://github.com/Glittering/BFace/blob/main/docs/AGENT-REFERENCE.md)。

### 页内 Web AI 监听（豆包 / DeepSeek / 千问 / ChatGPT / 元宝）

打开豆包、DeepSeek、千问、ChatGPT 或元宝的聊天页，点标题栏里的「BFace 双面」按钮，先点「开始监听」，再点「注入提示词」。「开始监听」只准备监听，不会自动发送提示词；「注入提示词」只在监听已开启时有效。控件由 preload 的隔离世界挂载，主进程按标签维护会话：读取新的助手回复、执行工具并回填结果，直到点「停止监听」或关闭标签页。五个平台使用各自的 DOM 适配。

「操作双面」和「操作电脑」是两个独立的标签页级开关，默认开启，用户可随时关闭（关闭后相应工具返回 `system_disabled` / `computer_disabled`）。切换对话保留开关选择，但会中止在途的 shell 并关闭电脑助手，避免旧对话的副作用延续到新对话。同一平台内的登录/风控中转页不算切换对话。

面板里的「发送间隔」用最小–最大两个输入框按秒设置（最多两位小数），每次发送前在区间内以 0.01 秒为步长随机取延迟；0 表示不等待，输入框失焦后生效，设置跨重启保存。默认一条助手回复只执行一个工具调用；多个已确定、不依赖中间结果的浏览器操作可以用 `batch` 一次提交（2–5 步，仅限 `read_page`、`get_tree`、`act`、`fill` 等浏览器工具），按序执行、遇错即停、合并回填。

### 操作电脑（computer-use，页内 Web AI）

在豆包 / DeepSeek / 千问 / ChatGPT / 元宝 标题栏的 BFace 面板里勾选「操作电脑」，可给**当前标签会话**开启桌面控制。BFace 自带一个很小的 macOS 原生助手（`native/computer_use_macos.swift`，Accessibility + Quartz），不依赖外部 MCP 服务；源码运行先 `npm run build:computer`。首次使用需在 macOS 系统设置 → 隐私与安全性里给 BFace / Electron 开「辅助功能」和「屏幕录制」。当前只实现 macOS。

Web AI 的 `computer` 工具用 `action` 选操作：`list`（运行中的应用与权限）、`activate`、`tree`（无障碍元素 id/role/label/value/actions/bounds）、`click`（元素 id 或屏幕点 x,y）、`set_value`、`type`、`key`（如 `cmd+l`）、`scroll`、`screenshot`。截图按屏幕点分辨率附到当前对话的下一条工具结果消息里，坐标 1:1；每次 `tree` 会替换旧 id；`type` 最多 2000 字。`type`、`key`、`scroll` 和坐标点击只发给最近一次 `activate` 或 `tree` 选定的应用；前台变了就返回 `app_not_frontmost`，不会误发给前面的别的应用。

豆包、DeepSeek、千问和 ChatGPT 都会把 `screenshot` 作为当前对话附件回传（元宝暂不支持自动附截图，结果标注 `attachment_unsupported`）；附件上传失败会在工具结果里明确标出，不会伪报为已附加。

---

<a id="daily"></a>
## 日常使用（使用者）

### 需要人时：登录 / 扫码 / 滑块 / 支付

Agent 会停在自己这一轮回复里说一句（例如“请在浏览器窗口扫码，完成后回复已完成”），然后等你回话。**没有 `chat` / `message` / `ask_user` 这类“交接工具”**，也不需要：浏览器窗口一直开着，你随时用鼠标键盘操作同一个窗口。完成后 Agent 会重新 `browse_get_tree` 确认新状态再继续。脚本化示例见 [examples/with-human.mjs](https://github.com/Glittering/BFace/blob/main/examples/with-human.mjs)。

两个实际后果：

- **Agent 不会关掉浏览器**：它只关自己的标签页（`browse_tabs {op:"close"}`）；关掉整个浏览器会打断其他 Agent 和你的窗口。要停整个浏览器用运营侧命令 `bface stop`。
- **登录态会保留**：标签页使用 `persist:ai-browser` 会话分区，Cookie 和会话跨重启存活；通常每个站点每台机器人工接手一次就够。

### 几个 Agent 同时用同一个浏览器

每个 WebSocket 连接（每个 MCP 进程）有**自己的工作标签页**。调用省略 `tab` 时按「点名的 > 你自己的 > 人正在看的 > 第一个」解析：

- `browse_tabs {"op":"new"}` 开新页**不顶掉用户正在看的页**（要让人看加 `show:true`）；唯一例外是用户眼前还是没被动过的启动页。
- `browse_tabs {"op":"list"}` 在你自己那条上标 `mine: true`；要看人的页，找 `group: "human"` 的条目显式传 `tab`，读一下不会抢走它。
- 你的页被**别人**关掉，下一次调用会明确报错（`-32001`），不会静默落到别人的页面上；自己关自己的页照浏览器惯例落回可见页。
- 点链接弹出的新页只把**目标**挪过去；只有打开者本身是可见页时才挪**视野**。
- 不同标签页完全并行；两个 agent 同时往同一个输入框打字不做协调，值校验会如实报 `input not verified`。

**标签组：每个 agent 一块自己的地方。** 归属分 `group = 'human' | 'agent:<会话>'`。Agent 连上后第一次要动页面又还没有目标时，浏览器会开一页空白标签归到它自己的组（MCP 与 CLI 都会自报家门），结果里附一次提示 `{"workspace": {"tab": 7, "group": "Claude", "created": true, ...}}`，所以 agent **永远不会**默认开在你正看的那一页上。标签条上你的标签照旧平铺，每个 agent 组折叠成一个 pill（组色 + 名字 + 页数）：**悬停** pill 竖着列出这一组的页面，**点击** pill 弹出缩略图宫格，一页一格；点开组里的页只是“你看”，不改 agent 的目标。

- **组上限**默认 8（`AI_BROWSER_TAB_LIMIT`）：超了是拒绝并给出可关清单，不是悄悄挤掉一页。页面自己弹的窗（`window.open` / `target=_blank`）没法拒绝时，会关掉本组最久没用、不在人眼前、没有挂着对话框、没有未提交输入、没有进行中下载的那一页，并在 `list` 的 `evicted` 里告诉你；实在没有候选就允许超限一页。
- **声音只跟人眼前那一页**：除当前标签外一律静音（`muted: true`），按住的是输出不是播放（`currentTime` 照常走）；`AI_BROWSER_BG_MUTE=0` 可整体关掉。
- **受信输入打的是你指的那一页**，不只是人眼前那一页：每个 `click`/`type`/`drag` 等动作前会确认目标页可见，收不到就不投递并如实回 `success:false` + `input_blocked:true`（`AI_BROWSER_INPUT_FOCUS=0` 只关闭“补焦点伪造”，关不掉“如实报错”）。
- 带尺寸的 `window.open(..., 'width=420,height=520')` 请求（登录框、支付二维码）会按请求的矩形作为浮层摆在父页面上，不另开独立窗口；`ui.list_tabs` 给这类 tab 多带一个 `popup` 矩形。

### 多个账号与无痕组

同一台机器要给两个店铺、两个邮箱、两个后台各登一个账号，不用再开第二个浏览器：**建标签页时给一个名字**，同名共用一份 cookie，异名互相看不见。

```json
{"tool":"browse_tabs","args":{"op":"new","url":"https://example.com","profile":"shop-a"}}
```

```bash
# 裸 WS / CLI 同一个能力
bface call ui.new_tab '{"url":"https://example.com","profile":"shop-a"}'
bface call ui.profile_list
bface call ui.profile_delete '{"profile":"shop-a"}'
```

不传 `profile` 就走你现在这份登录态（`public`），老调用不用改。身份绑在**标签页**上，不绑域名：这一页里点开的 `target=_blank`、`window.open`、302 跳到别的域名，出来的页都跟着同一份 cookie。身份在建页那一刻定死，运行期没有“把这页换个池”的接口。

**五条边界，先想清楚再用**

1. **一个池就是一个账号**。同池开两页登两个账号，第二个会把第一个顶掉——两个账号要两个池。
2. **关页不等于登出**。cookie 落在 `<userData>/Partitions/` 里；要真清空得删池（`ui.profile_delete`，池里还有页时会拒绝并告诉你哪几页）。
3. **不是安全边界**。能读你磁盘的同一个人也能读那些目录；它解决的是“别串号”，不是“防人”。
4. **不是 agent 间的权限控制**。任何 agent 知道名字就能进同一个池。
5. **代价是内存**。每个池是一份独立的 Chromium 存储与缓存分区；池数量上限默认 16（`AI_BROWSER_MAX_PROFILES`）。

名字很宽松：中文、大小写、前后空格都行（统一归一，`Acct-1` 与 `acct-1` 是同一个池），最长 32 个字符，不能带空格、斜杠或控制字符。你自己点 “+” 开出来的页仍在公共池里。

**无痕组**：标签栏 “+” 右边的眼镜图标 = 开一个无痕组。每点一次是独立的一间：自己的 cookie、自己的灰色 pill（“无痕 N”），跟公共池、别的无痕组、agent 的任何池都不相通。它不落磁盘（内存 session，退出即清空），组里继续开页用组浮层底部的「＋ 新建一页（同一身份）」或看着无痕页时点 “+”；关掉最后一页即回收，不限组数。它只隔离 cookie / 本地存储，IP、UA、时区与普通页一样——不是 Tor。

### 后台运行与长活模式

```bash
AI_BROWSER_START_HIDDEN=1 npx -y @glittering0717/bface   # 起来但不出窗口
```

窗口隐藏 / 最小化时，读树、点击、输入、滚动、上传、下载、应答对话框、抓包、截图、白屏自检全部照旧。点 Dock 图标（或 `browse_tabs {"op":"window","visible":true}`）随时把窗口叫回来，显示的是**你**上次在看的那一页，agent 的任务不受影响。代价是每个标签页都占一份合成资源（和 Chrome 多标签一个量级）。

- **不抢焦点**：调用 `browse_tabs` 或动作时窗口不会弹到最前；`AI_BROWSER_FOCUS=always` 可回到旧行为，`AI_BROWSER_FOCUS=never` 连页面焦点伪造都不碰（代价：隐藏窗口下受信输入会被 Chromium 丢弃，动作会如实失败）。
- **后台节流**：活跃页、working 租约内的页（默认 60s，`AI_BROWSER_TAB_WORK_MS`）、正在播媒体的页自动全速；其余后台页交给 Chromium 正常节流。需要**长期**后台全速的页（挂课、播视频、计时）点标签上的闪电图标，或让 agent 调 `browse_tabs {"op":"keep_alive","tab":N}`（直到 `on:false` 或关页，tab 内跳转不清）；`{"op":"keep_alive","all":true}` 或顶栏「更多 → 长活模式」让整个浏览器不节流（重启复位）。`ui.list_tabs` 会报 `keep_alive` / `awake` / `throttled`。

### 命令行与 WebSocket 接口

MCP 是薄适配层；同一套能力有三扇门：MCP stdio（`bface mcp`）、本地 WebSocket JSON-RPC（`ws://127.0.0.1:9223`，方法 `ui.*`）、CLI（`bface call ui.xxx`）。CLI 是配置出问题时最省事的应急通道：

```bash
bface status                                   # 在跑吗？pid / port / tabs
bface ensure                                   # 幂等：没开就拉起
bface call ui.list_tabs
bface call ui.get_tree '{"subset":"interactive"}'
bface call ui.navigate '{"url":"https://example.com"}'
bface stop                                     # 运营者：优雅停止共享浏览器
```

`call` 把原始 `result` 作为一行 JSON 打印（可直接 `| jq`），成功退出 0、失败 1、命令行错误 2。长 JSON 用 `-` 从 stdin 读。另有 `--port` / `--timeout` / `--pretty`。

| 常用 `ui.*` 方法 | 对应 MCP 工具 |
|---|---|
| `ui.get_tree` / `ui.act` / `ui.navigate` / `ui.evaluate` / `ui.scroll` / `ui.wait` / `ui.screenshot` / `ui.errors` / `ui.capabilities` / `ui.downloads` / `ui.auth_state` / `ui.repaint` | 同名 `browse_*` 工具 |
| `ui.list_tabs` / `ui.new_tab` / `ui.close_tab` / `ui.set_active_tab` / `ui.set_tab_keep_alive` / `ui.set_keep_alive_all` | `browse_tabs` |
| `ui.network_list` / `ui.network_get` | `browse_network` |
| `ui.canvas_list` / `ui.canvas_read` / `ui.canvas_capture` / `ui.canvas_configure` | `browse_canvas` |
| `ui.snapshot` / `ui.diff` | `browse_diff` |

**安全边界与两处差异**：带 `Origin` 请求头的握手会被关闭（1008）；浏览器必发、脚本不发，所以网页驱动不了控制面。WebSocket 方法参数是 camelCase（如 `focusedOnly`），`ui.act` 的逐动作参数嵌在 `params.params` 下。`ui.subscribe` 只在裸 WebSocket 上可用（MCP stdio 会丢服务端通知）。更多见 [skills/bface/references/cli.md](https://github.com/Glittering/BFace/blob/main/skills/bface/references/cli.md)。

---

<a id="operate"></a>
## 部署与运营（运营者）

### 本机常驻

BFace 是为“长开”设计的：浏览器窗口可以一直开着，Agent 随用随连。下文 `bface ...` 命令来自全局安装（`npm i -g @glittering0717/bface`），没装全局命令时用 `npx -y @glittering0717/bface ...`（源码目录里是 `node bin/bface.cjs ...`）。

| 操作 | 命令 / 接口 | 说明 |
|---|---|---|
| 启动可见窗口 | `bface start`（`npx -y @glittering0717/bface start`） | 已有一实例时只会聚焦它 |
| 后台启动 | `AI_BROWSER_START_HIDDEN=1 bface` | 不出窗口，点 Dock 图标随时叫回 |
| 幂等拉起 | `bface ensure` | 没开就拉起，开了直接返回 |
| 看状态 | `bface status` | 不会拉起浏览器；返回 `running` / `pid` / `port` / `tabs` |
| 停止 | `bface stop` | 优雅停止整个共享浏览器；**MCP 不提供关闭浏览器的工具** |
| 端口/实例 | `AI_BROWSER_PORT`、`AI_BROWSER_USER_DATA` | 同一数据目录有单实例锁；并行实例要同时换这两个 |

- 默认控制端口 **9223**，只绑 `127.0.0.1`。改端口时所有客户端（App、MCP、CLI）都要保持同一个 `AI_BROWSER_PORT`。
- 同一 `AI_BROWSER_USER_DATA` 只能有一个实例；跑 e2e 或第二个实例要换数据目录（例：`AI_BROWSER_PORT=9701 AI_BROWSER_USER_DATA=/tmp/ab-test bface ensure`）。
- **升级**：npm 用 `npm i -g @glittering0717/bface@latest`（旧包名同步发布）；桌面版下载新安装包覆盖安装；源码版 `git pull && npm install`。升级后重启 BFace 即可，**只要保留数据目录，登录态与 profile 池都在**。

### 数据、日志与自愈

**数据目录（默认 `~/.ai-browser`，`AI_BROWSER_USER_DATA` 可改）**

| 路径 | 内容 |
|---|---|
| `~/.ai-browser/`（Electron userData） | 浏览器 Profile、Cookie、网站登录态、本地设置 |
| `~/.ai-browser/Partitions/` | 具名 profile 池的 cookie 存储 |
| `~/.ai-browser/logs/error.jsonl` | 主进程异常日志（2MB × 4 滚动，附最近 20 条 WebSocket 调用；`boot` 没有配对 `shutdown` 说明上次硬崩） |
| `~/.ai-browser/profiles.json` | 已知 profile 池记录（无痕组不写入） |
| `~/.ai-browser/download-history.json` | 下载历史与用户选过的下载目录 |
| `~/.ai-browser/.gpu-off` | GPU 在 2 分钟内连续崩两次后的“改用软件合成”标记；删掉可恢复硬件加速 |
| 系统下载目录（默认） | 下载文件；`AI_BROWSER_DOWNLOAD_DIR` 可改（Docker 下为 `/data/downloads`） |

- **备份**：停掉 BFace（`bface stop`）后复制整个数据目录即可保留登录态、Cookie、profile 池与设置；不要只备份程序本体。
- **异常横幅**：窗口底部红条是主进程异常（BFace 自身的 bug，不是页面问题）。它故意不是模态框（模态框会阻塞主进程数秒）；红条显示消息和日志路径，点 `×` 关闭，进程继续跑。`AI_BROWSER_ERROR_BANNER=0` 可关横幅（日志照记）。
- **查错**：`browse_errors` / `ui.errors` 读最近错误，或直接 `tail` 日志。异常发生在窗口创建前时会退回一次原生弹框（记 `error_dialog_fallback`）。
- **网络看门狗**：每 30 秒探测一次；连续 5 轮失败会广播 `network_wedged` 并自动重启 Electron（MCP 客户端会自动重连，整个过程约 2 分钟）。默认探测 `example.com` + `www.baidu.com`，**任一**可达即算存活；用 `AI_BROWSER_WATCHDOG_URLS` 改目标，`AI_BROWSER_WATCHDOG=0` 关闭。不要只设一个你的网络够不着的目标。
- **GPU 自动降级**：2 分钟内 GPU 进程连续崩两次会写 `.gpu-off` 并自动重启到软件合成。

### NAS / Docker：群晖单机运行

当前运营基线是**一台 NAS、一个 Docker Compose 项目、一个 BFace 容器、一个持久化数据卷**（不扩 Worker、不建集群、不做公网映射）。它提供一个长期在线、人类可通过网页查看、局域网 Agent 可通过 MCP 操作的真实桌面浏览器。

| 用途 | 当前实例地址（示例） | 认证 / 说明 |
|---|---|---|
| 人类查看桌面 | `https://<NAS-IP>:6083` | KasmVNC Viewer；HTTPS Basic Auth，用户名 `ai-browser`；映射 NAS 6083 → 容器 6080 |
| Agent 连接 MCP | `https://<NAS-IP>:9235/mcp` | HTTPS Streamable HTTP + Bearer Token；映射 NAS 9235 → 容器 9233 |
| 内部控制 WebSocket | 容器内 9223 | **不对局域网发布** |

**凭据分三层，互相不替代**

- **Viewer 密码**：只有需要看桌面的管理员知道。可用只读密码文件（`AI_BROWSER_VIEWER_PASSWORD_FILE`，优先）或环境变量 `AI_BROWSER_VIEWER_PASSWORD` 预设；都没设时只在首次启动生成并持久化。登录后首页可查看/复制 MCP Token、一键复制 MCP JSON。
- **MCP Token**：给 Agent 的 Bearer Token，只在 Viewer 首页手动点「重新生成」才会轮换（旧 Token 立即失效并关闭旧 session；重启/升级不会自动轮换）。
- **Viewer 管理密钥**：`/data/auth/viewer-admin-token`，只注入受 Basic Auth 保护的 Viewer 页面，不显示、不复制给 Agent。**Agent 即使有 MCP Token 也不能轮换它**。
- **CA**：客户端（Agent 所在机器）必须信任本实例的 `/data/tls/ca.crt`（可从 Viewer 首页下载或 `docker cp`）；**CA 私钥、服务器私钥、管理密钥永远不交给 Agent**，导出 CA 私钥即泄露整个 TLS 边界。

**持久化数据卷 `/data`（不能丢）**：`user-data/`（Profile、Cookie、登录态）、`downloads/`、`tls/`（CA、服务器证书、Viewer 密码/哈希）、`auth/`（MCP Token、Viewer 管理密钥）。删除数据卷 = 浏览器资料、Cookie、下载、凭据和 CA 一起永久丢失（会像全新安装，旧客户端信任与旧 Token 全失效）。

**运营守则**：改镜像不动数据卷；改 Compose 先备份；停容器不删卷；**不要 `docker compose down -v`**；不要换 Compose 项目名或数据卷来“升级”（会挂到一个新卷）；只开放 6083 与 9235，不做公网 Tunnel / 端口转发；备份必须同时包含当前生效的 `compose.yaml` 与命名数据卷（卷里有 Cookie、私钥、密码、Token，按敏感数据保管）。

部署、启动/停止、取凭据、安装 CA、Compose 配置、镜像更新、备份恢复与排障的完整步骤见：

- [群晖单机 Docker 部署与使用手册](https://github.com/Glittering/BFace/blob/main/docs/product/SYNOLOGY-SINGLE-INSTANCE-GUIDE.md)
- [docker/README.md](https://github.com/Glittering/BFace/blob/main/docker/README.md)（文件职责索引）
- [.env.example](https://github.com/Glittering/BFace/blob/main/.env.example)（NAS/Linux 宿主变量模板）

### 配置项速查（环境变量）

最常用的运营/使用项；完整清单（含浏览器身份的二分诊断开关）见 [docs/SPEC.md 的「配置（环境变量）」](https://github.com/Glittering/BFace/blob/main/docs/SPEC.md#配置环境变量)。

| 变量 | 默认 | 作用 |
|---|---|---|
| `AI_BROWSER_PORT` | `9223` | 本地控制 WS / MCP 探测端口；所有客户端保持一致 |
| `AI_BROWSER_USER_DATA` | `~/.ai-browser` | 数据目录（登录态、日志等） |
| `AI_BROWSER_START_HIDDEN` | 关 | `1` 后台模式：进程起来但不出窗口 |
| `AI_BROWSER_DOWNLOAD_DIR` | 系统下载目录 | 下载保存根目录 |
| `AI_BROWSER_TAB_LIMIT` | `8` | 每个 Agent 标签组的标签上限（人的组不限） |
| `AI_BROWSER_BG_MUTE` | 开 | `0` 关闭“只有当前标签出声” |
| `AI_BROWSER_FOCUS` | `auto` | `auto` / `always` / `never`（见「后台运行」） |
| `AI_BROWSER_INPUT_FOCUS` | 开 | `0` 只关焦点伪造补偿，不关“如实报错” |
| `AI_BROWSER_WATCHDOG` | 开 | `0` / `off` / `false` / `no` 关闭网络看门狗 |
| `AI_BROWSER_WATCHDOG_URLS` | `example.com, www.baidu.com` | 看门狗探测目标（任一可达即存活） |
| `AI_BROWSER_SANDBOX` | 关 | `1` 打开 Chromium OS 沙箱（受限终端里可能起不来，见「安全」） |
| `AI_BROWSER_WS_ALLOW_ORIGIN` | 关 | `1` 放开 Origin 检查，仅调试 |
| `AI_BROWSER_CANVAS_HOOK` | 关 | `1`/`on` 全站开启 canvas 捕获；`a.com,b.com` 按域；`0` 关 |
| `AI_BROWSER_ERROR_BANNER` | 开 | `0` 关闭窗口内红条（日志照记） |
| `AI_BROWSER_GPU` | `auto` | `on` / `off` 强制硬件或软件合成 |
| `AI_BROWSER_PERMISSIONS` | 未设 | 自动放行媒体权限：`media` / `microphone` / `camera` / `*`（谨慎使用） |

**只用于排查、线上不要动**：`AI_BROWSER_UA`（自定义 UA 必须带自家产品 token 如 `BFace/3.5.14`，纯 `Chrome/xx` 会被 Google 登录按 Chrome 自证标准拒掉）、`AI_BROWSER_IDENTITY=0`、`AI_BROWSER_BRANDS=chrome`、`AI_BROWSER_CLIENT_HINTS=0`。

---

<a id="security"></a>
## 安全与权限边界

- **本机控制面没有 token**：WebSocket 只绑 `127.0.0.1:9223`，带 `Origin` 的握手被拒（网页驱动不了它），但本机同用户进程可以直接连接。**不要转发 9223，不要暴露到不可信网络**；`AI_BROWSER_WS_ALLOW_ORIGIN=1` 只用于调试。
- **页面与 Node 是隔离的**：`contextIsolation:true` + `nodeIntegration:false`；`browse_evaluate` 有 5000 字符上限并拒绝 Node 标识符（两条传输通道一致）。
- **OS 沙箱默认关闭，是有意的**：受限 shell（IDE 终端、部分 CI）里 Chromium 的 OS 沙箱起不来，会报 `sandbox initialization failed: Operation not permitted` 并在我们的代码跑起来之前就静默退出。`AI_BROWSER_SANDBOX=1` 可以打开它；如果打开后启动即退、一点输出都没有，就是它——去掉这个变量。
- **`browse_shell` 有真实副作用**：它是唯一面向本机而不是标签页的工具，以你的 OS 权限执行、无沙箱。外部 MCP 客户端要由用户主动配置后才能用；页内 Web AI 需要该标签会话的「操作双面」开关（默认开，用户可关）。
- **页内 Web AI 会读不可信网页**：监听与「操作电脑」按标签页授权、默认开启、用户可随时关闭；关闭后返回 `system_disabled` / `computer_disabled`；切换对话会中止在途 shell 并关闭电脑助手；电脑助手只往最近一次选定的前台应用发输入。
- **profile 不是安全边界**：同一数据目录下的 Agent 共享 Cookie、下载目录和磁盘上的池；互不干扰靠各用各的 profile 名字，不靠“别人猜不到”。群晖容器是一个共享桌面 + 共享浏览器 Profile，只把 MCP Token 给信任的 Agent。
- **群晖边界**：只暴露 6083（Viewer）与 9235（MCP）；9223 不发布；不做公网端口映射/隧道；CA 私钥、TLS 私钥、`viewer-admin-token` 永不交给 Agent 或客户端；只把 `ca.crt` 装进客户端信任库；Viewer 密码只给可信管理员。
- **浏览器身份**：UA + UA-CH 元数据由真实运行时计算（UA 带 `BFace/<版本>` 自家产品 token，品牌只报 `Chromium`——这是实话，也避免 Google 登录按“自称 Chrome 官方版”拒绝），字段之间不会互相打架。残余差异：`window.chrome.loadTimes` / `.csi` 仍为空；读树时会往真实 DOM 写 `data-ai-id`（站点脚本看得见，是目前最响的痕迹）；canvas 记录与 `window.open` 垫片默认关闭，`__ai_browser__` 不再暴露给站点页面。

---

<a id="troubleshooting"></a>
## 故障排查

| 现象 | 原因 / 处理 |
|---|---|
| Agent 根本没有 `browse_*` 工具，只有通用电脑操作/截图工具 | MCP 没配到这个 Agent：回「接入你的 Agent」配 `mcpServers`、**新开会话**、检查 per-agent 工具开关和 `npx` 绝对路径 |
| `npx` 明明在终端能用，客户端里找不到 | GUI 启动的客户端 PATH 精简：把 `command` 写成 `which npx` 的绝对路径 |
| 端口 9223 被占用 | 旧实例还占着，或别的程序。退出旧实例，或换端口：`AI_BROWSER_PORT=9224 npm start`（所有客户端保持一致） |
| Electron 缺失 / 启动即退、没有输出 | 引擎没下载好：npx 再启动一次（配 `ELECTRON_MIRROR`）；源码查 `ls node_modules/electron/dist`；若是 `AI_BROWSER_SANDBOX=1` 打开的，去掉它 |
| 输入被接受但没反应 | 窗口被遮挡或目标页自报 hidden：把 BFace 窗口提到前面重试；回执 `input_blocked:true` 是如实失败而非 bug |
| 登录态老是丢 | 会话存在 `~/.ai-browser`。换过 `AI_BROWSER_USER_DATA` 就是另一份会话存储（“这台登着”不等于“那台登着”） |
| 窗口底部出现红条 | BFace 主进程异常（不是页面问题）：红条上有消息和日志路径，日志在 `~/.ai-browser/logs/error.jsonl`；`browse_errors` 可读 |
| 应用自己重启了 | 网络看门狗判定网络卡死（30s 一轮，连续 5 轮失败）后自动重启 Electron；调 `AI_BROWSER_WATCHDOG_URLS` 或 `AI_BROWSER_WATCHDOG=0` |
| 群晖：证书告警 / 401 / 403 / 容器反复重启 | 证书告警先装 `ca.crt`；401 是缺凭据或 Token 刚被轮换；403 `invalid_host` 检查 `AI_BROWSER_PUBLIC_HOST` 与端口；逐项看[手册第 10 节](https://github.com/Glittering/BFace/blob/main/docs/product/SYNOLOGY-SINGLE-INSTANCE-GUIDE.md) |

### 站点弹滑块验证 / “此浏览器可能不安全”

风控不检测“自动化”这个概念，它检测**同一个浏览器自己的字段互相打脸**。BFace 的身份由 `src/shared/browser_identity.cjs` 按真实运行时统一计算，UA、UA-CH 元数据、Accept-Language、导航请求的 `sec-ch-ua*` 头同源。别猜，直接问：

```bash
node bin/bface.cjs call ui.server_info
# → identity: {user_agent, chrome_version, platform, platform_version, brands[],
#              brands_mode, identity_override, navigation_hints_bridge,
#              override_applied_tabs[]}
```

Google 登录另有一条独立的坑：UA 曾写成纯 `Chrome/130` 并带上 `Google Chrome` 品牌，等于自称 Chrome 官方版，Google 会按 Chrome 浏览器层自证来验，Electron 壳给不出，于是登录页直接 `/v3/signin/rejected?rrk=46`。现在 UA 带自家 token（`BFace/<版本>`）、品牌只报 `Chromium`，同一台机器同一账号能正常走到密码步。`AI_BROWSER_BRANDS=chrome`、`AI_BROWSER_IDENTITY=0` 只用于复现对照，线上不要开。

### 屏幕上还是上一页的画面 / 地址栏闪回

- 画面旧：标签页合成表面只在被要求时重绘，窗口 `show` / `restore` / `focus` 会补一次 soft 重绘；`browse_repaint` / `ui.repaint` 可随时强制并返回 `repaint_count`。真的看到**这一页自己的旧像素**时才设 `AI_BROWSER_HOT_REPAINT=hard`（代价是闪一下）。
- 透明背景页面透出下面的标签页：每个标签页视图出生时就是不透明表面（`#FFFFFF`），不应再出现“点登录，背景是另一个网站”。
- 地址栏闪回上一页：加载中显示请求中的地址；`ui.list_tabs` 把它放在 `pending_url` 而不是 `url`，避免 Agent 以为已经到达。

### 元素明明在页面上，但树里没有

按顺序查，不要一上来就写站点专用脚本：

1. **读层缺口**：`node tools/coverage_probe.cjs https://the.site/` —— 树里缺可点元素就是浏览器侧该修的（低于 80% 会以非零退出，可进 CI）。
2. **动作层缺口**：节点在树里但 `ui.act` 失败或没反应 —— 读得到但够不着（iframe/OOPIF、canvas、未挂载输入）。
3. **时序**：2–3 秒后重读，或用 `wait_until`。
4. **只在悬停时出现**：`ui.peek { target, revertMs: 0 }` 悬停并保留展开，拿返回的 id 再 `click`。
5. **没有名字**：先点开它读弹出的面板；图标按钮本身没 `aria-label` 时命名不出来是正常边界。
6. 最后才在自己脚本里钉选择器——不要把某个站点的选择器当成“这个网站就是这样”。

### 操作一直不返回 / 超时

每条进页面的路径都有 deadline，主线程卡死的页面挂不住你的调用：`ui.get_tree` / `ui.get_focused` 5s 报超时；`ui.evaluate` 10s；`ui.act` 15s 返回 `success:false, timed_out:true`；`ui.capabilities` 约 15s；`ui.list_tabs` / `ui.network_list` 不过页面、立即返回。`ui.act` 的预算随工作量缩放（`type`/`setContent` 按字数 × 间隔，`drag` 按 `duration_ms + steps`，`press` 按 `repeat × interval_ms`，`clear` 20s），可用 `params.params.timeout_ms`（1s–300s）或 `AI_BROWSER_ACTION_TIMEOUT_MS` 覆盖。**超时可能已经半执行**，重试前先重读页面。

### 动作报成功但页面没变

- 裸 WS 调 `ui.act` 时逐动作参数嵌在 `params.params`（`{action:"type", target:"<id>", params:{text:"…"}}`）；扁平写法现在会明确报错。
- 真的没生效时，用 `browse_diff` 的 snapshot/diff 对来验证，别信一次 `success:true`。

---

<a id="limits"></a>
## 兼容性与已知边界

| 维度 | 支持情况 |
|---|---|
| Agent 客户端 | 任何 MCP stdio 客户端；也可用任意语言的裸 WebSocket |
| Node.js | ≥ 22.12.0 |
| 操作系统 | macOS（arm64 / x64）、Windows（x64）、Linux 均有运行路径。预编译安装包按平台与发布情况提供，以 [Releases](https://github.com/Glittering/BFace/releases) 实际附件为准；Windows 有真机安装/卸载与 e2e 测试路径；CI 在 Ubuntu runner 上通过 xvfb 运行单测（不覆盖 Windows 真机），因此 Windows 不会随每个版本自动复测 |
| 页面框架 | React / Vue / Angular / 原生 DOM——按 DOM 定位，不按框架分支 |
| 富文本编辑器 | 统一走受信输入，无逐框架特判 |
| 页面类型 | 静态与 SPA；动态更新可通过树、`dom_change` / `state_changed` 事件观察 |

**诚实边界（请先看这里）**

- 它**不是无头浏览器**：页面真的会渲染（这也是后台也能截图的原因），只是窗口可以不显示；“随时能看一眼”是保留的特性。
- **没有“交接工具”**：没有 `chat` / `ask_user` 工具，也没有“一次性会话”；需要人时 Agent 在自己的回复里说一句并停下等回话，窗口一直开着，人随时能抢鼠标——浏览器侧零改动。
- **一个共享浏览器，多个 Agent 只是客户端**：同一 userData / 端口只有一个浏览器实例，各自用标签组 / 具名 profile 隔离；不要为每个 Agent 另开浏览器。MCP 不提供关闭浏览器的工具，整机停浏览器是人类的显式操作 `bface stop`。
- **首次启动要准备约 110MB Electron 引擎**；canvas 捕获默认关闭；`data-ai-id` 读树时会写进真实 DOM、`window.chrome.loadTimes/csi` 为空（已知身份差异）。
- 预编译安装包按平台与发布情况提供；macOS 是 ad-hoc 签名、未公证，首次打开按 [macOS 首次打开说明](https://github.com/Glittering/BFace/blob/main/docs/MACOS-FIRST-LAUNCH.md) 放行。

---

<a id="docs"></a>
## 文档与支持

| 文档 | 内容 |
|---|---|
| [docs/README.md](https://github.com/Glittering/BFace/blob/main/docs/README.md) | 全部文档索引（唯一入口） |
| [docs/STATUS.md](https://github.com/Glittering/BFace/blob/main/docs/STATUS.md) | 当前版本、验证基线与已知限制 |
| [docs/SPEC.md](https://github.com/Glittering/BFace/blob/main/docs/SPEC.md) | 技术规格（含完整环境变量表） |
| [docs/AGENT-REFERENCE.md](https://github.com/Glittering/BFace/blob/main/docs/AGENT-REFERENCE.md) | Agent 深入参考：回执契约、`effect_state`、`browse_diff`、`browse_capabilities`、Canvas、读取边界 |
| [docs/DEVELOPMENT.md](https://github.com/Glittering/BFace/blob/main/docs/DEVELOPMENT.md) | 开发手册与测试命令（统一门禁 `npm run verify`） |
| [docs/product/SYNOLOGY-SINGLE-INSTANCE-GUIDE.md](https://github.com/Glittering/BFace/blob/main/docs/product/SYNOLOGY-SINGLE-INSTANCE-GUIDE.md) | 群晖单机 Docker 部署、凭据、备份与排障 |
| [docs/MACOS-FIRST-LAUNCH.md](https://github.com/Glittering/BFace/blob/main/docs/MACOS-FIRST-LAUNCH.md) | macOS 首次打开（Gatekeeper 放行） |
| [docs/release-notes/README.md](https://github.com/Glittering/BFace/blob/main/docs/release-notes/README.md) | 各版本发布说明 |
| [examples/](https://github.com/Glittering/BFace/tree/main/examples) | 可运行示例（MCP 配置、裸 WS、人工接管等） |
| [llms-install.md](https://github.com/Glittering/BFace/blob/main/llms-install.md) | 给自动安装类 Agent 的最短安装指南 |

最想要的输入不是 star，是**日志**：跑不通时别急着关掉，把 `browse_errors` 的输出或复现步骤贴到 [GitHub Discussions](https://github.com/Glittering/BFace/discussions) 或提 Issue，那是让这个项目变好的地方。

仓库：https://github.com/Glittering/BFace · MIT
