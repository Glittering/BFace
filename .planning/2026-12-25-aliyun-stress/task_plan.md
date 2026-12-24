# 2026-12-25 阿里云真实多页面压力测试

## 目标

用包含内存/静音修复的新版 BFace（workspace 当前 HEAD）运行阿里云多个真实页面，
包括此前造成 16GB renderer 的 `platform.qianwenai.com/home/analytics/token-plan/individual`，
做多页面、重复加载/关闭、持续抓包的压力验证；用进程 footprint、响应性、网络记录和
音频 muted 状态给出证据。

## 硬约束

- **不得关闭、重启或接管现有 BFace（pid 18005 / 9223 / ~/.ai-browser）**；用户正在用。
- 测试实例必须使用独立端口、临时 userData（从现有 profile 克隆登录态，绝不写回）。
- 不打印 cookie/token/个人页面内容；只记录 URL、标题、状态、容量指标。
- 结论落盘到本目录；所有代码/文档改动 git 提交。

## 阶段

- [x] 阶段 0：确认用户 BFace 仍有 pid 18005 / 9223；确认新代码位于 4954cac；确认克隆来源
  的登录态（公共 `ai-browser` 分区含 qianwenai；`aliyun-tx8` 具名 profile 含 aliyun 域 cookie）。
- [x] 阶段 1：克隆登录态到临时目录，启动隔离新版（端口 9371，独立 userData）。
- [x] 阶段 2：登录态/页面可访问性探测，列出本次阿里云页面矩阵和基线内存。
- [x] 阶段 3：多页面并发与重复加载/切换，记录每个 renderer footprint、页面响应性、
  网络记录、muted 状态与轮换证据。
- [x] 阶段 4：token plan 持续重负载（真实重试请求）观察，确认 renderer 内存有界。
- [x] 阶段 5：关闭压力 tab 后回落、旧 BFace 存活校验、整理证据、提交。

## 最终结果（2026-12-25 01:24，隔离实例 88880，源码 HEAD 565c7bc）

- 阿里云真实页面覆盖 14 个（token-plan、开发者工作台首页、aliyun.com、控制台首页、ECS、
  百炼、OSS、RDS、VPC、RAM、函数计算、SLB、云监控、费用与成本），均打开并完成加载；
  public 分区登录态有效，aliyun-tx8 的副本 cookie 过期，两页如实跳到登录页并关闭。
- 并发/重复加载阶段 `aliyun_stress.cjs` 13/13 检查通过；`phase2_cascade.cjs` 31/31 检查通过。
- 压力测试后关闭全部压力 tab：总 working set 7424 → 1165MB；仅剩空白起始 tab；
  `_cdpTabs` 1、`_networkRequestMap` 0、`_networkMonitor._records` 0、`_captureEpochs` 0，
  关闭的 tab 无任何 per-tab 残留。隔离实例 88880 已终止；用户 BFace 18005 与 9223 全程存活。
- token-plan / 开发者工作台首页仍在响应式追加 `aplus.qianwenai.com/eg.js` 失败 script
  （token 页 39,759 个 aplus script / 40,712 DOM 节点，JS heap 135MB，renderer 约 1GB）；
  这是本地 DNS 把 aplus 解析为 0.0.0.0 导致的页面自身重试放大，不是 BFace 账本泄漏。
  BFace 自己的 main/gpu/network/每 tab 状态在轮换 104 次后保持有界；要让 token 页不再无限
  增长需修本机 DNS/过滤（当前首选 192.168.0.35，返回 0.0.0.0）。

## 2026-12-25 01:05 补丁：关闭网络捕获必须真正关闭 CDP 域

首轮真实站点压测发现应用层其他模块有界，但对禁用网络捕获的复查找到一处根本缺陷：
`network_configure(enabled:false)` 只停 BFace 的记账，不 `Network.disable`；已经打开的
CDP Network 域仍在 renderer/network-service 中保留记录。这使“关闭抓包”实际只停了一半，
且页面重载/关闭时的旧 entry 复用会错过一次性清理。修复按网络域生命周期处理：禁用必须
等待 `Network.disable` 落地（或明确返回 pending 并按退避重试）；enable 与 disable 的竞态
用单飞状态机串行化；失败时保留域以便重试；tab 销毁要释放等待方。后用真正 Electron e2e
与重启的隔离实例验证。

## 验收标准

1. 新实例 `ui.server_info.pid` 与启动的子进程一致，端口不是 9223。
2. 真实页面打开并完成加载（登录重定向如实记录）；token plan 页在登录态下可响应。
3. token plan 持续负载下 CDP 捕获发生轮换（或真实请求不足时用受控压力补足并说明），
   renderer footprint 不随请求数线性增长；结束后无 tab 残留、无崩溃。
4. 任意时刻非 active 的 tab 全部 muted，active 才可能出声；关闭压测 tab 后恢复正常。
5. 现有 BFace pid 18005 在整个测试期间存活，9223 未被测试实例占用。

## 风险/边界

- 克隆运行中的 userData 需避开 cache 目录与 Chromium singleton；cookie 用 sqlite 一致性拷贝。
- token plan 的 aplus 重试风暴受账户/环境/时间影响，可能不复现；若真实页面不再产生
  足够请求，记录真实请求数并以隔离的受控同源压力补齐抓包生命周期验证，不能把两者混为一谈。
