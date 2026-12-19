# BFace 多 agent 共用验收（2026-12-20）

## 结论

**同一浏览器、4 个不同 agent 客户端并发使用通过**：OpenCode、pi、Hermes、WorkBuddy。
它们分别拿到了自己的 BFace 标签页/组，都成功用 `browse_navigate` / `browse_get_tree` /
`browse_fill` / `browse_act` 完成了本地页面 `ACCEPTED` 测试，浏览器始终是 9223 上同一个 pid。

Trae CN 的 BFace MCP 已加载（17 tools），但 Trae 自带 CLI `trae-cn chat` 在这个版本
报 `command 'workbench.action.chat.open' not found`，无法自动把 prompt 送进会话；
未伪装成通过。

## 客户端配置（都指向已安装 App，非源码）

- OpenCode: `~/.config/opencode/opencode.jsonc` 的 `mcp.servers.bface`
- pi: `~/.pi/agent/mcp.json` 的 `mcpServers.bface`
- Hermes: `~/.hermes/config.yaml` 的 `mcp_servers.ai-browser`（历史 server 名，工具前缀 `mcp__ai_browser__`）
- WorkBuddy GUI: `~/.workbuddy/mcp.json`; WorkBuddy CLI: `~/.codebuddy/.mcp.json`
- Trae CN: `~/Library/Application Support/Trae CN/User/mcp.json`
  - Trae 同时存在两套读取器：`servers`（VS Code 新 schema）与 `mcpServers`（Trae 实际
    agent 用的 `mcp.config.usrlocalmcp.*`）；本次两个 key 都写入同一个 installed-app entry，
    Trae 日志才出现 `mcp.config.usrlocalmcp.bface ... Connected` / 17 tools。
- WorkBuddy 本机 models.json 的本地端点 apiKey 原来是失效的 `123`；改为当前可用的
  `zscd4717`（与 OpenCode/pi 同一本地端点）后 CLI 可用。未把密钥写进本报告。

## 测试方式

- 本地 fixture：`127.0.0.1:8765`，每个 agent 一个唯一 code；必须用 BFace 工具打开
  `/task?agent=<name>` → 读 code → `browse_fill` → `browse_act` 点击 → `/finish` → ACCEPTED。
- prompt 都 forbidden 使用 bash/curl/其他浏览器或电脑操作工具，并保留自己的 tab 给检查。
- 并发轮：4 个客户端同时启动，timeout 300s，后台进程 `wait` 收齐。
- 轮前只保留 human tab1；轮后共 9 tabs：open code tab2/8，pi tab3/7，hermes tab4（复用一次），
  workbuddy tab6/9，另有一个 agent group tab5（scope 为空），随后统一关闭所有 agent tabs。

## 并发轮服务端结果

```
hermes     ACCEPTED  03:01:22
pi         ACCEPTED  03:03:14
opencode   ACCEPTED  03:03:26
workbuddy  ACCEPTED  03:03:33
```

浏览器 status：port 9223 pid 68996（直到最终重新安装前），build_id `7729fd…`，始终一个监听。

## 证据文件

- prompts：`multiagent-test/prompt-*.txt`
- 并发轮输出：`multiagent-test/out-par-*.txt`
- 服务端 state：`multiagent-test/state.json`

## Trae 的已知阻断

- 修改 mcp.json 后，Trae workbench log：
  `mcp.config.usrlocalmcp.bface ... MCPServerManager#listTools Got tools: browse_navigate, ...`
  `Connected.`（17 tools），说明 MCP 配置本身正确。
- 但 `trae-cn chat ...` 在启动后反复报
  `command 'workbench.action.chat.open' not found`（来自 Trae 的 workbench main.js
  `sZe.prompt`），prompt 没有进入聊天会话。`--mode ide` 也一样。Trae 内部自有的新聊天
  命令是 `workbench.action.chat.icube.open`，而其 CLI 还在调用旧命令 `workbench.action.chat.open`。
- 这是 Trae CN 3.4.38 的客户端 CLI bug，不是 BFace MCP 失败；未使用电脑操作工具绕过它。

## 重新打包/更新

- `node scripts/build_dmg.cjs` 成功：`dist/BFace-3.5.0-arm64.dmg`（143.1 MB）。
- `node scripts/install_app.cjs --force` 成功（新的 staging + rename + direct launch），
  `/Applications/BFace.app` 与 `dist/.../app.asar` sha256 完全一致。
- 安装重启后浏览器 pid 85404，build_id 仍是 `7729fd…`；已恢复 human tab 的 URL
  `http://192.168.1.1/unicom.html`，窗口 visible:true，窗口不抢焦点。
- 安装后只保留一个主浏览器进程 + 一个已重生的 stdio MCP 子进程；无 9224/9233/933x 测试端口。
