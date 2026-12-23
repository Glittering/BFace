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

## 追加：1.2 GB 是 bug 还是正常（13:06）

- 机器 24 GiB RAM；`memory_pressure` 报 system-wide free 50%，未见内存压力。
  13:06 再测 PID 94266：RSS 1,124,224 KiB（约 1.07 GiB），CPU 1.6%；
  13:01–13:06 RSS 在 0.93–1.22 GB 间波动，有升有降，并非持续上涨；CPU 的 62.4% 是压缩时的瞬时峰值。
- 工作量确实大：`~/.local/share/billion-context/sessions/index.db` 198,189,056 B，
  另有 `index.db-wal` 51,145,712 B，目录合计 241 MB；库内 55 个会话、27,542 条 message、
  27,962 条 content、352 个 block、18,156 个 ref、85 个 message_media。
  其中**本次会话一个就有 13,688 条 message（占 49.7%）**；DSH 自己的本会话 `.jsonl.zstd` 为 35 MB，
  attachments 目录 44 MB。这与 1.1 GB 的 JS 对象常驻规模量级相符。
- `acp_status`（13:05）：当前 active 10 blocks，4.7K summary 对应 491.9K original tokens；
  lifetime 59 次 compression commit、约 2.4M tokens；当前上下文 30.8K tool + 36.9K text + 4.7K summaries，
  upstream billed 128,047 tokens。
- 包文档没有内存 RSS 硬上限；只搜到 `sessions.max` 默认 256（LRU 淘汰）和
  `BILI_SESSION_WARM_MAX_BYTES` 默认 64 MiB 等缓存约束，不能解释为 1.2 GB 必然越界。

## 判断

- 现有证据更像**超长会话的历史数据常驻成本**，不是泄漏或 bug：没有持续增长、没有 OOM、24 GiB 中仍空闲 50%，
  且本会话单条历史就占库内 message 的一半。未做“重启后空载基线”对比（会中断当前会话）。
  若全新启动、空闲时仍经常 1 GB 以上，才应怀疑实现问题。
- 对当前这个 16 小时、3000+ step 的会话，价值明确：491.9K original tokens 压成 4.7K summary，
  否则无法在有限上下文内连续工作。内存代价约 1.1 GB，是值得的。
- 如果只是普通短会话也看到这个数字，则不划算；重启 DeepSeek Harness 可以释放到基线，
  之后会随会话历史再增长。不要直接 kill 94266（会中断当前上下文服务）。
