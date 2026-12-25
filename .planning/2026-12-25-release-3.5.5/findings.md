# findings — v3.5.5 发版

## 发布前

- HEAD `304baaa`；版本 3.5.4 → 3.5.5（patch）。
- `main` 本地领先 origin 5 个提交（v3.5.4 之后的窗口修复、通知生命周期修复与
  planning 记录）；发版脚本 `git push origin main dev v3.5.5` 会一并推上去。
- 用户 dev 实例 pid 24219（port 9223，profile `~/.ai-browser`）正在运行并持有
  single-instance lock；发版用 `--no-install`，最后单独安装/验收，避免提前打断用户。
- 无 Rosetta：NSIS Setup.exe 预计不可用，脚本会降级为便携 zip；不算发版失败。
- MCP publisher token 上次更新 2026-12-25 04:43，是否过期待 release 实测；
  若 401 且 gh token（gho_）不被接受，需要重新 device flow。

## 证据

- 发布前全量单测与 observation e2e 结果见 `task_plan.md` 与同目录 `.log`。
- 发版运行日志：`release.log`。

## 发布后：npm staged 队列卡住

- npm publish 返回 202，registry 27 分钟仍 404；重试 `E409 Cannot publish over
  previously staged version "3.5.5"`，`npm stage list` 为空。
- 依据 npm/cli#9889，按恢复路径发 v3.5.6（同一份代码）。见
  `.planning/2026-12-25-release-3.5.6/`。
