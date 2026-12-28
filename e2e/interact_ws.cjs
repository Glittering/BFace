// e2e/interact_ws.cjs — 指针手势与键盘的合同测试（真实受信输入）。
//
// 为什么需要这个套件：
//   1) 拖拽（移动 / 连线 / 平移 / 排序）是画布类应用的核心操作，而合成 PointerEvent
//      拖不动采用 Pointer Capture 的框架 —— 实测 React Flow 的画布节点 `moved` 恒为
//      0,0。所以拖拽必须走 CDP 的 Input.dispatchMouseEvent，evaluate 兜底救不了。
//   2) 拖拽有两个容易被写错、且会**静默产生错误结果**的细节，本套件专门钉住：
//        a. 必须以"按下后的第一个 move"为位移基准 —— 按下后不在同点补一次 move，
//           位移会稳定少 1/steps（14 步时请求 (-180,150) 只走到 (-167,139)）。
//        b. 起点若落在另一个可寻址元素上（视觉重叠），事件照常派发、success 照常
//           返回，页面却纹丝不动。必须显式警告，否则调用方只会以为"拖拽不生效"。
//   3) 删除节点 / 撤销 / 取消选中这类操作只有受信按键能做。
//
// Run:  npm run interact
//       AI_BROWSER_PORT=<port> npm run interact

const { windowEnv } = require('./_window_mode.cjs');
const harness = require("./_harness.cjs");
const http = require("node:http");
const net = require("node:net");
const { spawn } = require("node:child_process");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const { Browser } = require(path.join(ROOT, "tools/browser.cjs"));
const WS_HOST = "127.0.0.1";
const WS_PORT = Number(process.env.AI_BROWSER_PORT) || 9223;
const GLOBAL_TIMEOUT_MS = Number(process.env.AI_BROWSER_E2E_TIMEOUT_MS) || 240000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- fixture --------------------------------------------------------------
// 所有参与交互的元素都带 role="group"：语义树会把纯布局 div 剪掉，而真实的画布
// 节点正是 `role:group` 的容器 —— 这样 fixture 与真实站点同构。
//
// #dragbox  可拖容器（cursor:grab）。内部 #handle 是连接点（class 词元 handle +
//           data-handlepos），用于验证 from_anchor:'right' 能否落到真实连接点上。
//           拖拽实现刻意采用"按下后第一个 move 作为基准"这一常见写法，
//           用来回归上面 2a 那个会被吃掉的偏移。
// #covered  中心被 #cover 完全盖住的容器 —— 用来触发 2b 的"抓错元素"警告。
// #dropzone 落点区，pointerup 落在其范围内才算 drop 成功。
// #victim  受信按键的删除目标。
const PAD_LINES = [
  'root@box:/# ls /feiyue',
  'README.md  leap  leap.json  wireproxy  wireproxy.log',
  'root@box:/# /feiyue/leap status',
  'running: hk-x953.appfra.com  proxy=127.0.0.1:7890  allow=lan!',
];
const INTERACT_PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>InteractFixture</title>
<style>
  body { margin: 0; font: 13px sans-serif; }
  #dragbox  { position: absolute; left: 200px; top: 200px; width: 180px; height: 120px;
              background: #dbeafe; border: 1px solid #2563eb; cursor: grab; }
  #dropzone { position: absolute; left: 700px; top: 200px; width: 220px; height: 180px;
              background: #dcfce7; border: 2px dashed #16a34a; }
  #handle   { position: absolute; right: 0; top: 50%; width: 12px; height: 12px;
              background: #1d4ed8; cursor: crosshair; }
  #covered  { position: absolute; left: 200px; top: 420px; width: 160px; height: 80px;
              background: #fef9c3; border: 1px solid #ca8a04; cursor: grab; }
  #cover    { position: absolute; left: 240px; top: 440px; width: 120px; height: 60px;
              background: rgba(0,0,0,0.06); }
  #panbox   { position: absolute; left: 200px; top: 540px; width: 160px; height: 80px;
              background: #fae8ff; border: 1px solid #a21caf; cursor: grab; }
  #visual-slider { position: absolute; left: 450px; top: 120px; width: 360px; height: 50px;
                   background: #e5e7eb; border-radius: 25px; }
  #visual-handle { position: absolute; left: 0; top: 5px; width: 40px; height: 40px;
                   border-radius: 20px; background: #2563eb; cursor: pointer; }
  #visual-handle .sprite { position: absolute; left: 13px; top: 14px; width: 14px; height: 12px;
                   background-image: url("data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxNCIgaGVpZ2h0PSIxMiIgdmlld0JveD0iMCAwIDE0IDEyIj48cGF0aCBkPSJNMiA2aDEwTTggMmw0IDQtNCA0IiBmaWxsPSJub25lIiBzdHJva2U9IndoaXRlIiBzdHJva2Utd2lkdGg9IjEuNSIvPjwvc3ZnPg=="); }
  #mwbtn, #mwmodalbtn { position: absolute; left: 20px; width: 150px; height: 36px; }
  #mwbtn { top: 20px; }
  #mwmodalbtn { top: 70px; }
  #mwmask, #mwmodal { position: absolute; left: 20px; width: 150px; height: 36px; z-index: 10; }
  #mwmask { top: 20px; display: none; background: rgba(37, 99, 235, 0.35); }
  #mwmodal { top: 70px; background: rgba(120, 53, 15, 0.45); }
</style>
</head><body>
<div id="dragbox" role="group" aria-label="draggable box"><div id="handle" class="handle" data-handlepos="right"></div></div>
<div id="dropzone" role="group" aria-label="drop zone">DROPZONE<div id="fakehandle" class="handle" data-handlepos="right" style="position:absolute;right:0;top:50%;width:16px;height:32px;pointer-events:none;opacity:0"></div></div>
<div id="covered" role="group" aria-label="covered box">COVERED</div>
<div id="cover" role="group" aria-label="overlay">OVERLAY</div>
<div id="panbox" role="group" aria-label="middle-drag pan box">PANBYMIDDLE</div>
<div id="visual-slider" role="group" aria-label="visual slider">
  <div id="visual-handle"><span class="sprite"></span></div>
</div>
<button id="victim">DELETE-ME</button>
<button id="atbtn" style="position:absolute;left:460px;top:620px;width:120px;height:36px" onclick="window.__log.atClicks=(window.__log.atClicks||0)+1">AT-CLICK</button>
<div id="keylog">none</div>
<div id="wheellog">none</div>
<input id="pressfield" type="text" aria-label="press field">
<div id="padterm" tabindex="0" style="white-space:pre"></div>
<div id="termsurf" tabindex="0"><div><span>&gt;</span><span> </span><span>l</span><span>s</span><span> </span><span>-</span><span>l</span><span>a</span></div><div><span>t</span><span>o</span><span>t</span><span>a</span><span>l</span><span> </span><span>4</span><span>2</span></div></div>
<div id="echoterm" tabindex="0" style="white-space:pre">ready</div>
<button id="mwbtn" onclick="window.__log.mwClicks=(window.__log.mwClicks||0)+1">MW-CLICK</button>
<div id="mwmask" class="loading-spinner"></div>
<button id="mwmodalbtn" onclick="window.__log.mwModalClicks=(window.__log.mwModalClicks||0)+1">MW-MODAL</button>
<div id="mwmodal" class="modal-overlay"></div>
<script>
  window.__log = { down: [], move: [], up: [], drops: [], keys: [], kp: [], anyDown: [], wheels: [], panDown: [], panUp: [], atClicks: 0, mwClicks: 0, mwModalClicks: 0 };
  (function () {
    var el = document.getElementById('echoterm');
    var buf = '';
    el.addEventListener('keypress', function (e) {
      if (e.key && e.key.length === 1) buf += e.key;
    });
    el.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        el.textContent = 'root@box:/# ' + buf + '\\nOUT: ' + buf.toUpperCase();
        buf = '';
      }
    });
  })();
  (function () {
    var el = document.getElementById('padterm');
    var lines = ${JSON.stringify(PAD_LINES)};
    var pad = String.fromCharCode(160);
    for (var r = 0; r < 27; r++) {
      var row = document.createElement('div');
      var span = document.createElement('span');
      var content = lines[r] || '';
      span.textContent = content + pad.repeat(Math.max(0, 81 - content.length));
      row.appendChild(span);
      el.appendChild(row);
    }
  })();
  // 终端类控件（xterm / DSM 容器终端）靠 keypress/keydown 读字符；记下可打印键真的产生了 keypress。
  document.getElementById('termsurf').addEventListener('keypress', function (e) {
    if (e.key && e.key.length === 1) window.__log.kp.push(e.key);
  });
  // 右键拖是画布类应用常见的"平移"绑定；Electron 里右键会弹原生菜单，先挡掉。
  document.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  // 滚轮：ui.scroll 只是 window.scrollBy，对画布类应用无效；画布靠 wheel 事件缩放平移。
  // 这里记录真的收到了 wheel，以及修饰键（画布缩放通常是 ctrl+wheel）。
  window.addEventListener('wheel', function (e) {
    window.__log.wheels.push([Math.round(e.deltaY), e.ctrlKey]);
    document.getElementById('wheellog').textContent = 'wheel:' + (e.ctrlKey ? 'ctrl+' : '') + Math.round(e.deltaY);
  }, { passive: true });
  // 记录"任意位置"的按下：用于验证显式起点坐标（空白处起拖 = 平移画布/框选）。
  document.addEventListener('pointerdown', function (e) {
    window.__log.anyDown.push([e.clientX, e.clientY]);
  }, true);

  // 相同的拖拽实现挂到两个容器上。以"按下后的第一个 move"为基准点是常见写法，
  // 调用方若不在按下后于同点补一次 move，这一步的偏移就被吃掉（位移稳定少 1/steps）。
  function makeDraggable(el) {
    var ref = null, pressed = false;
    el.addEventListener('pointerdown', function (e) {
      pressed = true; ref = null;
      window.__log.down.push([el.id, e.clientX, e.clientY]);
      try { el.setPointerCapture(e.pointerId); } catch (err) {}
    });
    window.addEventListener('pointermove', function (e) {
      if (!pressed) return;
      if (!ref) { ref = { x: e.clientX, y: e.clientY }; }
      window.__log.move.push([e.clientX, e.clientY]);
      el.style.transform = 'translate(' + (e.clientX - ref.x) + 'px,' + (e.clientY - ref.y) + 'px)';
    });
    window.addEventListener('pointerup', function (e) {
      if (!pressed) return;
      pressed = false;
      window.__log.up.push([e.clientX, e.clientY]);
      var dz = document.getElementById('dropzone').getBoundingClientRect();
      if (e.clientX >= dz.left && e.clientX <= dz.right && e.clientY >= dz.top && e.clientY <= dz.bottom) {
        window.__log.drops.push([e.clientX, e.clientY]);
        document.getElementById('dropzone').textContent = 'DROPPED';
      }
    });
  }
  makeDraggable(document.getElementById('dragbox'));
  makeDraggable(document.getElementById('covered'));

  // Anonymous, CSS-sprite-only handle: it has no text/ARIA/IMG child, just a rendered
  // background image. A visual agent must be able to find it in the tree and drag it.
  (function () {
    var handle = document.getElementById('visual-handle');
    var pressed = false, origin = 0, base = 0;
    handle.addEventListener('pointerdown', function (e) {
      pressed = true; origin = e.clientX; base = parseFloat(handle.style.left) || 0;
      try { handle.setPointerCapture(e.pointerId); } catch (err) {}
    });
    window.addEventListener('pointermove', function (e) {
      if (!pressed) return;
      var next = Math.max(0, Math.min(300, base + e.clientX - origin));
      handle.style.left = next + 'px';
      handle.setAttribute('data-offset', String(Math.round(next)));
    });
    window.addEventListener('pointerup', function () { pressed = false; });
  })();

  // #panbox 只在**中键/右键**按下时平移 —— 画布类应用的常见绑定（左键留给框选）。
  // 它是 drag.button 的阳性对照：左键拖它必须纹丝不动，否则"键选对了"无从证明。
  (function () {
    var el = document.getElementById('panbox'), ref = null, btn = null;
    el.addEventListener('pointerdown', function (e) {
      if (e.button !== 1 && e.button !== 2) return;
      btn = e.button; ref = { x: e.clientX, y: e.clientY };
      window.__log.panDown.push([e.button, e.clientX, e.clientY]);
      try { el.setPointerCapture(e.pointerId); } catch (err) {}
    });
    window.addEventListener('pointermove', function (e) {
      if (ref === null || btn === null || e.buttons === 0) return;
      el.style.transform = 'translate(' + (e.clientX - ref.x) + 'px,' + (e.clientY - ref.y) + 'px)';
    });
    window.addEventListener('pointerup', function (e) {
      if (btn === null) return;
      window.__log.panUp.push([e.button]);
      ref = null; btn = null;
    });
  })();

  window.addEventListener('keydown', function (e) {
    window.__log.keys.push([e.key, e.code, !!(e.metaKey || e.ctrlKey), e.shiftKey]);
    if (e.key === 'Delete') { var v = document.getElementById('victim'); if (v) v.remove(); }
    if (e.key === 'Escape') { document.getElementById('keylog').textContent = 'ESCAPED'; }
  });
  window.__mwArm = function () {
    var m = document.getElementById('mwmask');
    m.style.display = 'block';
    setTimeout(function () { m.style.display = 'none'; }, 200);
  };
</script>
</body></html>`;

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((_req, res) => {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end(INTERACT_PAGE);
    });
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function waitForPort(port, timeoutMs) {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    function once() {
      const s = net.connect(port, WS_HOST);
      s.once("connect", () => { s.destroy(); resolve(); });
      s.once("error", () => {
        s.destroy();
        if (Date.now() - t0 > timeoutMs) return reject(new Error("timeout waiting port " + port));
        setTimeout(once, 250);
      });
    }
    once();
  });
}

let PASS = 0, FAIL = 0;
const check = (name, cond, detail) => { cond ? PASS++ : FAIL++; console.log(`  ${cond ? "PASS" : "FAIL"} | ${name}${detail !== undefined ? " — " + detail : ""}`); };
const note = (text) => console.log(`  NOTE | ${text}`);

async function main() {
  const server = await startServer();
  const HOST = `http://127.0.0.1:${server.address().port}`;

  // 等端口真的空闲，而不是“探一次没通就当空闲”：上一个 Electron 还在退出
  // 途中时，一次性探测就是抽签（会假性报“port busy”然后 exit 3）。
  if (!(await harness.waitPortFree(WS_PORT, 15000))) {
    console.error("!! port " + WS_PORT + " 一直被占用 —— 换一个 AI_BROWSER_PORT，或先杀掉占用它的进程");
    process.exit(3);
  }

  const electronPath = require("electron");
  console.log("spawn electron @", electronPath, "port", WS_PORT);
  const guard = require("./_spawn_guard.cjs");
  const childEnv = { ...process.env, ...windowEnv('interact'), AI_BROWSER_PORT: String(WS_PORT) };
  // ELECTRON_RUN_AS_NODE 会让 Electron 以纯 Node 模式启动 —— 不起窗口、不监听 WS。
  delete childEnv.ELECTRON_RUN_AS_NODE;
  // 默认独立 profile：~/.ai-browser 是用户的真实 profile（带登录态），测试不该碰。
  if (!childEnv.AI_BROWSER_USER_DATA) {
    childEnv.AI_BROWSER_USER_DATA = require('node:path').join(require('node:os').tmpdir(), `ai-browser-e2e-${WS_PORT}`);
  }
  const child = spawn(electronPath, ["."], { cwd: ROOT, stdio: "ignore", detached: true, env: childEnv });
  guard.track(child);
  await waitForPort(WS_PORT, 30000);

  const b = new Browser(WS_PORT);
  await b.ready();
  await harness.assertIdentity(b, child, "interact");

  const ev = async (js, tab) => {
    const r = await b.call("ui.evaluate", { js, tab });
    return r && r.result !== undefined ? r.result.value : undefined;
  };
  const rectOf = async (domId, tab) => JSON.parse(
    (await ev(`(function(){var e=document.getElementById(${JSON.stringify(domId)});
      if(!e)return 'null';var r=e.getBoundingClientRect();
      return JSON.stringify([Math.round(r.left),Math.round(r.top)]);})()`, tab)) || "null"
  );
  const logOf = async (tab) => JSON.parse((await ev("JSON.stringify(window.__log)", tab)) || "{}");

  const tab = (await b.call("ui.new_tab", { url: HOST + "/" })).result.tab;
  await sleep(5000); // Windows: drag-drop fixture needs more time to load before its ids enter the tree
  // get_tree 负责写入 data-ai-id —— 没有它 ui.act 找不到元素。
  await b.call("ui.get_tree", { tab });
  const aiId = async (domId) => ev(
    `(function(){var e=document.getElementById(${JSON.stringify(domId)});return e?e.getAttribute('data-ai-id'):null;})()`,
    tab
  );

  const boxId = await aiId("dragbox");
  const dropId = await aiId("dropzone");
  const coveredId = await aiId("covered");
  const victimId = await aiId("victim");
  const visualHandleId = await aiId("visual-handle");
  const pressFieldId = await aiId("pressfield");
  const termSurfId = await aiId("termsurf");
  const atId = await aiId("atbtn");
  const mwId = await aiId("mwbtn");
  const mwModalId = await aiId("mwmodalbtn");
  console.log("fixture ids:", JSON.stringify({ boxId, dropId, coveredId, victimId, visualHandleId, pressFieldId, termSurfId, atId, mwId, mwModalId }));
  if (!boxId || !dropId || !coveredId || !victimId || !visualHandleId || !pressFieldId || !termSurfId || !atId || !mwId || !mwModalId) {
    console.error("!! fixture 元素未全部进入语义树，无法继续（窗口尺寸 / 语义剪枝可能变了）");
    guard.killAll();
    process.exit(1);
  }

  // ---- D. 受信拖拽 --------------------------------------------------------
  console.log("\n[D 受信拖拽]");

  let before = await rectOf("dragbox", tab);
  let r = (await b.call("ui.act", { action: "drag", target: boxId, tab, params: { dx: 120, dy: 60 } })).result;
  await sleep(400);
  let after = await rectOf("dragbox", tab);
  const moved = [after[0] - before[0], after[1] - before[1]];
  check("D-01 drag dx/dy 位移精确（不多不少）",
    moved[0] === 120 && moved[1] === 60, `请求(120,60) 实得(${moved[0]},${moved[1]})`);
  check("D-02 结果标注 dragged_via=cdp-drag 且起点命中目标",
    r && r.dragged_via === "cdp-drag" && r.start_hit_target === true,
    JSON.stringify({ via: r && r.dragged_via, hit: r && r.start_hit_target }));
  const lg = await logOf(tab);
  check("D-03 页面收到完整的按下→移动→松开手势",
    lg.down.length === 1 && lg.move.length >= 5 && lg.up.length === 1,
    `down=${lg.down.length} move=${lg.move.length} up=${lg.up.length}`);
  note("D-03 意义：合成 PointerEvent 无法替代真实受信鼠标序列（采用 Pointer Capture 的框架不动）");

  r = (await b.call("ui.act", { action: "drag", target: boxId, tab, params: { dx: 10, dy: 0, hold: ["Shift"] } })).result;
  check("D-04 drag hold:['Shift'] 仍正常完成（修饰键在位）",
    r && r.success === true, JSON.stringify(r && r.error));

  r = (await b.call("ui.act", { action: "drag", target: boxId, tab, params: { to_target: dropId, to_anchor: "center" } })).result;
  await sleep(400);
  const dropped = await ev(`document.getElementById('dropzone').textContent`, tab);
  check("D-05 drag to_target 落到目标元素上（drop 处理器触发）",
    dropped === "DROPPED", `dropzone 文本=${JSON.stringify(dropped)}`);
  check("D-06 结果里给出实际落点与落点上的元素",
    !!(r && r.drag_to && r.to_at !== undefined), JSON.stringify({ to: r && r.drag_to, to_at: r && r.to_at }));

  // D-07 连接点解析必须"可命中"才算数。先把容器放回空位：上一条 to_target 用例
  // 已经把它拖到落点区上，而落点区后加入 DOM、会盖住它 —— 那时它的连接点确实
  // 不可命中（自证检查会如实降级为 edge）。这里是测"连接点本身"，要先排除干扰。
  await ev("(function(){document.getElementById('dragbox').style.transform='';return true;})()", tab);
  await sleep(200);
  r = (await b.call("ui.act", { action: "drag", target: boxId, tab, params: { to_target: dropId, from_anchor: "right" } })).result;
  check("D-07 from_anchor:'right' 解析到真实连接点（可命中的才算）",
    !!(r && r.drag_from && r.drag_from.via === "handle"),
    JSON.stringify(r && r.drag_from));

  // 抓错元素：中心被覆盖 → 必须显式警告，而不是静默"成功但没动"
  before = await rectOf("covered", tab);
  r = (await b.call("ui.act", { action: "drag", target: coveredId, tab, params: { dx: 40, dy: 0 } })).result;
  await sleep(400);
  after = await rectOf("covered", tab);
  check("D-08 起点落在别的元素上时 start_hit_target=false 且带 warning",
    !!(r && r.start_hit_target === false && r.warning),
    JSON.stringify({ hit: r && r.start_hit_target, at: r && r.from_at_id, warn: r && r.warning }));
  check("D-09 该情形下元素确实没有移动（警告不是多余的）",
    after[0] === before[0] && after[1] === before[1], `${JSON.stringify(before)} -> ${JSON.stringify(after)}`);

  // 同上，但用 from_offset 把起点挪到没被盖住的地方 → 正常
  r = (await b.call("ui.act", { action: "drag", target: coveredId, tab, params: { dx: 40, dy: 0, from_offset: { x: -60, y: -30 } } })).result;
  await sleep(400);
  after = await rectOf("covered", tab);
  check("D-10 from_offset 可把起点挪开遮挡，拖拽恢复正常",
    !!(r && r.start_hit_target === true) && after[0] - before[0] === 40,
    `hit=${r && r.start_hit_target} dx=${after[0] - before[0]}`);

  before = await rectOf("dragbox", tab);
  r = (await b.call("ui.act", { action: "drag", target: boxId, tab, params: { dx: 4000, dy: 0 } })).result;
  await sleep(300);
  after = await rectOf("dragbox", tab);
  check("D-11 落点超出视口时报错而不是静默拖出去",
    !!(r && r.success === false && /outside the viewport/.test(r.error || "")), JSON.stringify(r && r.error));
  check("D-12 上述失败下元素未被移动",
    after[0] === before[0] && after[1] === before[1], `${JSON.stringify(before)} -> ${JSON.stringify(after)}`);

  r = (await b.call("ui.act", { action: "drag", target: boxId, tab, params: {} })).result;
  check("D-13 未给 to / to_target / dx,dy 时报错并说明怎么用",
    !!(r && r.success === false && /to_target|dx,dy/.test(r.error || "")), JSON.stringify(r && r.error));

  // D-14 绝对坐标落点。先把容器放回空位：前面的 to_target 用例已经把它拖到落点区
  // 上方，而落点区是后加入 DOM 的、会盖住它 —— 那时它的中心已经不归自己了
  // （这正是 D-08 要证明的现象，但会污染这一条）。
  await ev("(function(){document.getElementById('dragbox').style.transform='';return true;})()", tab);
  await sleep(200);
  const b0 = await rectOf("dragbox", tab);
  r = (await b.call("ui.act", { action: "drag", target: boxId, tab, params: { to_x: 400, to_y: 520 } })).result;
  await sleep(400);
  const pt = await rectOf("dragbox", tab);
  // 指针从容器中心走到 (400,520)，容器按同一位移平移 —— 断言这个位移，而不是断言落点坐标。
  const want = [b0[0] + (400 - (b0[0] + 90)), b0[1] + (520 - (b0[1] + 60))];
  check("D-14 drag 支持绝对坐标落点 to_x/to_y",
    !!(r && r.success === true) && Math.abs(pt[0] - want[0]) <= 1 && Math.abs(pt[1] - want[1]) <= 1,
    `起点 ${JSON.stringify(b0)} 落点 ${JSON.stringify(pt)} 期望 ${JSON.stringify(want)} act=${JSON.stringify(r)}`);

  // D-15 显式起点坐标：空白处起拖（平移画布 / 框选）不需要任何可寻址元素
  const lgBefore = await logOf(tab);
  r = (await b.call("ui.act", { action: "drag", tab, params: { from: { x: 900, y: 600 }, dx: 60, dy: 40 } })).result;
  await sleep(300);
  const lgAfter = await logOf(tab);
  const newDowns = (lgAfter.anyDown || []).length - (lgBefore.anyDown || []).length;
  check("D-15 显式起点坐标可在空白处起拖（无需 target 元素）",
    !!(r && r.success === true && r.drag_from && r.drag_from.via === "explicit") && newDowns === 1,
    JSON.stringify({ act: r && { ok: r.success, from: r.drag_from }, newDowns }));
  // D-16 不可命中的"连接点"（pointer-events:none / opacity:0 的装饰）不得被当成连接点。
  // 这是实测踩到的坑：真实画布上 handle 全是 pe:none + op:0，按下去命中的其实是
  // 节点本体，应用据此判定为"拖节点"而非"连线"；若还报 via:'handle'，调用方会
  // 一直以为自己连对了地方。#dropzone 里就放了这么一个假连接点。
  r = (await b.call("ui.act", { action: "drag", target: dropId, tab, params: { dx: 5, dy: 0, from_anchor: "right" } })).result;
  check("D-16 不可命中的装饰性 handle 不被误报为连接点（如实降级为 edge）",
    !!(r && r.drag_from && r.drag_from.via === "edge"),
    JSON.stringify(r && r.drag_from));

  // D-17..D-20 拖拽按键。画布类应用常把"平移"绑在中键/右键上（左键留给框选），
  // 只支持左键的拖拽在真实画布上就只剩"框选"一种结果。阳性对照是 #panbox：
  // 它只认中键/右键，左键拖它必须不动。
  const panId = await aiId("panbox");
  const resetPan = () => ev("(function(){document.getElementById('panbox').style.transform='';return true;})()", tab);

  const pan0 = await rectOf("panbox", tab);
  const lgP0 = await logOf(tab);
  r = (await b.call("ui.act", { action: "drag", target: panId, tab, params: { dx: 60, dy: 20, button: "middle" } })).result;
  await sleep(400);
  let lgP = await logOf(tab);
  const pan1 = await rectOf("panbox", tab);
  check("D-17 drag button:'middle' 派发的是中键（页面收到 button===1）",
    !!(r && r.success === true && r.button === "middle") &&
      (lgP.panDown || []).length - (lgP0.panDown || []).length === 1 &&
      lgP.panDown[lgP.panDown.length - 1][0] === 1,
    JSON.stringify({ actButton: r && r.button, got: lgP.panDown[lgP.panDown.length - 1] }));
  check("D-18 中键拖拽真的平移了只认中键的容器，且位移精确",
    pan1[0] - pan0[0] === 60 && pan1[1] - pan0[1] === 20,
    `${JSON.stringify(pan0)} -> ${JSON.stringify(pan1)} 期望 (+60,+20)`);

  // D-19 对照组：同一个容器换左键拖，必须纹丝不动。
  // 没有这一条，D-17/D-18 就不能排除"容器其实对任何键都平移"。
  await resetPan();
  await sleep(200);
  const panA = await rectOf("panbox", tab);
  r = (await b.call("ui.act", { action: "drag", target: panId, tab, params: { dx: 60, dy: 20 } })).result;
  await sleep(400);
  const panB = await rectOf("panbox", tab);
  check("D-19 对照：同一容器用左键拖纹丝不动（默认不误发中键）",
    !!(r && r.success === true) && panB[0] === panA[0] && panB[1] === panA[1],
    `${JSON.stringify(panA)} -> ${JSON.stringify(panB)}（应不变）`);

  await resetPan();
  await sleep(200);
  const panC = await rectOf("panbox", tab);
  const lgP2 = await logOf(tab);
  r = (await b.call("ui.act", { action: "drag", target: panId, tab, params: { dx: 30, dy: 10, button: "right" } })).result;
  await sleep(400);
  lgP = await logOf(tab);
  const panD = await rectOf("panbox", tab);
  check("D-20 drag button:'right' 派发的是右键（页面收到 button===2）并生效",
    !!(r && r.success === true && r.button === "right") &&
      (lgP.panDown || []).length - (lgP2.panDown || []).length === 1 &&
      lgP.panDown[lgP.panDown.length - 1][0] === 2 &&
      panD[0] - panC[0] === 30 && panD[1] - panC[1] === 10,
    JSON.stringify({ actButton: r && r.button, got: lgP.panDown[lgP.panDown.length - 1], move: [panD[0] - panC[0], panD[1] - panC[1]] }));
  note("D-17..D-20 意义：真实画布上「中键/右键拖=平移、左键拖=框选」，没有按键就无法驱动平移");

  // ---- D-21..D-23 匿名 CSS sprite 手柄 + 真实视觉坐标拖动 ----------------
  const visualTree = (await b.call("ui.get_tree", { tab })).result;
  const visualNodes = [];
  (function walk(n) { if (!n) return; visualNodes.push(n); for (const c of n.children || []) walk(c); })(visualTree.tree || visualTree);
  const visualNode = visualNodes.find((n) => n.id === visualHandleId);
  check("D-21 只有 CSS background sprite、没有文本/ARIA 的匿名手柄进入语义树",
    !!visualNode && (visualNode.actions || []).includes("click"), JSON.stringify(visualNode && { role: visualNode.role, label: visualNode.label, actions: visualNode.actions }));
  const visualRect = JSON.parse(await ev(
    "(function(){var r=document.getElementById('visual-handle').getBoundingClientRect();return JSON.stringify({x:r.x,y:r.y,w:r.width,h:r.height});})()", tab
  ));
  r = (await b.call("ui.act", {
    action: "drag", target: visualHandleId, tab,
    params: { from: { x: visualRect.x + visualRect.w / 2, y: visualRect.y + visualRect.h / 2 }, dx: 180, dy: 0 }
  })).result;
  await sleep(250);
  const visualOffset = Number(await ev("document.getElementById('visual-handle').getAttribute('data-offset')", tab));
  check("D-22 从视觉手柄中心发出真实 CDP 拖动，匿名控件业务状态精确改变",
    !!(r && r.success === true && r.dragged_via === "cdp-drag") && visualOffset === 180,
    JSON.stringify({ action: r && { success: r.success, from: r.drag_from, to: r.drag_to }, visualOffset }));
  check("D-23 拖动起点命中语义目标，没有抓到遮挡元素",
    !!(r && r.start_hit_target === true), JSON.stringify({ start_hit_target: r && r.start_hit_target, from_at_id: r && r.from_at_id }));

  // ---- W. 受信滚轮（画布缩放/平移的唯一通路）-----------------------------
  console.log("\n[W 受信滚轮]");
  const wheelsOf = async () => (await logOf(tab)).wheels || [];

  const w0 = await wheelsOf();
  let wr = (await b.call("ui.act", { action: "wheel", tab, params: { dy: -300, at: { x: 640, y: 368 } } })).result;
  await sleep(300);
  const w1 = await wheelsOf();
  check("W-01 wheel 真实把 wheel 事件送达页面（deltaY 正确）",
    !!(wr && wr.success === true) && w1.length - w0.length >= 1 && w1[w1.length - 1][0] === -300,
    JSON.stringify({ act: wr && wr.delta, got: w1[w1.length - 1] }));

  wr = (await b.call("ui.act", { action: "wheel", tab, params: { dy: -200, at: { x: 640, y: 368 }, hold: ["Control"] } })).result;
  await sleep(300);
  const w2 = await wheelsOf();
  check("W-02 wheel 的 hold:['Control'] 传到了页面（ctrlKey=true，画布缩放就靠它）",
    !!(wr && wr.success === true) && w2[w2.length - 1][1] === true, JSON.stringify(w2[w2.length - 1]));

  wr = (await b.call("ui.act", { action: "wheel", tab, params: {} })).result;
  check("W-03 wheel 未给 dx/dy 时报错并说明怎么用",
    !!(wr && wr.success === false && /need dx or dy/.test(wr.error || "")), JSON.stringify(wr && wr.error));
  note("W-03 意义：ui.scroll 对画布类应用完全无效（它只做 window.scrollBy），wheel 才是缩放/平移的通路");

  // ---- K. 受信按键 --------------------------------------------------------
  console.log("\n[K 受信按键]");

  const k1 = (await b.call("ui.act", { action: "press", target: victimId, tab, params: { key: "Delete" } })).result;
  await sleep(500);
  const victimGone = await ev("document.getElementById('victim') === null", tab);
  check("K-01 press Delete 真实触发页面 keydown 并改变了 DOM",
    !!(k1 && k1.success === true) && victimGone === true,
    JSON.stringify({ pressed: k1 && k1.pressed, gone: victimGone }));

  const k2 = (await b.call("ui.act", { action: "press", tab, params: { key: "Escape" } })).result;
  await sleep(300);
  const escText = await ev("document.getElementById('keylog').textContent", tab);
  check("K-02 无 target 时按键发给当前焦点（Escape 被页面收到）",
    !!(k2 && k2.success === true) && escText === "ESCAPED", JSON.stringify(escText));

  const k3 = (await b.call("ui.act", { action: "press", target: pressFieldId, tab, params: { keys: ["a", "b", "c"] } })).result;
  await sleep(300);
  const k3val = await ev("document.getElementById('pressfield').value", tab);
  check("K-03 press keys 序列按顺序全部送达，并且真的写进了输入框",
    !!(k3 && k3.success === true) && JSON.stringify(k3.pressed) === JSON.stringify(["a", "b", "c"]) && k3val === "abc",
    JSON.stringify({ pressed: k3 && k3.pressed, value: k3val }));

  const k3b = (await b.call("ui.act", { action: "press", target: pressFieldId, tab, params: { keys: ["H", "i", "!", " ", "1"] } })).result;
  await sleep(300);
  const k3bval = await ev("document.getElementById('pressfield').value", tab);
  check("K-03b 大写字母/符号/空格/数字也产生真实字符（Shift 位正确时不丢字符）",
    !!(k3b && k3b.success === true) && k3bval === "abcHi! 1",
    JSON.stringify({ pressed: k3b && k3b.pressed, value: k3bval }));

  const k4 = (await b.call("ui.act", { action: "press", tab, params: { key: "Meta+a" } })).result;
  await sleep(300);
  const lg4 = await logOf(tab);
  const lastKey = (lg4.keys || [])[lg4.keys.length - 1] || [];
  check("K-04 组合键 Meta+a 的修饰位真的传到页面（metaKey=true）",
    !!(k4 && k4.success === true) && lastKey[0] === "a" && lastKey[2] === true, JSON.stringify(lastKey));

  const k5 = (await b.call("ui.act", { action: "press", tab, params: { key: "NoSuchKey" } })).result;
  check("K-05 不认识的键名明确报错，而不是发一个错键",
    !!(k5 && k5.success === false && /unsupported key/.test(k5.error || "")), JSON.stringify(k5 && k5.error));

  // 可聚焦文本表面（字符网格终端）：语义树里是一个节点，不是 2000 个字符碎片
  const treeK = (await b.call("ui.get_tree", { tab })).result;
  const flatK = [];
  (function walk(n) { flatK.push(n); for (const c of n.children || []) walk(c); })(treeK.tree || treeK);
  const termNode = flatK.find((n) => n.id === termSurfId);
  check("K-06 可聚焦字符网格终端在语义树里聚合成单个 role=text 节点（label 预览 + value + focus）",
    !!termNode && termNode.role === "text" && (termNode.actions || []).includes("focus")
      && String(termNode.label || "").includes("ls -la") && String(termNode.value || "").includes("total 42")
      && !termNode.children,
    JSON.stringify(termNode && { role: termNode.role, label: termNode.label, value: termNode.value, actions: termNode.actions, children: (termNode.children || []).length }));

  const k7 = (await b.call("ui.act", { action: "press", target: termSurfId, tab, params: { keys: ["x", "y", "1"] } })).result;
  await sleep(300);
  const kp = (await logOf(tab)).kp || [];
  check("K-07 对着终端表面按可打印键会触发页面 keypress（终端式控件据此读字符）",
    !!(k7 && k7.success === true) && JSON.stringify(kp) === JSON.stringify(["x", "y", "1"]),
    JSON.stringify({ pressed: k7 && k7.pressed, keypress: kp }));

  const k8 = (await b.call("ui.act", { action: "type", target: termSurfId, tab, params: { text: "abc" } })).result;
  check("K-08 type 落在文本表面被明确拒绝并给出 press 出路（不是一句无信息的 Not a text input）",
    !!k8 && k8.success === false && /not editable/i.test(k8.error || "")
      && /press/i.test((k8.error || "") + " " + (k8.hint || "")) && /keys/i.test((k8.error || "") + " " + (k8.hint || "")),
    JSON.stringify(k8 && { success: k8.success, error: k8.error, hint: k8.hint }));

  // ---- S2 文本表面 value 规范化（DSM 同构网格）----------------------------
  const padId = await aiId("padterm");
  const padNode = flatK.find((n) => n.id === padId);
  const padExpected = PAD_LINES.join("\n");
  check("K-06b 带大量 NBSP 空行的终端网格在树里直接给出 169 字有效输出 value，无前导空行、无截断",
    !!(padNode && padNode.role === "text" && padNode.value === padExpected
      && padNode.value.length === 169 && !padNode.value_truncated && !padNode.value.includes("\u00a0")),
    JSON.stringify(padNode && { id: padNode.id, len: String(padNode.value || "").length, head: String(padNode.value || "").slice(0, 40), truncated: padNode.value_truncated }));

  const gvPad = (await b.call("ui.act", { action: "get_value", target: padId, tab })).result;
  const gvPadPage = (await b.call("ui.act", { action: "get_value", target: padId, tab, params: { offset: 0, limit: 60 } })).result;
  const gvPadTail = (await b.call("ui.act", { action: "get_value", target: padId, tab, params: { offset: 60, limit: 200 } })).result;
  check("K-06c get_value 与树 value 一致；分页按规范化长度（169），两页拼接等于全文",
    !!(gvPad && gvPad.success === true && gvPad.value === padExpected && gvPad.value_full_length === 169
      && gvPadPage && gvPadPage.value === padExpected.slice(0, 60)
      && gvPadPage.value_full_length === 169 && gvPadPage.next_offset === 60
      && gvPadTail && gvPadTail.value === padExpected.slice(60)
      && gvPadPage.value + gvPadTail.value === padExpected),
    JSON.stringify({ gvLen: gvPad && String(gvPad.value || "").length, full: gvPad && gvPad.value_full_length, page: gvPadPage && { len: gvPadPage.returned_length, next: gvPadPage.next_offset } }));

  const gvInput = (await b.call("ui.act", { action: "get_value", target: pressFieldId, tab })).result;
  check("K-06d 对照：普通输入框的 get_value 不做文本表面规范化（值原样）",
    !!(gvInput && gvInput.success === true && gvInput.value === "abcHi! 1"),
    JSON.stringify(gvInput && gvInput.value));

  // ---- S3 动作回执 observed_text -------------------------------------------
  const echoId = await aiId("echoterm");
  const k9 = (await b.call("ui.act", { action: "press", target: echoId, tab, params: { keys: ["l", "s", "Enter"] } })).result;
  await sleep(200);
  check("K-09 对文本表面 press 的回执直接带 observed_text（预览最新输出 OUT: LS），无需紧跟 get_tree/get_value",
    !!(k9 && k9.success === true && k9.observed_text
      && k9.observed_text.target === echoId
      && String(k9.observed_text.preview || "").includes("OUT: LS")
      && k9.observed_text.length === 22 && k9.observed_text.truncated === false),
    JSON.stringify(k9 && { success: k9.success, observed_text: k9.observed_text, pressed: k9.pressed }));

  // ---- S1 坐标点击（无 target 的 click.at + 同点 drag 点击语义）-----------
  console.log("\n[S1 坐标点击]");
  const atRect = await ev("(function(){var r=document.getElementById('atbtn').getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};})()", tab);
  const cAt1 = (await b.call("ui.act", { action: "click", tab, params: { at: atRect } })).result;
  await sleep(200);
  const cAtClicks1 = await ev("window.__log.atClicks", tab);
  check("C-AT-01 无 target 的 click.at 走 CDP 受信点击并真实触发页面 click，回执带 hit_test",
    !!(cAt1 && cAt1.success === true && cAt1.clicked_via === "cdp-click" && cAt1.hit_test
      && cAt1.hit_test.status === "reachable" && cAt1.hit_test.hit && cAt1.hit_test.hit.data_ai_id
      && cAtClicks1 === 1),
    JSON.stringify({ res: cAt1, clicks: cAtClicks1 }));

  const cAt2 = (await b.call("ui.act", { action: "drag", tab, params: { from: atRect, to: atRect } })).result;
  await sleep(200);
  const cAtClicks2 = await ev("window.__log.atClicks", tab);
  check("C-DRAG-SAME-01 同点 drag 短路为点击语义（steps<=2、click_semantics=true、真实触发 click）",
    !!(cAt2 && cAt2.success === true && cAt2.click_semantics === true
      && Number(cAt2.steps) <= 2 && cAtClicks2 === 2),
    JSON.stringify({ res: cAt2, clicks: cAtClicks2 }));

  // ---- S4 紧凑树仍可据 ref 操作 --------------------------------------------
  console.log("\n[S4 紧凑树]");
  const cpRes = (await b.call("ui.get_tree", { tab, compact: true })).result;
  const cpFlat = [];
  (function walk(n) { if (!n) return; cpFlat.push(n); for (const c of n.children || []) walk(c); })(cpRes && cpRes.tree);
  const cpHasLayout = cpFlat.some((n) => "attributes" in n || "states" in n || "bounds" in n);
  const cpAtNode = cpFlat.find((n) => n.id === atId);
  const beforeCp = await ev("window.__log.atClicks", tab);
  const cpClick = (await b.call("ui.act", { action: "click", target: atId, tab })).result;
  await sleep(200);
  const afterCp = await ev("window.__log.atClicks", tab);
  check("C-CP-01 compact 树省略 attributes/states/bounds，保留节点且可据 ref 点击",
    !cpHasLayout && !!cpAtNode && String(cpAtNode.label || "").includes("AT-CLICK")
      && !!(cpClick && cpClick.success === true) && afterCp === beforeCp + 1,
    JSON.stringify({ cpHasLayout, node: cpAtNode, click: cpClick, beforeCp, afterCp }));

  // ---- S5 瞬时加载遮罩有界等待 ---------------------------------------------
  console.log("\n[S5 瞬时遮罩有界等待]");
  await ev("window.__mwArm()", tab);
  const mwT0 = Date.now();
  const mwRes = (await b.call("ui.act", { action: "click", target: mwId, tab })).result;
  const mwElapsed = Date.now() - mwT0;
  await sleep(120);
  const mwClicks = await ev("window.__log.mwClicks", tab);
  check("MW-E2E-1 .loading-spinner 约 200ms 后消失：单次 click 调用有界等待后成功且只触发一次",
    !!(mwRes && mwRes.success === true && Number(mwRes.actionability_wait_ms) >= 120
      && mwElapsed >= 180 && mwElapsed < 1200 && mwClicks === 1),
    JSON.stringify({ res: mwRes, elapsed: mwElapsed, clicks: mwClicks }));

  const mwModalT0 = Date.now();
  const mwModalRes = (await b.call("ui.act", { action: "click", target: mwModalId, tab })).result;
  const mwModalElapsed = Date.now() - mwModalT0;
  const mwModalClicks = await ev("window.__log.mwModalClicks", tab);
  check("MW-E2E-2 永久 .modal-overlay：立即 click_blocked、不等待、不穿透",
    !!(mwModalRes && mwModalRes.success === false && mwModalRes.click_outcome === "blocked"
      && /click_blocked/.test(String(mwModalRes.error || ""))
      && mwModalRes.actionability_wait_ms === undefined
      && mwModalElapsed < 600 && mwModalClicks === 0),
    JSON.stringify({ res: mwModalRes, elapsed: mwModalElapsed, clicks: mwModalClicks }));

  // ---- A. 语义树里的动作可发现性 ------------------------------------------
  console.log("\n[A 动作可发现性]");
  const tree2 = (await b.call("ui.get_tree", { tab })).result;
  const flat2 = [];
  (function walk(n) { flat2.push(n); for (const c of n.children || []) walk(c); })(tree2.tree || tree2);
  const byId = (id) => flat2.find((n) => n.id === id);
  const boxNode = byId(boxId);
  check("A-01 可拖容器在语义树里自述 drag 动作（agent 不必靠试）",
    !!(boxNode && (boxNode.actions || []).includes("drag")), JSON.stringify(boxNode && boxNode.actions));
  check("A-02 可拖容器同时自述 click（按下松开即点选）",
    !!(boxNode && (boxNode.actions || []).includes("click")), JSON.stringify(boxNode && boxNode.actions));
  const dzNode = byId(dropId);
  check("A-03 对照：不可拖的容器不会被标记 drag（否则 A-01 没有信息量）",
    !(dzNode && (dzNode.actions || []).includes("drag")), JSON.stringify(dzNode && dzNode.actions));

  // ---- S6 截图默认字节预算（真实 Electron 大图）----------------------------
  console.log("\n[S6 截图默认字节预算]");
  await ev(`(function(){var c=document.createElement('canvas');c.width=window.innerWidth;c.height=window.innerHeight;` +
    `c.style.cssText='position:fixed;left:0;top:0;z-index:99999;width:100vw;height:100vh';document.body.appendChild(c);` +
    `var ctx=c.getContext('2d');var im=ctx.createImageData(c.width,c.height);var s=123456789;` +
    `for(var i=0;i<im.data.length;i+=4){s=(s*1664525+1013904223)>>>0;im.data[i]=128+((s>>>8)%41)-20;` +
    `s=(s*1664525+1013904223)>>>0;im.data[i+1]=128+((s>>>8)%41)-20;` +
    `s=(s*1664525+1013904223)>>>0;im.data[i+2]=128+((s>>>8)%41)-20;im.data[i+3]=255;}` +
    `ctx.putImageData(im,0,0);return 'ok';})()`, tab);
  await sleep(300); // 让合成器把刚画完的 canvas 提交到 surface 帧再截图
  const shotDefault = (await b.call("ui.screenshot", { tab })).result;
  const defBytes = shotDefault && shotDefault.bytes;
  const defDataLen = shotDefault && shotDefault.data ? Buffer.from(shotDefault.data, "base64").length : -1;
  check("S6-E2E-1 真实大图默认截图自动转 JPEG、bytes≤1MiB 且 data 长度一致",
    !!(shotDefault && shotDefault.ok === true && shotDefault.format === "jpeg"
      && shotDefault.auto_format === "jpeg" && defBytes <= 1024 * 1024
      && defDataLen === defBytes && defBytes > 50 * 1024),
    JSON.stringify({ ok: shotDefault && shotDefault.ok, format: shotDefault && shotDefault.format, bytes: defBytes, dataLen: defDataLen }));

  const shotPng = (await b.call("ui.screenshot", { tab, format: "png" })).result;
  const pngBytes = shotPng && shotPng.bytes;
  const pngDataLen = shotPng && shotPng.data ? Buffer.from(shotPng.data, "base64").length : -1;
  check("S6-E2E-2 显式 format:'png' 大图不自动转换（>1MiB 且 format=png）",
    !!(shotPng && shotPng.ok === true && shotPng.format === "png"
      && shotPng.auto_format === undefined && pngBytes > 1024 * 1024 && pngDataLen === pngBytes),
    JSON.stringify({ ok: shotPng && shotPng.ok, format: shotPng && shotPng.format, auto: shotPng && shotPng.auto_format, bytes: pngBytes }));

  console.log(`\n==== interact PASS=${PASS} FAIL=${FAIL} ====`);
  b.close();
  guard.killAll();
  server.close();
  process.exit(FAIL > 0 ? 1 : 0);
}

const globalTimer = setTimeout(() => {
  console.error("INTERACT E2E TIMEOUT");
  try { require("./_spawn_guard.cjs").killAll(); } catch { /* ignore */ }
  process.exit(1);
}, GLOBAL_TIMEOUT_MS);
globalTimer.unref();

main().catch((e) => {
  console.error("interact e2e error:", e && e.message);
  try { require("./_spawn_guard.cjs").killAll(); } catch { /* ignore */ }
  process.exit(1);
});
