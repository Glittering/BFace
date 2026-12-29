# v3.5.6 — 瞬态提示可追踪，窗口拖动与原生弹窗修复

## 修复

- **瞬态提示不再漏接**：toast、表单校验气泡、`alert`/`confirm`、被 beforeunload
  拦下的导航，现在从出现到 agent 收到回执都有完整记录；300ms 闪现的提示也能在
  动作回执 / `browse_wait {condition:"notice"}` / `get_tree.observation` 中拿到。
  提示采集从 preload 起就生效（不等 `DOMContentLoaded`/`load`），带 document token
  防止旧页面的迟到事件污染新页面；`ui.wait` 在 watcher 未就绪时返回
  `satisfied:null` 而不是误报“没有提示”。（#304baaa）
- **页面不能拖动整个 BFace 窗口**：注入 user-origin 的
  `-webkit-app-region:no-drag !important`，页面内声明 drag 的顶栏仍可点击；
  只有标签栏是窗口 chrome。（#8400103）
- **切标签 / 关标签释放原生弹窗**：对离开的 view 做 blur→focus 周期，关闭遗留的
  原生 `<select>` 菜单，避免切走后键盘仍被它吃掉。（#8400103）

## 升级

- macOS：下载 `BFace-3.5.6-arm64.dmg`（Apple Silicon）或 `BFace-3.5.6-x64.dmg`（Intel）。
- Windows：下载 `BFace-3.5.6-win32-x64-portable.zip`（便携包）。
- Linux：下载 `BFace-3.5.6-linux-x64.tar.gz`。
- 校验：同 Release 附 `SHA256SUMS.txt`。
- npm：`npx @glittering0717/bface@3.5.6`（兼容旧名 `@glittering0717/ai-browser@3.5.6`）。

> v3.5.6 与 v3.5.5 是同一份代码。v3.5.5 的 npm 版本被 npm 发布队列长时间占用未能
> 索引（registry 返回 404，重试 409），因此按 npm registry 的恢复方式重发为 v3.5.6。

完整变更：https://github.com/Glittering/BFace/compare/v3.5.4...v3.5.6
