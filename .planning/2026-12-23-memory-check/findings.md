# Node 内存冒高排查 — 2026-12-23 13:02

用户问：活动监视器里 node 占用内存夸张，是否 BFace 项目造成。

## 观察（ps，RSS）

- 最大的 node：PID 94266，约 1.17–1.22 GB，命令
  `/opt/homebrew/bin/node /Users/Zhuanz/.dsh/profiles/desktop/node_modules/billion-context/dist/index.js start --host 127.0.0.1 --port 18787`。
  父进程 94242 是 `/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness`，祖父 94229 也是 DSH；
  cwd 为 `~/.dsh/profiles/desktop`，已运行约 24h。它属于本次对话的 DeepSeek Harness 上下文服务，不是 BFace。
- `rg -i 'billion[-_]context' package.json src tests` 无命中，本仓库不依赖它。
- BFace 进程树（根 24356）：21 个进程，无一个 node；全是 `/Applications/BFace.app/...`（主进程 + BFace Helper）。
  RSS 相加约 3.4 GB，主要来自 11 个已恢复标签页的 renderer（单进程 350/335/318 MB 等）。
- 其他 node 都小：openclaw 115 MB、remote-ai 22 MB + desktop-commander 20 MB、TabbitDance 12 MB，均非 BFace。

## 结论

- 用户看到的最大 node 是 DSH 的 billion-context（当前会话的上下文管理），不是 BFace 项目；
  它与本次长对话相关，重启 DeepSeek Harness 才会释放，别直接 kill（当前会话上下文服务）。
- BFace 本身占内存要看 BFace / BFace Helper 行；这次是 21 个进程合计约 3.4 GB，来自 11 个标签页，是另一笔账。
