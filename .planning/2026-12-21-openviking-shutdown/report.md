# OpenViking 停用与 Hermes 外部记忆收敛到 Obsidian

时间：2026-12-21 19:14–19:21 CST

## 用户要求

> 如果 OpenViking 必要要接入大模型的话，那就把它关闭掉。并且 Hermes 也只用 Obsidian 做外部记忆，不用 OpenViking 了。我的 Qwen4 还要做别的用，不能一直给它占用。

## 结论

- OpenViking 的会话记忆抽取需要 VLM；不再保留这套依赖。远端服务已 stop + disable，VLM 配置已还原，Qwen4 的 `llama-server` 进程未动。
- Hermes 的 OpenViking provider、插件、MCP 连接和 watchdog 定时任务均已关闭；`.env` 中的 OpenViking key 已移除。
- Hermes 现在只有内置 `MEMORY.md` / `USER.md`；外部记忆保留既有 Obsidian 工作流（`~/Documents/obsidian-vault/hermes/notes/`，skill 指向该 vault）。内置记忆里已写入「只用 Obsidian；OpenViking 已停用」。

## 前置状态

之前为了验证 OpenViking，已在远端把它从 0.4.19 升级到 0.5.10，并临时把 VLM 指向本地 Qwen4；本地 Hermes 也装好了 Node bridge 并注册了 MCP。用户随后要求停用，因此这些为验证而做的接线全部退出运行状态，不再作为目标状态。

本次开工时 `git reflog` 显示：19:11:44 main 被 reset 到 `a5dd55d`；先前 OpenViking 修复报告提交 `671d484` 不在当前分支历史中。本次没有恢复或改写该历史，只新增了本停用记录。

## 远端变更（zhao@192.168.0.167）

1. 停止并禁止开机自启：`systemctl disable --now openviking`。
2. 停止时进程以 SIGTERM/143 退出，systemd 留下 `failed`；执行 `systemctl reset-failed openviking` 后状态为 `inactive/dead`、`UnitFileState=disabled`。
3. 恢复原 VLM 配置。当前 `ov.conf` 的 `vlm` 已退回 `volcengine` / `https://ark.cn-beijing.volces.com/api/v3`，不再含 Qwen4。本次 Qwen4 配置另存为：
   `/home/zhao/openviking-repair-backup-20261221-1849/ov.conf.before-disable-20261221-1917`
4. 验证：unit 为 `inactive/disabled`；无 timer、crontab、openviking 进程、1933 端口监听；`curl http://127.0.0.1:1933/health` 不可达。
5. Qwen4 `llama-server` 保持原 PID 21692，仍监听 8080；没有停止或重启它。

备份仍保留：
- `/home/zhao/openviking-repair-backup-20261221-1849/`
- `/home/zhao/.openviking/ov.conf.bak-openviking-repair-20261221-103847`

## 本地 Hermes 变更（macOS）

备份目录：`/Users/Zhuanz/.hermes/backups/openviking-disable-20261221-1917/`
（`config.yaml`、`env.backup`、`jobs.json`、`MEMORY.md`、`pre-state.txt`，权限 600）

已做的事：

1. `hermes memory off`：把 `memory.provider` 改为空，Hermes 回到 built-in only。
2. 删除 `config.yaml` 中遗留的 `memory.openviking` 配置块（含 `ovcli_config_path` / `use_ovcli_config`）。
3. `hermes plugins disable openviking`：`plugins.disabled` 现含 `openviking`，`plugins.enabled` 不含它。
4. `hermes mcp remove openviking`：`mcp_servers` 只剩 `exec-trail`（原已禁用）和 `ai-browser`。
5. `hermes cron pause 8cdc338e3662`：暂停「OpenViking 补 commit 看门狗」（`*/30`），当前 `enabled: false`，`paused_at: 2026-12-21T19:16:51.715480+08:00`。
6. 从 `/Users/Zhuanz/.hermes/.env` 删除 `OPENVIKING_API_KEY`；`.env` 已无任何 OpenViking 变量。
7. 把 `MEMORY.md` 里旧的「OpenViking 记忆同步」说明换成：
   `## 外部记忆` / `只用 Obsidian：~/Documents/obsidian-vault/hermes/notes/；OpenViking 已于 2026-12-21 停用，不再接入。`
   仍保留内置记忆的注入和工具；Obsidian vault 与 `obsidian-workflow` skill 未改。
8. `hermes gateway restart` 后，launchd 监管的新 Gateway PID 74102，服务定义匹配当前安装；微信平台已重新连接。
9. 检查 19:17:24 重启后的日志：`agent.log` / `gateway.log` 中没有 OpenViking 的记录；插件发现 61 found / 58 enabled；`hermes memory status` 显示 Provider: `(none — built-in only)`。此前由 cron 每 30 分钟发起的 OpenViking 请求不会再发出。

保留但不再生效的项（可回滚）：openviking 插件目录与 node bridge、`~/.hermes/scripts/ovk_*.py|sh`、paused cron 记录、备份里的旧 key。它们不会被 Hermes 加载。

## 回滚要点

- Hermes：从备份恢复 `config.yaml`、`env.backup`、`jobs.json`、`MEMORY.md`，再 `hermes gateway restart`。
- 远端：`sudo systemctl enable --now openviking`；若还需 Qwen4，必须另行从上述 Qwen4 配置备份恢复 VLM 段。当前恢复的是原 volcengine 配置。

## 验证快照

- 本地：`memory.provider=''`；`memory.openviking=None`；`mcp_servers=['exec-trail','ai-browser']`；`plugins.disabled=['openviking']`；`.env` 无 `OPENVIKING`；watchdog `enabled=False`。
- Gateway：launchd PID 74102；`gateway status` 通过；重启后日志无 OpenViking 命中。
- 远端：`ActiveState=inactive` / `SubState=dead` / `UnitFileState=disabled`；无 1933 监听；无 openviking 进程；Qwen4 PID 21692 仍在 8080。
