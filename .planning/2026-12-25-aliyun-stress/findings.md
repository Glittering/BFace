# 发现（持续更新）

## 2026-12-25 初始现场

- 用户 BFace：pid 18005，9223，`~/.ai-browser`；当前只有 6 个 tab（aliyun 首页 + chinabett
  `~private-1` 组 4 页 + github 登录页），无 16GB 的 token plan tab（该 tab 时过境迁已不在现场）。
- 新代码在 HEAD `4954cac`（未安装到 `/Applications/BFace.app`；旧 app 仍在跑）。
- 公共分区 `~/.ai-browser/Partitions/ai-browser` 含未过期 `platform.qianwenai.com`、`www.qianwen.com`、
  `bailian.console.aliyun.com`、`home.console.aliyun.com`、`ecs.console.aliyun.com` 等 cookie；
  当年 token plan tab 属于 `group=human`（公共分区）。
- 具名 profile `aliyun-tx8` → `persist:ai-browser@p-f9a578689eb1dde7`，153MB，含未过期
  `.aliyun.com`/`ecs.console.aliyun.com` 等 cookie；可用于校验另一独立登录 jar。
- 克隆源不能直接跑 `scripts/profile_clone.cjs`（它在 SingletonLock 存在时拒绝，这是对的）。
  仅复制非再生状态；cookie DB 用 sqlite `.backup` 做一致性快照。

## 2026-12-25 00:47–00:54 隔离实例与登录态

- 克隆到 `/tmp/bface-aliyun-stress.O1neow/userdata`（7 个 cookie DB、1818 行，源只读）；
  新源码实例 main **75803**、WS **9371**、inspector **9372**；用户 BFace **18005**/9223 全程存活。
- public 分区处于登录态：token-plan（tab2）和开发者平台首页（tab3）可直接打开；
  `aliyun-tx8` 的 cookie 已过期，新开页都跳到 `account.aliyun.com/login/login.htm`，因此
  该私有分区不能作为已登录压测来源。
- 用户旧版当时只有 6 个 tab；曾导致 16GB 的 token-plan 不在当前 tab 列表里。

## 2026-12-25 00:54–00:57 真实多页面压测：页面自身 DOM 泄漏 + DNS 黑洞

- 本次真实页在 00:50 是 9 tabs / 4.1GB；到 00:54 涨到 9 tabs / 5.7GB、12 tabs / 7.3GB。
  `app.getAppMetrics()`：tab2 was 388MB→971MB、tab3 387MB→927MB（同时段 token-plan 和平台首页）。
- 页面内证据：token-plan 的 `<head>` 中 `<script async crossorigin="anonymous" src="https://aplus.qianwenai.com/eg.js">`
  持续增加：00:56:25 DOM 6645（script 5723）→ 5s 后 7330（6408）→ 10s 后 8412（7490）；
  00:56:47 已有 10028 个 script，其中 9997 个 src 指向 aplus 的 `eg.js`。仅有这几个 script 增加，
  span/div/td 等页面本体元素数量完全不变。token-plan 重载后（00:55:22）DOM 曾降回约 5.7k，
  到 00:56:53 又到 12.5k；未重载的 tab3 DOM 到 69.9k。JS heap 只有 90–140MB，工作集却 ~0.9GB，
  是失败 script 标签和其加载状态的原生内存，不是 BFace 自身 JS 容器。
- 失败原因已从系统层验证：`dscacheutil` / `dig @192.168.0.35 aplus.qianwenai.com` 返回 **0.0.0.0**；
  `scutil --dns` 首选 nameserver 是 192.168.0.35。公网 DNS（223.5.5.5 / 202.99.160.68）返回真实
  Alibaba IP；`curl --resolve aplus.qianwenai.com:443:<public IP> .../eg.js` 两个 IP 都 **HTTP 200**。
  所以是本地路由/DNS 拦截把 aplus 域名黑洞成 0.0.0.0，页面 SDK 因此无限追加失败 script。
  BFace 未拦截该域名（Chromium 报 `net::ERR_CONNECTION_REFUSED` 来自系统 DNS 后的连接拒绝）。
- BFace 应用层在压测中保持有界：`_records=1000`、`_networkRequestMap=6~8`、`_snapshots=0`、
  `canvasMonitor.tabs=0`；关闭登录失败 tab8/9、关闭两个 token-plan 副本 tab15/16 后，
  所有 per-tab map、`_records` 残留检查均 `leaks:[]`。
- 音频：基线 active tab2 时唯一 unmuted=2，其他（包括 human tab1）都 muted；验证脚本 PASS。
  `isCurrentlyAudible()` 会因有效音频源为 muted 仍返回 true，不能作为输出静音判据。
- 压力测试脚本在 00:54:41 启动；首轮 `MAX_TEST_WS_MB=7200` guard 在 7.3GB 时跳过了剩余 3 个
  aliyun 页（slb/cms/billing），这并不是页面加载失败，而是本机可用内存被压测/用户 BFace 挤占时的保护。

## 2026-12-25 01:04 复查找到的问题：`network_configure(enabled:false)` 未关闭 CDP 域

- `src/main/pm_network_query.js` 的 `networkConfigure` 只 `configure(tabId,{enabled:false})`
  清 BFace 的 `_records`，没有调用 `Network.disable`。`src/main/page_manager.js` 的
  `_onNetworkCdpMessage` 也没有看 `cfg.enabled`，迟到的 CDP 事件会继续落账/广播。
  因此应用层账本看似有界，但 Chromium 的 Network domain 和资源状态一直存在；用户关闭
  捕获后并没有释放其拥有的内存。
- `_retireCdpEntry` 在 `disposing` 或 `_disposeDeadEntry` 路径上不会处理已注册的
  Network domain；旧 requestId map 只在正常 `clear` 路径删。页面/窗口销毁与 disable 在途
  会产生悬挂的异步等待。已按生命周期重构为“enable/disable 单飞 + 失败保留域并退避重试 +
  tab 销毁释放等待方 + 迟到事件门控”。
- 修改文件：`src/main/page_manager.js`、`src/main/pm_network_query.js`、
  `src/main/ws_server.js`、`tests/test_page_manager.js`、`tests/test_pm_network_query_module.js`。
  新测试覆盖真实 `Network.disable`、迟到事件、enable/disable 竞态、多次失败重试、退避中
  重新启用撤销关闭、tab 销毁不悬挂。
- 验证：`npx vitest run tests/test_pm_network_query_module.js` 6 passed；PM-NET 13 passed；
  `npx vitest run --exclude tests/test_system_shell.js --reporter=dot` 162 files / 2773 tests 全过；
  真实 Electron `e2e/network_ws.cjs` 44 passed / 0 failed。`tests/test_system_shell.js` 的
  S-5/S-6/S-7 失败在未改文件的沙箱/进程环境中复现，非本次回归。

## 2026-12-25 01:20–01:24 修复版（565c7bc）真实站点复测

- 重新以同一临时 userData 启动隔离实例 main **88880**（WS 9371、inspector 9372），用户 BFace
  **18005**（9223）保持不动；串行执行 `probe_pages.cjs → aliyun_stress.cjs → phase2_cascade.cjs`。
- **`aliyun_stress.cjs`：13/13 PASS，exit 0。** 初始 5139MB；打开 OSS/RDS/VPC/RAM 四个控制台并
  重载 token-plan 4 次、开 token 副本、持续 soak，峰值 `7840MB`（`dup-soak-1`，11+1 tabs），
  结束 7448MB、main 410MB、GPU 143MB、Network Service 387MB、最大单 renderer 998MB；
  11 个压力 tab 的 CDP Network 每 tab 独立轮换，token-plan 代次 104，其余 1–9；
  网络列表 `records=1000`、丢弃 123,348 条旧记录、`body_bytes=4,261,344`（预算 32MB）；
  全期无 tab crash，`_snapshots=0`、`_requestMap=10`、`canvasTabs=0`，muted 列表始终只有 active 2。
- **页面自身内存源仍在：** 结束时 token-plan 页 39,759 个 `aplus.qianwenai.com` script、DOM
  40,712 节点，JS heap 仅 135.4MB；同页最大 renderer 998MB。平台首页 3535 个 aplus script。
  本地 DNS 把 `aplus.qianwenai.com` 黑洞成 0.0.0.0 后，页面的 `eg.js` 重试风暴继续增长；
  这是网页自身的 DOM/原生内存，不是 BFace 的 capture ledger。BFace 不应按域名对页面做特例。
- **`phase2_cascade.cjs`：31/31 PASS，exit 0。** 关闭前四个 tab 后总内存 7424→5318MB；依次打开并
  关闭函数计算(tab14)、SLB(15)、云监控(16)、费用与成本(18)，每页 `ready=complete` 且
  关闭后 per-tab 状态零残留。释放初始公共页后并发打开两个 token-plan 副本(19、20)，
  soak 期间 active 始终为 2、非 active 全部 muted；两个副本关闭后同样无残留。
- **真实 WS 上验证新修复：** `ui.network_configure({tab:2,enabled:false})` 返回
  `effective:'disabled'`；inspector 显示该 tab 的 domains 只剩 `["Page"]`、`network=null`；
  等待 2.5s（页面仍在发 aplus 请求）`ui.network_list` 仍为 0 条、`_records` 未回填。
  `enabled:true` 后 domains 恢复 `["Page","Network"]`，`network` 有新请求、
  `ui.network_list` 返回 2 条。该实测证明关闭路径不只是清 BFace 账本。
- **清理回落：** 关闭所有压力 tab 后总 working set **7424 → 1165MB**，只剩空白 tab 1；
  `_cdpTabs=1`、`_networkRequestMap=0`、`_networkMonitor._records=0`、`_captureEpochs` 为空、
  关闭 tab（2,3,...）的 `leaks=[]`；用户 BFace 18005 存活，9223 仍监听。测试实例 88880 已终止。
- 首轮 phase2 仅因验证脚本把保留的空白 tab 1 的 `cdpTabs=1/fetchers=1` 误判成泄漏而 exit 1；
  修正断言为“被关闭 tab 零残留、保留 tab 的 entry 数与 tab 数一致”后重跑 31/31 PASS。
  产品行为未因该断言改动。
