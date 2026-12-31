// preload/captcha_scan.cjs — CAPTCHA 正证据扫描（PLAN-v2 R4/P4）
// 只认真实可见的显式命名根 / 挑战结构 / alt 显式图片；泛词不触发。
// 一个逻辑挑战只留最外层根一条；可见性判据由 visibility.cjs 单点提供。
var visibility = require("./visibility.cjs");

function scanCaptcha() {
  // 正证据（PLAN-v2 R4/P4）：
  //   1) 已知厂商/显式命名根节点（captcha/geetest/yidun/JDJRV/jigsaw），且真实可见有面积；
  //   2) 挑战结构：可见画布/拼图（canvas/img）+ 可见 role=slider / input[type=range]
  //      同处一个有界容器；
  //   3) alt 显式写着验证码/captcha 的可见图片。
  // `slide` / `drag` / `verify` / `slider` 这类泛词不单独触发（桌面 .drag-region 曾误报）；
  // 一个逻辑挑战只产出最外层根节点一条，不再为嵌套画布重复计数。
  var hits = [];
  function capture(el) {
    try {
      var r = el.getBoundingClientRect();
      if (!r || !(r.width > 0) || !(r.height > 0)) return null;
      return {
        tag: el.tagName,
        cls: String(el.className || "").slice(0, 80),
        id: el.id || "",
        text: String(el.textContent || "").trim().slice(0, 50),
        bounds: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }
      };
    } catch (e) { return null; }
  }
  function alreadyCovered(el) {
    for (var i = 0; i < hits.length; i++) {
      var h = hits[i].el;
      if (h === el || (h.contains && h.contains(el))) return true;
    }
    return false;
  }
  function addRoot(el) {
    if (!el || alreadyCovered(el) || !visibility.isVisible(el)) return;
    var entry = capture(el);
    if (!entry) return;
    hits.push({ el: el, entry: entry });
  }

  var vendorSel =
    '[class*="captcha"],[id*="captcha"],[class*="Captcha"],[id*="Captcha"],[class*="CAPTCHA"],[id*="CAPTCHA"],' +
    '[class*="geetest"],[id*="geetest"],[class*="Geetest"],[id*="Geetest"],[class*="GEETEST"],[id*="GEETEST"],' +
    '[class*="yidun"],[id*="yidun"],[class*="Yidun"],[id*="Yidun"],[class*="YIDUN"],[id*="YIDUN"],' +
    '[class*="JDJRV"],[id*="JDJRV"],[class*="jigsaw"],[id*="jigsaw"],[class*="Jigsaw"],[id*="Jigsaw"]';
  var vendors = document.querySelectorAll(vendorSel);
  for (var vi = 0; vi < vendors.length; vi++) addRoot(vendors[vi]);

  var byAlt = document.querySelectorAll('img[alt*="验证码"],img[alt*="captcha"],img[alt*="Captcha"],img[alt*="CAPTCHA"]');
  for (var ai = 0; ai < byAlt.length; ai++) addRoot(byAlt[ai]);

  // 挑战结构：滑块把手 + 挑战图/画布在同一容器内，且都真实可见。
  var sliders = document.querySelectorAll('[role="slider"],input[type="range"]');
  for (var si = 0; si < sliders.length; si++) {
    var slider = sliders[si];
    if (!visibility.isVisible(slider) || alreadyCovered(slider)) continue;
    var container = slider.parentElement, depth = 0;
    while (container && container !== document.body && container !== document.documentElement && depth++ < 6) {
      var mediaList = [];
      try { mediaList = container.querySelectorAll("canvas,img"); } catch (e) { mediaList = []; }
      var hasChallengeMedia = false;
      for (var mi = 0; mi < mediaList.length; mi++) {
        var media = mediaList[mi];
        if (media === slider || !visibility.isVisible(media)) continue;
        var mr = media.getBoundingClientRect();
        if (mr.width >= 120 && mr.height >= 40) { hasChallengeMedia = true; break; }
      }
      if (hasChallengeMedia) {
        var cr = container.getBoundingClientRect();
        if (cr.width >= 120 && cr.width <= 1920 && cr.height >= 40 && cr.height <= 1200) {
          addRoot(container);
          break;
        }
      }
      container = container.parentElement;
    }
  }

  var out = [];
  for (var hi = 0; hi < hits.length; hi++) out.push(hits[hi].entry);
  return out;
}

module.exports = { scanCaptcha };
