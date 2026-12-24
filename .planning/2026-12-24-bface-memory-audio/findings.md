# BFace 16GB + 后台标签出声（2026-12-24）

用户要求：不关闭正在运行的 BFace（pid 18005，v3.5.3，WS 9223）；查清 16GB 的底层原因并用第一性原理修；
只有前台的标签能出声，其它标签默认静音。结论要有证据、有实验，改动要提交。

## 1. 16GB 的归属：tab 5 → renderer pid 27810

- `footprint -p 27810`：BFace Helper (Renderer)，Footprint 16 GB (peak 16.3GB)，App-Specific Tag 16
  15GB/12.4 万个 region，Tag 14 639MB。其它 renderer 14–247MB，主进程 249MB。
- 现场 15:36 的 `ui.list_tabs`：tab 5 = `platform.qianwenai.com/home/analytics/token-plan/individual`（human），
  当时是 active。`ui.network_list(tab=5)` 的 network_id 形如 `5:27810.4314439:0`：前缀 tabId、CDP requestId 含
  renderer pid **27810** → 16GB 进程就是 tab 5。`ui.evaluate` 在该 tab 上 5s 超时（主线程被拖死），与 16GB 吻合。
- 该 tab 的网络日志里几乎全是 `aplus.qianwenai.com/eg.js`（Script，failed）和
  `aplus.qianwenai.com/aes.1.1`（Ping，pending）的**重复注入**；`ui.network_list` 的全局 retention
  `dropped_records=4379922`（>438 万条），`records=1000`。不是用户操作产生的。

## 2. 根因：CDP Network 资源表的请求条目数没有上限，BFace 从不回收

BFace 每个 tab 常驻 `webContents.debugger`，`_ensureNetworkCapture`（src/main/page_manager.js:7770）发
`Network.enable(maxPostDataSize, maxTotalBufferSize=32MB, maxResourceBufferSize=8MB,
enableDurableMessages:true)`。同刻运行中的 tab 8 的 `performance.memory.limit` 就是 4.39GB，和 16GB 量级吻合。

Chromium 的 `InspectorNetworkAgent` 在 renderer 里为**每条请求**保存一个 resource entry（request/response
元数据），而 `maxTotalBufferSize` 只限制 response body 的字节数，**条数没有上限**；BFace 应用层自己的
`network_monitor` 只保留了 1000 条/32MB，但 renderer 里 CDP 的资源表从来不清。4.38M 条 × 约 3.4–4.6KB
≈ 15–18GB，正是 Tag 16（Blink/GC 堆）的规模。重试风暴页面只是触发源；根因是 BFace 的 CDP 抓包生命周期
只 open 不 rotate。

### 隔离复现（不动运行中的 BFace）

`.planning/bface-study/leak_probe.cjs`：独立 Electron 45.5.0（`--no-sandbox --disable-gpu`、私有 user-data），
隐藏窗口 + 本地 HTTP 返回 45B 的 JS，`Network.enable` 使用与 BFace 完全相同的带 caps+durable 参数；
每 10k 次 fetch 后 `app.getAppMetrics()` 看该 renderer 的 workingSetSize（KB）：

| 步骤 | renderer workingSet | 结论 |
|---|---:|---|
| baseline | 89,552 KB | — |
| 10k | 135,840 KB | +46MB |
| 50k | 258,512 KB | +169MB（~3.4–4.6KB/请求，线性） |
| 100k | 419,344 KB | +330MB，仍线性；body 总量远小于 32MB |
| 100k 后 `Network.disable`→`enable` | 171,504 KB | 资源表被真正释放，回到给 Chromium 的基线 |
| 再 +10k | 197,344 KB | 重新开始线性、有界 |

`.planning/bface-study/leak_probe_nodurable.cjs`（不带 durable/caps 参数）：baseline 89,520KB，10k 135,808KB，
30k 201,360KB；三次 `disable`→`enable` 都回落到约 127,504/127,728/127,872KB，之后 +10k 约 152MB。
→ **不是 body 太大、不是 `enableDurableMessages` 特例、也不是页面 JS 自己泄漏；是 CDP 请求条目表本身。**

`.planning/bface-study/cdp_id_probe.cjs`：同一 renderer 内 disable→enable 后 requestId 序号继续递增，
不会在本会话复用；但旧条目的 id 指向已销毁的资源，不能再用 `getResponseBody` 取。因此 BFace 自己的
monitor 需要按“抓包代次”结清旧 body，不能把旧 id 交给新代次。

## 3. 修复

### 3.1 CDP 抓包：按请求数轮换 Network 域，代次隔离 body

- `src/main/page_manager.js`
  - `entry.network` 成为 Network 域的唯一状态账本 `{ params, requests, resetting, nextRotateAt, rotateBackoff }`；
    `_ensureNetworkCapture` 不再用 `entry.domains.has('Network')` 猜启用状态，也不会并发发第二次 enable。
  - 预算 `NETWORK_CAPTURE_ROTATE_REQUESTS = 1000`（每 tab、每代次），在 `Network.requestWillBeSent` 通道计数。
    到预算且 params/退避就绪时，`_rotateNetworkCapture` 依次 `Network.disable` → `monitor.onCdpReset`
    → 清 `_networkRequestMap`（旧 pending 永远不 finished，否则按 finished 淘汰的 500 上限失效）→
    `Network.enable(原成功 params)` → 计数清零。全程不 detach，不碰其他 debugger 域。
  - 失败策略：`disable` 失败（域还开着）保留状态、指数退避（1s→30s）后在该 tab 下一请求重试，绝不逐请求热循环；
    `enable` 失败（域已关）清状态并留痕（`network_capture_rotate_failed`），等下次显式 ensure。
  - 迟到回调全部校验 entry/state 身份；retire/replace 后不许写入账本。
- `src/main/network_monitor.js`
  - 每个 tab 一个 `_captureEpochs`（CDP 域生命周期，不是 body 缓存策略）；`_insert` 给每条记录盖代次。
  - `onCdpReset(tabId)`：推进代次，把旧代次里**尚未拷贝到主进程**的 request/response body 立即标
    `unavailable` 并写 `NETWORK_CAPTURE_RESET_REASON`；已拷贝到主进程的有界 body 保留。
  - `_fetchResponseBody` / `_fetchRequestBody` 发起前和 await 回来后都校验代次：旧代次不再向 CDP 发请求，
    迟到结果一律丢弃；`finally` 确保 `_respFetching` 复位；错误信息单行截断。
  - `get()` 对 request 侧错误也读 `_reqError`（原来只读 response 的）。

### 3.2 声音：只有 active tab 出声，其余所有 tab 默认静音

- `src/shared/tab_audio.cjs` 的 `shouldMute` 原来显式豁免所有非 agent（human/private）组后台页；现判据只剩：
  总开关 `AI_BROWSER_BG_MUTE` 关闭 → 不静音；否则 **`tabId !== activeTab` 就静音**（activeTab 未确定时全静音）。
  不再区分谁开的 tab、在什么组。
- `page_manager._applyMute` 继续优先 `_muteOverrides`：用户在标签栏点音频按钮的手动选择仍被尊重；
  “默认静音”不等于禁止用户显式解除单页静音。切换/新建/关闭/moveToGroup 后仍走 `_applyMute`/`_syncMute` 全表重算。
- 不靠页面脚本暂停/播放：仍由主进程在状态变化时调用 `webContents.setAudioMuted`，对页面自身持续发声的
  video/AudioContext 同样生效，不引入轮询或定时器。

## 4. 验证（本机真实执行）

- 目标单测：`npx vitest run tests/test_network_monitor.js tests/test_page_manager.js tests/test_tab_audio.js tests/test_tab_group.js`
  → **4 files / 405 tests passed**。
- 全量 `npm test`：**162/163 files passed，2768 passed / 1 failed**。唯一失败
  `tests/test_system_shell.js:157` S-7 “pid 34495 仍在运行”，单独重跑同样失败；是既有的 shell 测试/环境问题，
  与本次改动无关。
- 真实 Electron 网络回归：`node e2e/network_ws.cjs`（独立 port 9333 / 独立 user-data）→
  `==== network PASS=44 FAIL=0 ====`，退出码 0。
- 隔离真实 Electron 综合回归 `.planning/2026-12-24-bface-memory-audio/live_verify.cjs`（独立 main pid 34655、
  port 9351、独立 user-data；自始至终没连 9223/18005；finally 只杀自己的进程组）→ **12/12 PASS**：
  - 两个发 WebAudio 的 tab，AudioContext 都是 `running`；active tab 未 mute，后台 tab `muted:true`，所有非 active 均 muted；
    切换 active 后旧 active 自动 mute、新 active 自动放开。
  - lazy marker `4:34672.2:0` 在轮换后 `response_body_state=unavailable`（证明真实 CDP 资源表被清空）；
    `ui.network_get` 返回稳定错误 `code -32022 NETWORK_BODY_UNAVAILABLE` + reset 原因，不是旧成功/旧 body；
  - 轮换后 `capture_bodies='all'` 的新请求 body 正常 `captured`（抓包没有坏）；
  - 灌 5200 个 fetch（5 次轮换）前后 renderer footprint 25MB→108MB（+83MB，未随 5200 条线性涨到 GB 级；完整输出见同目录 live_verify.log）。
- 用户 BFace：pid 18005 全程存活；测试用 9351/9333 监听已清空。

## 5. 生效范围与后续注意

- 当前 `/Applications/BFace.app` 是 12:38 打出的 3.5.3 asar，进程 18005 仍在跑旧代码。按用户要求没有关闭、
  没有 `install_app.cjs`（该脚本会退出旧进程并替换 `/Applications/BFace.app`）。**须用包含本提交的新构建、
  在用户方便时重启才生效**；现进程无法热替换主进程代码。
- 为了尽快当场止血，可用标签栏现有音频图标手动静音后台 tab（该手动选择就是 `_muteOverrides`）；但自动规则
  要等新构建重启。
- 16GB 归因只能靠 CDP 实验复现 + 现场 requestId/footprint 交叉证明，无法在不重启的情况下给运行中的
  27810 进程做 RC。修复后该 tab 的 CDP 表最多保留 1000 条请求，命中轮换即释放；页面自身的 JS 堆泄漏
  仍由 Chromium/站点负责，不在本次抓包缺陷范围内。
- 已覆盖：`Network.disable` 成功但 enable 失败、disable 失败退避、迟到 enable 回调、旧代次 body 不再被查、
  in-flight fetch 与 reset 交错、已拷贝 body 保留、音频仅在 active 页出声。剩余风险：若 renderer 已
  病到无法回答 `Network.disable`，命令 promise 可能迟到；这与页面本身无响应同源，后续可考虑对轮换加超时。

## 6. 第二轮底层审计与补强（2026-12-24 16:15）

第一轮只修了最显眼的 CDP 请求条数。继续用同一套第一性原理审计“每个 tab、每次抓包、每个新 canvas 都会留下什么”，
又找到几处同一类根因（独立元数据账本 / 只写不删 / 没有字节预算），一并修掉：

1. **canvas 元数据无界（会按住每一张新建过的 canvas）**：`TabCanvasState.canvases` 在每个新 canvas id 出现时建条目，
   但只会随 `clear` 清空，**从不随 calls 的 5000 条/4MB 上限淘汰**。页面不停创建 canvas（图表、游戏、广告）时，
   实际像素数据早已淘汰，`canvases` Map 仍永久增长。
   修复 `src/main/canvas_monitor.js`：删掉第二份可变账本；`_deriveCanvases(st)` 只从有界 `st.calls` 派生，
   `list/read` 共用同一投影；只读接口用 `_peek`，无效 tab 的 list/read 不再顺手创建永久 state。
2. **只按条数仍可能 GB 级**：每条请求最多内联 1MB POST body，1000 条约 1GB。新增独立按字节预算
   `NETWORK_CAPTURE_ROTATE_BYTES=16MB`：`_onNetworkCdpMessage` 先分发，再把 request/response 元数据
   （JSON ×2）和 `dataReceived.dataLength` 记入当前 CDP 代次；条数或字节任一达到即走同一 `_rotateNetworkCapture`
   清空并重建 Network 域。条数只统计 `requestWillBeSent`，字节预算只统计 Inspector 资源表会留存的材料。
3. **关闭 tab 的抓包配置/代次/body fetcher 残留**：`clear(tabId)` 只清记录，`_tabConfig/_captureEpochs/_fetchers`
   永不清除；`networkConfigure(tabId)` 接受已关闭的 tabId 会重新种下配置；`canvasConfigure` 无效 tab 同样创建
   monitor 状态。修复：`NetworkMonitor.forgetTab(tabId)`，`_cleanupTabResources` 改用它；两个 Configure 入口先
   `_getView` 校验存在再写配置/hook。正常的 `clear` 仍保持“只清数据、保留配置”的语义。
   `tab_state.cjs` 的 `PER_TAB` 登记已覆盖 `_canvasBindings`（byValue）与 `_canvasHookForced` 等，完整闸门测试通过。

### 第二轮验证（真实执行）

- 定向测试（canvas/network/pm_canvas/pm_network_query/page_manager）→ **5 files / 405 tests passed**。
- 新增隔离真实 Electron 压力测试 `.planning/2026-12-24-bface-memory-audio/chaos_verify.cjs`
  （port 9361、`--inspect` 9362、独立 user-data；只杀自己的进程组，不连 9223）→ **16/16 PASS**：
  - 4 轮 × 15 tab：开 tab → 配 network/canvas → 发请求（小预算强制轮换，一半在轮换进行中立即关）→ 关闭。
    全量核对 `PER_TAB` 全部容器、`canvasMonitor.tabs`、`_tabConfig/_captureEpochs/_fetchers/_records`、
    `_cdpTabs/_networkRequestMap/_snapshots`：关掉的 60 个 tabId 残留为 **0**；tab 数回到 baseline=1。
  - 一页创建 8000 个唯一 canvas 并各调 `getContext`+`fillRect`：保留 calls **5000**（1.14MB / 上限 4MB），
    dropped 11000，列表只剩 **2500** 个有调用的 canvas；最早 `:1` 已淘汰、最新 `:8000` 仍在；sum(calls_retained)=5000。
  - 24 个 512KB POST（请求数远小于 1000）触发字节预算：epoch 0→3；旧 lazy body `unavailable`；
    轮换后新 `capture_bodies='all'` 请求仍 `captured`。
  - 用户 BFace pid 18005 在压力前、压力后均存活。
- `live_verify.cjs` 复跑（第二轮改动后）：**12/12 PASS**（声音 active 可响/后台与切换后静音；5200 次请求
  5 次轮换，renderer 25MB→108MB；旧 lazy body 失稳为稳定 -32022；轮换后 body 仍可抓）。
- 全量 `npm test`：**162/163 files passed，2774 passed / 1 failed**。唯一失败仍是既有的
  `tests/test_system_shell.js:157` S-7（pid 37717 仍在运行），单独重跑同样失败；与本次改动无关。

### 仍未做 / 边界

- 没有重启、关闭或注入正在使用的 BFace（18005）；旧进程里的 27810 仍是旧代码，16GB 不会自动回落。
  需要新构建 + 用户方便时重启才生效。当前 `/Applications/BFace.app` 仍是旧 asar。
- 站点页面自身的 JS/Canvas 像素/视频解码内存不由 BFace CDP 抓包管理；本次修的是 BFace 自己会无限增长的
  CDP 资源表、canvas 元数据账本与 per-tab 容器。若重启后同类站点仍以页面 JS 堆为主增长，应另做 site 层诊断。
