# AI Browser 产品决策记录

## D-001 — 现有 AI Browser 是产品本体

- 状态：ACCEPTED
- 决策：Docker 运行现有 Electron AI Browser，不开发另一套 Headless 浏览器或远程浏览器内核。

## D-002 — 原生桌面模式保持不变

- 状态：ACCEPTED
- 决策：Docker 所需远程显示组件只在容器部署中启用；不得改变 macOS / Windows / Linux 原生桌面的启动和使用方式。

## D-003 — Docker 初始版单容器基线

- 状态：SUPERSEDED_FOR_MULTI_AGENT_WORKERS
- 原始决策：一个 Docker 容器运行一个 Electron Runtime 和一个真实浏览器桌面。
- 更新：该决策保留为单 Worker 的最小部署基线，不再限制一台 Docker Engine 只能运行一个 Worker。当前扩展模型由 D-016 定义。

## D-004 — 远程访问完整桌面

- 状态：ACCEPTED
- 决策：Web 端看到真实 Electron 窗口，包括标签栏、工具栏、网页、弹窗和组 UI；键鼠输入作用于同一个桌面。
- 传输：KasmVNC 1.5.2 内置 X Server + Web Viewer，配合 Openbox。

## D-005 — 每个 Worker 一个 Viewer 端口与 Docker bridge

- 状态：ACCEPTED
- 决策：KasmVNC 在每个容器内监听 0.0.0.0:6080；每个 Worker 使用不同宿主机端口映射到该端口。使用 Docker bridge，不使用 host networking。
- 用户访问：`https://<NAS-IP>:<WORKER-VIEWER-PORT>`。证书 SAN 由 `AI_BROWSER_PUBLIC_HOST` 生成。
- 内部 AI Browser JSON-RPC WebSocket 保持 `127.0.0.1:9223`，不向 LAN 发布；VNC 不单独对外发布。

## D-006 — Viewer HTTPS 与每 Worker 独立认证

- 状态：UPDATED
- 原始决策：仅用于可信家庭 LAN/VPN 的私有 CA 信任模式。
- 更新：每个 Worker 使用独立持久 Root CA、HTTPS Viewer Basic Auth 凭据和 MCP Bearer Token。认证与传输加密不能替代网络边界；当前服务仍应限制在可信 LAN/VPN，除非另行配置安全的公网入口。

## D-007 — 现有标签组与无痕机制原样复用

- 状态：ACCEPTED
- 决策：不重做单个 Worker 内的 Agent 组、人类组、无痕组、Session/partition 和页面目标路由。不同 Agent 的 Worker 则由容器和数据卷提供更高层隔离。

## D-008 — 每个 Worker 使用一个持久化 Docker Volume

- 状态：ACCEPTED
- 决策：`AI_BROWSER_USER_DATA`、下载目录、TLS CA、Viewer 凭据和 MCP Token 放在各 Worker 自己的 `/data` 持久化卷。Compose project/Worker ID 自动隔离卷命名。容器重建/升级不应清空登录态与下载内容；删除卷才会永久删除这些数据。

## D-009 — 原始阶段不新增远程 MCP

- 状态：SUPERSEDED
- 原始决策：现有 MCP 和本地 Agent 通路不变，不新增远程 MCP。
- 更新：本地 stdio MCP 保持默认和兼容；Docker Worker 由 D-017 增加独立的 HTTPS Streamable HTTP 入口。

## D-010 — 旧版复杂远程架构方案撤销

- 状态：SUPERSEDED_BY_D-016_TO_D-018
- 原始决策：此前复杂 Control Plane、Supervisor、多租户和远程文件 API 提案不属于初始 Docker 范围。
- 更新：当前只采纳每 Agent 一个独立 Worker 容器与薄生命周期命令；不采纳 Control Plane、Scheduler、Worker Pool 或每 Agent 独立 Docker Engine。

## D-011 — 工程实施测试先行

- 状态：ACCEPTED
- 决策：Docker 文件、启动脚本和配置先建立自动化契约测试；实际 Docker build/run 与远程交互必须在真实 Docker 环境验收。不能把静态测试通过报告成容器运行通过。

## D-012 — 只修部署必要体验，不扩张远程桌面范围

- 状态：ACCEPTED
- 决策：不新增管理后台、文件传输、游戏、Canvas、Agent 管理平台或自研媒体链路。独立 Worker 通过命令行脚本管理即可。

## D-013 — 容器只使用一个 init 进程

- 状态：ACCEPTED
- 决策：镜像入口由 Tini 作为 PID 1 并负责信号/子进程转发；Compose 不设置 `init: true`，避免双 init 和非 PID 1 告警。

## D-014 — Docker 模式固定软件渲染

- 状态：ACCEPTED
- 决策：`AI_BROWSER_GPU=off` 固定，不假定宿主机存在 `/dev/dri`；KasmVNC DRI3 同样关闭。原生桌面 GPU 设置不变。

## D-015 — 远程输入必须运行在安全上下文

- 状态：ACCEPTED
- 决策：KasmVNC Viewer URL 默认启用 IME。剪贴板 API 和 Keyboard Lock 依赖安全上下文；因此使用 HTTPS/WSS 和可信证书，不将普通 HTTP LAN 页面视为完整输入体验。
- 操作约束：用户进入 Viewer 全屏后，KasmVNC 使用 Chromium Keyboard Lock 捕获常见系统/浏览器快捷键。Chrome/Edge 桌面是首要目标，仍需实机验证 OS 保留键。

## D-016 — 一台 Docker Engine，每个 Agent 一个独立 Worker 容器

- 状态：SUPERSEDED_BY_D-022（历史可选能力，不是默认拓扑）
- 决策：一台 NAS/Linux 主机运行一套 Docker Engine；每个 Agent 对应一个独立 AI Browser Worker 容器。每个 Worker 包含自己的 Electron 进程、浏览器 Profile/Cookie、Viewer、TLS/凭据和持久化数据卷。
- 扩容方式：需要 N 个 Agent 就运行 N 个 Worker；每个 Worker 使用独立 Compose project/Worker ID、唯一宿主机 Viewer/MCP 端口和独立命名卷。
- 边界：容器仍共享宿主 Linux kernel。此设计提供容器与文件系统/进程隔离，不等同于 VM 或面对互不信任主体的强租户安全边界。

## D-017 — Worker 远程 MCP 使用独立 HTTPS Streamable HTTP + Bearer Token

- 状态：ACCEPTED
- 决策：每个 Worker 在容器内监听 MCP HTTPS Streamable HTTP，使用该 Worker 自己的持久 TLS 证书和 256-bit Bearer Token。每个 MCP 客户端会话使用独立的 stateful transport/server session。
- 安全边界：Viewer Basic Auth 与 MCP Bearer Token 分离；未认证/错误 Token 请求必须拒绝。内部 AI Browser WebSocket 9223 没有认证，永远只绑定容器 loopback，不发布到宿主机。
- 兼容性：原生 stdio MCP 默认路径保持不变；Docker 环境显式选择 HTTP 传输。

## D-018 — 生命周期管理只提供薄 CLI，不建设控制面

- 状态：ACCEPTED
- 决策：使用 `scripts/worker.sh` 管理 Worker 的 up/stop/status/credentials/rotate-token。stop 保留数据卷；Token 轮换不删除 Profile、Viewer 密码或 CA。
- 明确不做：中央调度服务、Supervisor、Worker 池、数据库、多租户账户、每 Agent 一个 Docker Engine。

## D-019 — Hosted MCP 网络可达性不由 Worker 自动解决

- 状态：ACCEPTED
- 决策：当前每 Worker HTTPS MCP 入口适用于可访问 NAS 并信任该 Worker CA 的 LAN/VPN 客户端。ChatGPT Hosted/云端 Agent 另外需要公网可达的 DNS、受信任 TLS 证书和明确配置的安全入口（例如 HTTPS reverse proxy 或受支持的 private-network connector）。
- 约束：不自动创建公网 Tunnel，不自动开放路由器端口，不暴露无认证内部 WebSocket。


## D-020 — 当前运营范围冻结为一个群晖 Docker 实例

- 状态：ACTIVE_OPERATIONAL_SCOPE
- 日期：2026-12-13
- 决策：当前只维护已经部署的 `ai-browser-nas-test` 项目和 `ai-browser-synology-test` 容器；一个 NAS、一个 Compose 项目、一个容器、一个持久化数据卷。
- 暂停：不新增 Worker，不推动 per-Agent 容器扩容，不建设集群、Scheduler、Supervisor、Control Plane、Worker Pool 或管理后台；不配置公网 Tunnel、路由器端口映射或 Hosted MCP 接入。
- 当前优先事项：把单机部署、使用、Viewer/MCP 凭据、CA 证书、配置文件、升级、备份和恢复文档写清楚；只处理现有实例的真实可靠性和安全问题。
- 说明：D-016 至 D-019 记录的多 Worker / 远程 MCP 能力与测试保留为历史工程能力，不代表当前继续扩容的授权。


## D-021 — 单机 Viewer 凭据和 MCP Token 必须对使用者友好

- 状态：ACCEPTED
- 日期：2026-12-13
- Viewer 密码支持通过只读文件或 Docker 环境变量预先配置；文件优先。没有配置时仅首次随机生成并持久化，不得每次重启重新生成。
- 环境变量可通过 Docker inspect / DSM 项目配置查看，推荐只读文件。自动生成的初始密码只在首次初始化日志中显示一次；显式配置的密码不得写入日志。
- 通过 Viewer Basic Auth 登录后，管理首页直接提供当前 MCP Token 的显示/复制、完整 MCP JSON 复制和手动重新生成。
- Token 只在管理员明确点击并确认后轮换。轮换同时持久化 Token、同步更新 Viewer 运行时首页、关闭旧 MCP sessions，并立即拒绝旧 Token；重启/重建/升级不自动轮换。
- 不增加额外容器或管理服务。管理 API 复用现有 MCP HTTPS listener，但管理权限与 Agent MCP Bearer Token 分开：Viewer Basic Auth 登录页持有独立的 `/data/auth/viewer-admin-token` 内部密钥，API 要求精确 Viewer Origin + 该管理密钥。MCP Bearer Token 单独不能轮换自身；内部管理密钥不显示、不复制、不交给 Agent。
- 交互原则：使用者不应为了日常登录和 Agent 接入而进入容器查找文件；界面提供清晰状态、可复制配置和必要的操作确认。

## D-022 — 默认一个共享浏览器；agent 是客户端，不是浏览器所有者

- 状态：ACCEPTED
- 日期：2026-12-20
- 决策：同一 userData / 端口的 BFace 是**一个长期存在的共享浏览器**。多个 agent、多个 MCP 进程、多次会话都接它；各自用标签组和具名 profile 隔离，不默认各开一个浏览器/容器。
- 客户端没有生命周期所有权：MCP 不暴露 quit；agent 用完只关自己的标签页。整机停止是人类的显式操作 `bface stop`（CLI operator hello）；裸 WS 调试入口保持原兼容。
- 共享的兼容判据是 wire protocol + user-data 身份，不是整棵源码/build 内容哈希。安装的 App、npm 包、源码 checkout 只要协议兼容就可以接同一个浏览器。仅协议不兼容或 user-data 不同才拒绝。
- 每个 Agent 独立容器 / 独立 Electron（D-016–D-019、`scripts/worker.sh`）保留为显式的、可选的隔离部署；不得把它当作默认行为或普通本机多 agent 的前置条件。
- 使用入口必须来自安装物：MCP 用已安装 App/npm 包的正式 server，skill 装到客户端实际扫描的目录（含 DSH 的 `~/.agents/skills`）；临时读源码/内部布局的桥接器不是产品接口。

## D-023 — 本地 WS 控制面只绑 loopback + 拒绝带 Origin 握手，不设 token

- 状态：ACCEPTED
- 日期：2026-12-30
- 决策：本机控制 WebSocket（默认 `127.0.0.1:9223`）只绑定 loopback；任何携带 `Origin` 请求头的握手一律拒绝（关闭码 1008），因为浏览器页面必定发送 `Origin`，所以网页无法驱动控制面；不引入 token / 口令。`AI_BROWSER_WS_ALLOW_ORIGIN=1` 仅作为调试开关放开 Origin 检查，不属于默认或生产配置。
- 适用边界与风险：**本机同用户权限的任意进程**（Node / CLI / MCP / 脚本）无需凭据即可连接，这是有意选择的本地信任模型。禁止将端口转发、反向代理或暴露到局域网 / 公网 / 不可信网络；Docker / 远程 MCP 等跨边界场景继续使用各自独立的鉴权机制（见 D-016、D-019、D-021），而不是裸 WS。
- 既有证据：`tests/test_ws_auth.js`（带 Origin 握手被拒的单测）；`e2e/security_ws.cjs`（S-1..S-7：页面无法连接控制面/拿不到 RPC 回执/只能访问页面世界，以及 `AI_BROWSER_WS_ALLOW_ORIGIN=1` 阳性对照）；`security` 已包含在 `npm run verify`、`npm run e2e:core`、CI e2e-core job 与 `scripts/release.cjs` 发版闸门中（2026-12-30 S6/S8 多次真实通过）。
- 未来触发强制 token 的条件（满足任一即另立子计划，不在本次范围）：控制端口需要跨主机 / 容器 / 局域网访问；需要多用户隔离或暴露到不可信网络；威胁模型出现同用户下不可信进程接入；或产品形态要求把浏览器控制面作为公共 API。届时实现自动 token 生成、CLI/MCP 自动读取、兼容开关、e2e 与文档同步。
- 本次不变更：连接协议、`ui.*` 方法、默认端口与绑定地址、CLI/MCP 连接方式、默认行为。
