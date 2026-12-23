# 2026-12-23 西电专技课程（pxsxzj）学习进度同步接口

## 结论（主接口）

“我的专技课程”页面上的刷新入口叫「点击刷新最新视频进度和成绩」，它调用的接口是：

```
GET https://pxsxzj.xidian.edu.cn/studentspace/singleCourse/rePushV2MoocClassId?planId=<课程id>&studentId=6ad5b079ec41b322f284dede
Cookie: pxsxzj 登录态
X-Requested-With: XMLHttpRequest   （页面 $.ajax 默认带）
```

返回：HTTP 200 `{"success":true,"msg":"成绩刷新成功"}`（实测多次）。
实测只带 `planId` 也返回 200 + success，`studentId` 可省；页面自身传的是写死的当前登录用户 id `6ad5b079ec41b322f284dede`。

页面 JS 逻辑（listUI 内联脚本）：
- `goStudy(planId, ...)`（点击“进入学习”）里先 `setRefresh(planId)`，才插入刷新链接
  `<a onClick="reload('<planId>')" class="q_kc_refresh fr">点击刷新最新视频进度和成绩</a>`；
- `reload(planId)` 调 `/studentspace/singleCourse/rePushV2MoocClassId`，GET，
  data `{"planId": planId, "studentId": '6ad5b079ec41b322f284dede'}`，随后 `location.reload()` 重新拉列表。
- 因为 reload 紧跟 ajax，正常点击时原请求在 DevTools 表现为 net::ERR_ABORTED（取消）；用 fetch 直调可拿到 200 响应体。

## 两门课的 planId / 相关接口

- 2026 专业技术人员综合素质拓展：`69b9eddceb960b7ebb334353`
- 2025 专业技术人员综合素质拓展：`68356790a2f208698e2b9891`
- 列表（带成绩/进度字段）：
  `GET /studentspace/singleCourse/getData?studyType=0&isShowCrossUnitData=0&courseTypeId=65bb86c817e3976257b06f80&page=1&limit=10`
  字段：`studentScore`（成绩）、`studyStatus`、`taskDisplay`（任务点完成度）、`learnDurationQualify`、`classHours`（页面“学时：4”的静态值）、`stuMyCourseVideo`、`stuMyCourseContent` 等。
- 进入学习（拿 SSO 跳转 URL）：
  `GET /studentspace/projectPlan/getMoocStudyUrlPage?planId=<planId>&type=2&source=1&validate=&enc=`
  → url 指向 `passport2sxzj.xidian.edu.cn/v2/login5s?...refer=mooc1.xidian.edu.cn/visit/stucoursemiddle?courseid=253134146&clazzid=156641252&cpi=596802023&ismooc2=1`
- 其余 inline JS 接口：`singleCourse/getCertificate`、`myCourse/stopStudy`、`projectPlan/getBatchSingleMoocCourseMessage`、`singleCourse/getCourseDetail`、`projectPlan/getMoocStudyUrlPageUI`、`projectPlan/getSupervisorData`。

## 学习站（超星 mooc1）视频进度上报

播放器 iframe：`https://mooc1.xidian.edu.cn/ananas/modules/video/index.html?v=2026-1216-1`
（外层：`mooc1.xidian.edu.cn/mycourse/studentstudy?chapterId=993816476&courseId=253134146&clazzid=156641252&cpi=596802023&enc=...&mooc2=1`）

播放时 GET（约在 120/160/195 秒各上报一次，`playingTime` 随视频前进）：

```
https://mooc1.xidian.edu.cn/mooc-ans/multimedia/log/a/596802023/cd49b024287f3e5127a208684793a862
 ?clazzId=156641252&playingTime=195&duration=4430&clipTime=0_4430
 &objectId=25a71de82e7ac87b3f8b1fe5711dbd4d
 &otherInfo=nodeId_993816476-cpi_596802023-rt_1-ds_0-ff_1-be_0_0-vt_1-v_6-enc_aa53a5d63c4014ee7c63a74aff3cb083
 &courseId=253134146&jobid=1748332196684323&userid=489843777&isdrag=2&view=pc&enc=...&rt=1
 &videoFaceCaptureEnc=...&dtype=Video&_t=...&attDuration=4430&attDurationEnc=...&courseEngineInfo=false
```

响应 HTTP 200：`{"isPassed":false,"videoTimeLimit":false,"hasJobLimit":false}`。
页面提示：`观看时长需 ≥ 总时长的 100% (未完成任务点前, 当前视频不可倍速、不可拖拽)`。
视频总长 4430.84s；video.min.js 发起。视频模块还见 `/ananas/status/...`、`/ananas/getpoints?...`、`/mooc-ans/studentstudyAjax?...`、`/fystat-ans/log/setlog?...`。

## 判断依据 / 边界

- 在 mooc1 学习页抓包 `url_contains pxsxzj` = 0 条，页面 HTML 也不含 pxsxzj 域名 → 浏览器端没有学习站直接回调 pxsxzj 的请求。进度同步是 pxsxzj 的 rePush 接口触发（服务端去拉）。
- 在 pxsxzj “我的专技课程” DOM/脚本里没有字面“学习时间”字段，只有“学时：4”(classHours)、成绩、任务点完成度(taskDisplay)；用户说的“学习时间”应为口语。
- 实测：play() 后视频 120s→195s，期间 3 次多媒体日志；暂停于 195s。之后（12:12:07 及 12:55:33/36）调 rePush 均 success，但随后 getData 两门课仍 `studentScore=0, studyStatus=0, taskDisplay=0, learnDurationQualify=false`（与调用前一致）。
- 因此：接口存在、调用成功已证实；“学习 75 秒后字段立刻更新”未观察到，不能声称已证实（可能未达完成条件或服务端延迟）。

## 操作留痕

- 标签 15（imoocsxzj 个人空间）里嵌 pxsxzj listUI（courseTypeId=65bb86c817e3976257b06f80）。
- 标签 16 原为 mooc2-ans stu，点“1.1”后跳到 mooc1 studentstudy（如上）。曾打开临时 tab 17 查菜单/成绩单后关闭（会话重启后 tab id 变为 10=学习页、11=pxsxzj listUI）。
- 12:55 复核：在 tab 11 用 fetch 重调 rePush 仍 success。
