# findings — v3.5.6 发版

- 22:34 npm publish 返回 202（exit 0），随后 27 分钟 registry 一直 404。
- `npm view @glittering0717/bface`: latest 3.5.4，time.modified 2026-12-24T20:14:52Z；
  `3.5.5` 无版本记录。
- 22:52 手动重发：`E409 Cannot publish over previously staged version "3.5.5"`。
- `npm stage list` / `npm stage list @glittering0717/bface --json` 均为空。
- npm/cli#9889：公开包发布后可能进入 staged 审查，短则几分钟，部分永久卡住；恢复方式为
  弃用该版本号并 bump patch 版本重发。
- MCP registry：`mcp-publisher publish` 报 `package_version_not_found`（npm 3.5.5 404），
  说明注册前必须等 npm 索引可见。
- `mcp-publisher login github` device flow 已通过（浏览器在 BFace tab 7 完成，tab 7 已用）。
- 事故留痕：`node scripts/release.cjs --help` 并非帮助入口（脚本没有 --help），它按默认
  patch 启动了发版：把版本 bump 到 3.5.6、commit ae993fe、push main/tag v3.5.6、创建
  GitHub Release v3.5.6，并在构建第一个 dmg 时被终止（资产为空）。随后按设计用
  `--resume` 完成剩余步骤；不重复 bump。

## 最终结果（2026-12-25 23:35）

- `--resume` 补齐 4 平台产物（arm64.dmg 152,246,014 / x64.dmg 160,810,205 /
  linux-x64.tar.gz 142,928,370 / win32-x64-portable.zip 177,566,862）+ SHA256SUMS；
  GitHub Release v3.5.6（非 draft/prerelease，publishedAt 2026-12-25T15:02:39Z）
  已用 `gh release edit` 补正文。
- npm：3.5.6 在 publish 后 171s 首次可见（`npm view @glittering0717/bface@3.5.6` ✓）；
  legacy `@glittering0717/ai-browser@3.5.6` 170s 后可见；两者 dist-tags.latest 均为 3.5.6。
- MCP registry：5 分钟 JWT 过期的教训生效 —— `mcp-publisher login github` device flow
  重新登录后立刻 publish，registry API
  `/v0/servers/io.github.Glittering%2FBFace/versions/3.5.6` 返回 version 3.5.6、
  package @glittering0717/bface@3.5.6。
- 安装：`node scripts/install_app.cjs` 从 dist dmg 安装到 /Applications/BFace.app；
  Info.plist=3.5.6，9223 的 ui.server_info version=3.5.6；旧 app 备份在
  `/var/folders/c2/1hnpdbsx1572pyw4y0b3jssc0000gp/T/BFace-3.5.5-*.app.bak`；
  `node scripts/skill.cjs install` 同步 3 技能 × 5 位置 = 15 份。
- 验收异常（既有问题，非 3.5.6 回归）：shipped_ws 的 S4 alert 点击偶发只到
  `clicked_via=cdp-click, dispatched` 但页面未触发 alert（隐藏窗口时约半数）。
  已把 S4/S5 对比处的 S4 与 dialog_ws C2 的固定 sleep 换成 8s 轮询（同 S3），
  首跑 23/23；复跑 21/23。换 3.5.5 备份的 app 同样失败 → 非本轮引入；
  可见窗口（AI_BROWSER_LAUNCHED_BY_AGENT=1, START_HIDDEN=0）手动通过，
  9223 手动 confirm→alert 通过。提交在 main 上单独记录。
