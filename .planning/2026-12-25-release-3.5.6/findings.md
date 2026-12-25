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
