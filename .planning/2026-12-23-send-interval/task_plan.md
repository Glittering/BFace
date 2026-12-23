# Web AI 发送间隔与监听按钮分析 — 2026-12-23

## Goal

- 用户要求：面板增加发送间隔设置；支持最多两位小数；支持 `随机 ±`，
  如间隔 5、随机 1 时延迟在 4.00–6.00 秒间随机（0.01 秒精度），用于降速。
- 用户要求分析：「开始监听 / 停止监听」在已有「操作双面」「操作电脑」和
  「注入提示词」之后是否还需要。本轮只分析，未改监听按钮。

## Decisions

- 延迟单位统一为整数分（0.01 秒），`normalizeSendPacing` 在主进程与共享模块
  统一校验：0–3600 秒、最多两位小数、`jitter <= interval`。
- 所有自动发送（注入提示词、回填工具结果、再试）都经过 `deliverPrompt`，
  在真正发送前等待 `sampleSendDelayMs` 抽到的整数毫秒。
- 长等待切成 250ms 小段（`waitPacing`），停止监听后旧循环最多 250ms 退出，
  不会占着 `s.loop` 导致重新开始监听被 1 小时计时器卡死。
- 设置在 `userData/ai_agent_settings.json` 持久化；坏文件回默认 0。
- 监听按钮结论：`开始监听` 现在只是可并入 `注入提示词` 的前置门；但
  `停止监听` 不是权限开关的同义词——取消「操作双面/操作电脑」不会停止循环，
  也不会停止仍可用的网页工具（get_tree/act/js 等）。建议删除 `开始监听`、
  保留 `停止监听` 作为总闸；最终等用户确认。

## Verification

- `npm test`：163 files / 2755 tests passed（`/tmp/bface-pacing-tests.log`）。
- 新增 `tests/test_ai_pacing.js`（3），`A-45/A-46`，`UI-7b`。
- `dist/BFace-3.5.2-arm64.dmg` 构建 + verify + install 完成，恢复 10 个标签。
- 实机面板验证（已安装的 3.5.2）：输入 5 / 随机 1 并保存后，提示变成
  「每次发送前 4.00–6.00 秒随机」；`~/.ai-browser/ai_agent_settings.json`
  写入 `sendInterval:5, sendJitter:1`。随后用同一 UI 路径恢复为 0 / 0 并确认落盘。
- 未在真实会话里发消息跑一次 4–6 秒延迟；随机等待/取消由 A-45/A-46 单测覆盖。
