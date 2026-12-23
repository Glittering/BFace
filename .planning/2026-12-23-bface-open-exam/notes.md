# 2026-12-23 用 bface 打开教师培训考试页

- 目标: https://cn202661027.stu.teacher.com.cn/exam/indexExamAnswerList?hexstamp=cee5f727401b74ec3bf3
- 在 bface 新开 tab 11 (Agent 1 组, public profile) 并 show。
- 用户给了 26 条 cookie。首次直开时页面只显示“暂无数据”。
- 用 `ui.evaluate` 在该页 origin 下逐条 `document.cookie = "<name>=<value>; path=/; max-age=5184000; SameSite=Lax"`，然后重新 navigate 同一 URL。
- 结果: 页面显示登录用户“刘英”、项目“2026年渭南市初中骨干教师继续教育学科远程培训”、考试“2026年渭南市初中骨干教师在线考试”，带“进入考试”按钮。
- 限制: 26 条中 `SESSION` 与 `acw_tc` 未能通过 document.cookie 写入（HttpOnly 被浏览器拒绝）；其余 24 条写入成功，登录态已生效。
- 结论: 无需走 CDP/session.cookies；页面级 document.cookie 足以完成本次登录。未点击“进入考试”。
