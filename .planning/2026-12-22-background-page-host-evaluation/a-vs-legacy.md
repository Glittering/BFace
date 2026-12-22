# 旧多页面堆叠模型 vs 最终 A（attached + hidden）

## 结论

两者是**同一个一窗口、多 WebContentsView 架构**。A 没有换宿主、没有换 WebContents、没有拆窗口；它只把“谁是人眼前的页面”从一个隐式的 z 序事实，变成了显式的 `setVisible` 状态，并让圆角只属于活动页。

因此：**不需要为此再做架构更改。** 保留 A，封板。真正需要避免的是倒退为“所有视图都可见、用背板和 z 序盖住”的旧模型。

## 旧模型（9f75861 及之前）

- 一个 BrowserWindow；每个 tab 一个 WebContentsView，出生即 attach，常驻、同 bounds。
- 切换页面靠 `_raiseView` 重新 addChildView 把目标抬到最上面；没有 `setVisible(false)`。**所有视图都处于 visible 状态并参与原生合成**，只是顶层盖住了下面的。
- `Page Backdrop` 已经存在（位于页面与背后者之间），但它只是“露出来时画白板”的兜底，不能阻止后台 view 参与圆角边缘的合成。
- 圆角 `setFrameRadius` 应用到所有页面，后台页面也带同样的 frame radius。
- 主题改背板底色通过 `data:` URL `loadURL` 重载文档（会重置 surface）。

## 今天的 A（`d20b28e` + `19dd316` 之后）

- 仍是同一 BrowserWindow、每个 tab 一个 WebContentsView，全部出生即 attach；**不 detach、不迁移**，JS heap、session、CDP、网络、输入都留在原 WebContents。
- 切换仍走 `_raiseView`，但先在所有 tab 上设置 `setVisible(active)`：活动页 true，其它 false。
- 圆角只给活动页；后台页 radius 0。随后按“背板 → 活动页 → 浮层”的固定顺序 raise。**同一时刻只有一个原生页面表面参与合成。**
- 背板颜色改为在原文档内直接更新 CSS（`updateBackgroundDocument`），不再频繁导航。
- 仍然保留 `setBackgroundThrottling(false)`；没有任何后台视图被销毁或卸载。

## 对比表

| 维度 | 旧：全部 attached + visible，z 序堆叠 | 最终 A：全部 attached，活动页才 visible | 是否有本质变化 |
|---|---|---|---|
| 窗口/进程模型 | 一个 BrowserWindow，每 tab 一个 WebContentsView/session | 同左 | **无** |
| 每 tab 的 WebContents | 出生即建，永久保留 | 同左 | 无 |
| 切页机制 | 重新 addChildView 置顶 | 先 `setVisible(active)`，再 raise 背板和活动页 | **有：显式可见状态** |
| 后台 View | visible=true、同 bounds、参与合成 | attached=true，visible=false，边界仍维持 | **有：核心修复** |
| 圆角 | 所有 View 都设 frame radius | 只有活动页有 radius，其余 0 | **有** |
| Page Backdrop | 存在；颜色变更靠重载 data URL | 存在；颜色用原文档 CSS 更新 | 有（不重置 surface） |
| DOM/CDP/输入/截图 | 原生可用 | 仍可用；隐藏 View 的截图/输入已实测 | 无（保持） |
| 后台 JS/网络 | timer/Fetch/WebSocket 保持 | timer/Fetch/WebSocket 保持 | 无 |
| 后台 rAF | 全可见，近似 underlay：约 60 FPS | 静态前台时约 2–4 FPS；前台 Canvas 时回到约 60 FPS | **有：主要代价** |
| 后台资源代价 | 所有页面持续绘制 | 只保留活动页绘制（underlay 探针 CPU 约 34.3% vs hidden 24.6%，非同条件仅方向参考） | 有（方向性收益） |
| 身份/Session | 每 tab 所属身份固定 | 不变 | 无 |
| 窗口尺寸变化 | 所有 View 同 bounds | 所有 View 仍同 bounds，只是隐藏 | 无 |
| 源码改动 | — | `d20b28e`：24+/9−；`19dd316`：背板更新 17 行（含测试合计 51 行） | 小 |

## 第一性原理判断

产品需要的是“一个窗口里多个页面，切到谁谁被看到，后台保持可用”。正确的不变量不是“上面那张盖住下面那张”，而是：

1. 每个 tab 的 WebContents 常驻（状态不丢，Agent 可按需操作）；
2. 同一时刻只有活动页的 Native View 进入合成；
3. 背板在活动页之下、悬浮 UI 之上有确定的层次；
4. 页面圆角/透明度只属于活动页。

旧模型在 (2) 和 (4) 上依赖隐式 z 序，产生圆角边缘串色；A 把两个不变量转成显式状态，代价只是后台 rAF 变慢。计时器、Fetch、WebSocket 不依赖 rAF，仍保持约 20Hz/2Hz/正常；Agent 按需激活时截图 41–57ms、输入回读 1–2ms。这个代价可接受。

## 要不要再改

**不需要。** 不建议回到 all-visible，也不建议为此上 C/D/Offscreen 或 adaptive scheduling。只有一条明确的未来门槛：出现真实产品需求或可复现问题，要求后台页面持续高帧率图形/视频，才有必要重新立项。

遗留的小事：`page_manager.js:5334` / `:5606` 周边还有“可见与否只由置顶决定”的旧注释，和 A 的 `setVisible` 实现不一致，下一次改到这块时顺手校正即可，不影响运行。

## 追加：A 的显隐状态是不是“非必要复杂度”

- 必要的只有一件事：活动页是唯一进入合成的页面。它由已有的 `activeTab` 派生，在 `_raiseView`（重新抬高视图这同一处）落实为 `setVisible(id === activeTab)`，没有新增独立的“某页可见”业务状态，也没有按内容类型分支。旧模型不是更简单，只是把 `visible` 隐含成“在 z 序顶部”；圆角/半透明表面证明这个隐含前提不成立。
- “按什么内容决定可见”“后台页面尺寸 320/640”“underlay / offscreen / 自适应调度”都属于评估/探索文档，没有进入 `src/`。其中缩尺寸试验没有发现资源收益，offscreen 截图失败。它们增加的主要是测试投入和认知噪音，不是生产不稳定性。
- 稳定性证据：A 的实现只有 `d20b28e` 24+/9− 行；活动页可见、后台仍 attached，后台 timer/Fetch/WebSocket 继续（短时），Agent 激活截图 41–57ms；圆角残留 10/53 → 0/53。未完成的是长时验收，属于证据缺口，不是已发现的 A 缺陷。
- 决定：冻结 A，不回旧模型；不再为“后台性能”加按内容/尺寸的调度分支。仅当出现真实可复现的用户问题/产品需求时才重启探索。
