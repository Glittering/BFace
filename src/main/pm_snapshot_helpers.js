// pm_snapshot_helpers.js — PageManager 的快照与截图辅助（S5 从 page_manager.js 拆出）
//
// 方法以 this = PageManager 实例调用（挂在同一个原型上，见 page_manager.js 末尾）。
// 职责：快照 value/diff/LRU 淘汰，以及 screenshot / thumb 的取帧档位与图像编码辅助。
import { nativeImage } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { withDeadline } from '../shared/deadline.js';
import screenshotOpts from '../shared/screenshot_opts.cjs';
import { diffValues, previewOf, safeByteLength, DEFAULT_SNAPSHOT_JS, DIFF_MAX_ENTRIES, evictOldest } from './snapshot_diff.js';
import { flightBegin, flightEnd } from './error_log.js';


class SnapshotHelperMethods {
  _snapshotFrameIdentity(frame) {
    if (!frame || typeof frame !== 'object') return null;
    const frameTreeNodeId = Number(frame.frameTreeNodeId);
    const processId = Number(frame.processId);
    const routingId = Number(frame.routingId);
    const frameToken = frame.frameToken;
    if (!Number.isInteger(frameTreeNodeId) || !Number.isInteger(processId) ||
        !Number.isInteger(routingId) || typeof frameToken !== 'string' || !frameToken) return null;
    return { frameTreeNodeId, processId, routingId, frameToken };
  }

  _snapshotFrameIsCurrent(view, frame) {
    try {
      if (!view || !view.webContents || !frame || frame.detached) return false;
      const root = view.webContents.mainFrame;
      if (frame === root) return true;
      const frames = root && root.framesInSubtree;
      return !!(frames && Array.from(frames).includes(frame));
    } catch (e) {
      return false;
    }
  }

  _snapshotEnvelopeScript(expr) {
    return `(function () {
      try {
        var __value = (${expr});
        var __performance = window.performance;
        var __timeOrigin = Number(__performance && __performance.timeOrigin);
        return {
          __aiSnapshotEnvelope: 1,
          document: {
            url: String(window.location && window.location.href || ''),
            timeOrigin: isFinite(__timeOrigin) ? __timeOrigin : null
          },
          value: __value
        };
      } catch (e) {
        return { __aiSnapshotEnvelope: 1, __error: String(e && e.message || e).slice(0, 300) };
      }
    })()`;
  }

  async _collectSnapshot(js, tabId, frameRef = null, expectedScope = null, identityMismatchError = 'frame-stale') {
    const tid = tabId !== undefined && tabId !== null ? tabId : this.activeTab;
    const view = this._getView(tid);
    if (!view) return { error: 'no-such-tab', tab: tid };
    const root = view.webContents && view.webContents.mainFrame;
    if (!root) return { error: 'no-main-frame', tab: tid };

    let frame = root;
    if (frameRef) {
      try { frame = await this._owningFrame(view, frameRef); }
      catch (e) { return { error: 'frame_not_found: ' + String(e && e.message || e), tab: tid }; }
      if (!frame) return { error: 'frame_not_found: ' + String(frameRef), tab: tid };
    }
    if (!this._snapshotFrameIsCurrent(view, frame)) {
      return { error: frameRef ? 'frame_not_found: ' + String(frameRef) : 'frame-stale', tab: tid };
    }

    const identity = this._snapshotFrameIdentity(frame);
    if (!identity) return { error: 'frame-identity-unavailable', tab: tid };
    if (expectedScope && expectedScope.identity) {
      const keys = ['frameTreeNodeId', 'processId', 'routingId', 'frameToken'];
      const sameExpectedFrame = keys.every((key) => expectedScope.identity[key] === identity[key]);
      if (!sameExpectedFrame) return { error: identityMismatchError, tab: tid };
    }

    const expr = js && String(js).trim() ? String(js) : DEFAULT_SNAPSHOT_JS;
    let envelope;
    try {
      envelope = await frame.executeJavaScript(this._snapshotEnvelopeScript(expr));
    } catch (e) {
      return { error: 'frame-eval-failed: ' + (e && e.message ? e.message : String(e)), tab: tid };
    }
    if (!envelope || envelope.__aiSnapshotEnvelope !== 1) {
      return { error: 'snapshot-envelope-invalid', tab: tid };
    }
    if (envelope.__error) {
      return { error: 'snapshot-expression-threw: ' + envelope.__error, tab: tid };
    }

    const document = envelope.document;
    if (!document || typeof document.timeOrigin !== 'number' ||
        !Number.isFinite(document.timeOrigin)) {
      return { error: 'document-identity-unavailable', tab: tid };
    }
    if (!this._snapshotFrameIsCurrent(view, frame) ||
        JSON.stringify(this._snapshotFrameIdentity(frame)) !== JSON.stringify(identity)) {
      return { error: 'frame-stale', tab: tid };
    }

    return {
      tab: tid,
      value: envelope.value,
      frameScope: {
        frame_ref: frameRef || null,
        identity,
        document: {
          url: typeof document.url === 'string' ? document.url : null,
          timeOrigin: document.timeOrigin,
        },
      },
    };
  }

  async snapshot(params = {}) {
    const tid = params.tab !== undefined && params.tab !== null ? params.tab : this.activeTab;
    const frameRef = params.frame_ref === undefined || params.frame_ref === null
      ? null : String(params.frame_ref).trim();
    if (params.frame_ref !== undefined && params.frame_ref !== null && !frameRef) {
      return { ok: false, error: 'invalid-frame-ref', tab: tid };
    }
    const r = await this._collectSnapshot(params.js, tid, frameRef);
    if (r.error) return { ok: false, error: r.error, tab: r.tab };
    const id = 'snap-' + (++this._snapshotSeq);
    const entry = {
      tab: tid,
      js: params.js || null,
      value: r.value,
      frameScope: r.frameScope,
      at: new Date().toISOString(),
    };
    this._snapshots.set(id, entry);
    this._evictSnapshots();
    return {
      ok: true,
      snapshot: id,
      tab: tid,
      frame_ref: frameRef,
      at: entry.at,
      label: params.label || null,
      bytes: safeByteLength(r.value),
      preview: previewOf(r.value),
    };
  }

  async diff(params = {}) {
    const id = params.snapshot;
    if (!id) return { ok: false, error: 'missing-snapshot', hint: 'call ui.snapshot first, pass its id here' };
    const base = this._snapshots.get(id);
    if (!base) return { ok: false, error: 'unknown-snapshot', snapshot: id };
    // A snapshot is bound to the tab it came from: diffing across tabs would
    // compare unrelated pages and report a wall of spurious changes.
    const tid = params.tab !== undefined && params.tab !== null ? params.tab : base.tab;
    if (tid !== base.tab) {
      return { ok: false, error: 'tab-mismatch', snapshot: id, snapshot_tab: base.tab, requested_tab: tid };
    }
    const baseScope = base.frameScope;
    if (!baseScope || !baseScope.identity || !baseScope.document) {
      return { ok: false, error: 'snapshot-frame-scope-missing', snapshot: id };
    }
    const explicitFrameRef = params.frame_ref !== undefined && params.frame_ref !== null;
    const frameRef = explicitFrameRef ? String(params.frame_ref).trim() : baseScope.frame_ref;
    if (explicitFrameRef && !frameRef) return { ok: false, error: 'invalid-frame-ref', tab: tid };

    const differentRequestedRef = explicitFrameRef && frameRef !== baseScope.frame_ref;
    const now = await this._collectSnapshot(
      params.js || base.js,
      tid,
      frameRef || null,
      baseScope,
      differentRequestedRef ? 'frame-mismatch' : 'frame-stale'
    );
    if (now.error) {
      if (baseScope.frame_ref && /^frame_not_found:/.test(now.error)) {
        return { ok: false, error: 'frame-stale', snapshot: id, tab: tid };
      }
      return { ok: false, error: now.error, tab: tid };
    }

    const identityKeys = ['frameTreeNodeId', 'processId', 'routingId', 'frameToken'];
    const sameFrame = identityKeys.every((key) =>
      baseScope.identity[key] === now.frameScope.identity[key]
    );
    if (!sameFrame) {
      return { ok: false, error: differentRequestedRef ? 'frame-mismatch' : 'frame-stale', snapshot: id, tab: tid };
    }
    if (baseScope.document.timeOrigin !== now.frameScope.document.timeOrigin) {
      return { ok: false, error: 'frame-document-mismatch', snapshot: id, tab: tid };
    }

    const d = diffValues(base.value, now.value);
    const result = {
      ok: true,
      snapshot: id,
      tab: tid,
      changed: d.hasChanges,
      // An explicit verdict so callers never have to infer "nothing happened"
      // from an array they might have built wrong.
      verdict: d.hasChanges ? 'changed' : 'unchanged',
      counts: { added: d.added.length, removed: d.removed.length, changed: d.changed.length },
      added: d.added,
      removed: d.removed,
      changed_paths: d.changed,
      truncation: d.dropped ? { limit: DIFF_MAX_ENTRIES, dropped: d.dropped } : null,
    };
    // Chaining: re-arm the baseline so a caller can loop "assert no change"
    // over many steps without re-snapshotting each time.
    if (params.rearm) {
      this._snapshots.set(id, { ...base, value: now.value, at: new Date().toISOString() });
      result.rearmed = true;
    }
    if (params.forget) { this._snapshots.delete(id); result.forgotten = true; }
    // Touch: Map iteration order is insertion order, so re-inserting a used
    // baseline moves it to the back and makes eviction least-recently-USED
    // rather than least-recently-created. A baseline an agent keeps diffing
    // must not be evicted while an untouched one taken later survives.
    if (!result.forgotten && this._snapshots.has(id)) {
      const cur = this._snapshots.get(id);
      this._snapshots.delete(id);
      this._snapshots.set(id, cur);
    }
    return result;
  }

  /**
   * Bound the snapshot store. Until this existed, nothing but an explicit
   * `forget` ever removed a baseline: a long agent session accumulated every
   * snapshot it had ever taken, each holding a full page snapshot (the default
   * one carries the whole page's text — hundreds of KB on a real page).
   * Eviction is least-recently-used, because diff() re-inserts a baseline it
   * touches.
   */
  _evictSnapshots() {
    return evictOldest(this._snapshots);
  }

  // 视口截图（P0-1）。此前 ai-browser 只有元素树这一只"眼睛"：树里没有的
  // 东西（浮层、canvas、图片、CSS 遮挡、渲染错位）就完全不可见，而这类情况
  // 恰恰是操作失败的主因。调用方失败时第一反应是"看截图"，工具面必须支持。
  //
  // # 两档取帧，失败面正好互补（2026-11-02 裸 Electron 对照实测）
  //
  // 现场是 agent 在**后台**标签页（百度、dumate）上截图，各拿到一句
  // `captureScreenshot timeout after 20000ms — the page main thread is likely blocked`，
  // 而屏幕上是一张正常画面。这句话当时是**误诊**：对照实验把四种组合都测了一遍
  // （视图是否在屏幕上 × 主线程是否被脚本占死）：
  //
  //   屏幕上是这一页 + 空闲   ：capturePage 20ms ✓   CDP 61ms ✓
  //   被兄弟视图盖住  + 空闲   ：capturePage 9ms ✓    CDP >12s ✗   ← 主线程没忙，CDP 照样不返回
  //   屏幕上是这一页 + 占死   ：capturePage >20s ✗    CDP 要等主线程松手才答（e2e S1 实测）
  //   被兄弟视图盖住  + 占死  ：capturePage 18ms ✓   CDP >12s ✗
  //
  // CDP 的 Page.captureScreenshot 带 fromSurface:true 也只改变"像素从哪来"，**接单仍在
  // 渲染进程主线程**（探针曾记过"这一格 CDP 3.9s ✓"，e2e 复现不了 —— 那次并发里混了
  // 别的请求，数值作废，以 e2e/shot_ws.cjs 的 S1 为准）。所以它对两种情况都答不出来：
  // 被兄弟视图整个盖住（永远等不到帧，页面空不空闲都一样）、以及屏幕上那一页主线程被
  // 脚本占死（要等它松手）。而 capturePage() 拷的是那张视图自己的合成表面，被盖住时
  // 十几毫秒就回，而且是**活帧**（每 300ms 换底色的页面，隔 1.5s 再取颜色跟着变）。
  // 所以档位由"它是不是屏幕上那一张"决定，另一档兜底 —— 而不是像以前那样只有一条路，
  // 把所有失败都推给"页面主线程卡住"。
  //
  // 现场那句超时出在第①格：agent 截的是**后台**标签页（百度、dumate），那一格现在由
  // surface 档秒级应答。第②格（屏幕上 + 主线程占死）没有秒级答案，改善的是"不再谎称
  // 截不到"（旧的 20s deadline 比页面松手还慢，等于永远拿不到图）和"等待有上界"。
  //
  // # 分水岭的尺子换过一次（2026-11-03 探针实测，隐藏窗口那一格）
  //
  // 上面那四格都在**窗口可见**时测的，所以"它是不是屏幕上那一张"当时等价于"窗口可见
  // 且不是 activeTab"。窗口不显示时（agent 常在的状态）这条尺子量不出来：那时根本没有
  // 兄弟视图压在它上面，于是旧判据算成"没被盖住"→ CDP 优先。实测这一格错了：
  //
  //   窗口隐藏 + 正在重绘的页  ：capturePage 57–107ms ✓   CDP 1.1–2.1s ✓
  //   窗口隐藏 + 静态页        ：capturePage ✓            CDP 一直等到 20s deadline ✗
  //   窗口隐藏 + 从没激活过的视图：capturePage 2–3ms 空图   CDP 20s ✗（这一帧真的不存在）
  //
  // 也就是：窗口不在屏幕上时 CDP 只有在页面自己正在重绘时才答得出，而 surface 档几十毫秒
  // 就给帧 —— 旧顺序在最该快的那一格里选了慢的那一档。所以现在的判据是
  // "屏幕上现在是不是这一帧"（screenshotOpts.pickShotTiers）：**确定**是（窗口可见 +
  // 就是 activeTab）才让 CDP 优先，其余一律 surface 先、CDP 兜。
  //
  // 失败归因同样改了：两档的理由都进回执（旧实现后一档覆盖前一档，隐藏窗口那一发明明
  // 白等了 CDP 的 20s，回执却只说"这一页从来没画过"）。
  //
  // clip / fullPage / webp 只能由 CDP 应答（要视口外的布局、文档坐标或额外编码器），
  // 见 screenshot_opts.canUseSurface —— 那一发就真的会等，这是语义要求不是缺陷。
  /**
   * S6 注入点：把 PNG buffer 按指定质量编码为 JPEG（失败返回 null，由策略保留 PNG）。
   * 独立成方法便于单测注入 fake encoder，不依赖 Electron nativeImage 的真实像素。
   */
  _encodeJpegForAutoBudget(pngBuf, quality) {
    try {
      const img = nativeImage.createFromBuffer(pngBuf);
      if (!img || (typeof img.isEmpty === 'function' && img.isEmpty())) return null;
      if (typeof img.toJPEG !== 'function') return null;
      const out = img.toJPEG(quality);
      return Buffer.isBuffer(out) && out.length ? out : null;
    } catch (_) {
      return null;
    }
  }

  async screenshot(tabId, opts = {}) {
    const tid = tabId !== undefined ? tabId : this.activeTab;
    const view = this._getView(tid);
    if (!view) return { ok: false, error: 'no-such-tab', tab: tid };

    const norm = screenshotOpts.normalizeScreenshotOpts(opts);
    if (!norm.ok) return { ok: false, error: norm.error, tab: tid };
    const o = norm.opts;

    // auto 的档位顺序由「屏幕上现在是不是这一帧」决定；显式 source 就是点名单一档
    // （不兜底：调用方要"只有 surface"或"只有 CDP"时，替他换档等于给一张他没要的图）。
    const tiers = screenshotOpts.pickShotTiers({
      source: o.source,
      windowOnScreen: this._windowOnScreen(),
      isActive: tid === this.activeTab,
    });

    // 每一档的失败原因都留着（见 screenshotOpts.joinShotFailures）。旧实现只有一个
    // lastError，后一档把前一档那句**覆盖**掉：隐藏窗口里那一发（surface 2ms 没帧 +
    // CDP 20s 超时）只回一句"这一页从来没画过"，而真正花掉 20 秒的那句
    // captureScreenshot timeout 不见了 —— 调用方既看不出钱花在哪，也分不清"根本没有帧"
    // 和"有帧但这一档取不到"。归因错会引着人去修错的东西。
    const failures = [];
    let frame = null;
    for (const tier of tiers) {
      if (tier === 'surface') {
        if (!screenshotOpts.canUseSurface(o)) {
          failures.push({ tier: 'surface', reason: 'cannot answer this request — fullPage/clip/webp need the render process' });
          continue;
        }
        frame = await this._shotFromSurface(view, o);
        if (frame) break;
        failures.push({ tier: 'surface', reason: 'no-surface-frame — this view has no readable surface (it has never painted, or the window is gone)' });
        continue;
      }
      const cdp = await this._shotFromCdp(tid, view, o);
      if (!cdp.error) { frame = cdp; break; }
      failures.push({ tier: 'cdp', reason: cdp.error });
    }
    if (!frame) return { ok: false, tab: tid, error: screenshotOpts.joinShotFailures(failures), tiers_tried: tiers };

    // S6：默认字节预算 —— 未显式指定 format 且 PNG > 1MiB 时自动转 JPEG
    // （q85→q75 取较小），实际 format/bytes/auto_format 如实进回执；显式 png 不转换。
    const budget = screenshotOpts.applyAutoByteBudget({
      pngBase64: frame.data,
      format: o.format,
      formatExplicit: o.format_explicit === true,
      encodeJpeg: (buf, q) => this._encodeJpegForAutoBudget(buf, q),
    });
    const imgData = budget.data;
    const finalFormat = budget.format;
    const autoFormat = budget.auto_format;

    // 一次 evaluate 拿两样东西：可见密码框（截图不脱敏，泄密了得让调用方
    // 知道）和 devicePixelRatio —— 后者因为 CDP 的 clip 是 CSS 像素而输出
    // 是设备像素：调用方按 getBoundingClientRect 传 500 宽，Retina 上会
    // 拿到 1000 像素的图。没有这个比值，"zoom 拍元素"的调用方无法把图上的
    // 坐标换算回页面坐标。
    //
    // surface 档绝不为了这两个数去等主线程（图已经到手了）：1.5s 探不到就
    // 如实标 password_probe=skipped，dpr 改用"位图宽 / 视图宽"算出来。
    //
    // **CDP 档同样要限时**，而且理由更硬：这一档偏偏能在"屏幕上是这一页 + 主线程
    // 被占死"时给出帧（实测 3.9s），可紧随其后的这一次 evaluate 排的还是主线程的
    // 队（同一条命令实测 20s 不返回）。不限时的话，一张已经到手的好帧会因为
    // "顺便问问有没有密码框"而永久挂住 —— 那比原来的超时更糟。
    // 探测本来就是附属信息：探不到就如实说探不到，图照给。
    const probeBudgetMs = frame.source === 'surface' ? 1500 : 3000;
    let hasPwd = false;
    let dpr = null;
    let probeSkipped = false;
    try {
      const probe = this.evaluate(
        `(function(){var els=document.querySelectorAll('input[type=password]');` +
        `var pwd=false;for(var i=0;i<els.length;i++){var r=els[i].getBoundingClientRect();` +
        `if(r.width>0&&r.height>0)pwd=true;}return JSON.stringify({pwd:pwd,dpr:window.devicePixelRatio||1});})()`, tid);
      const p = await withDeadline(probe, probeBudgetMs, 'shot_probe');
      let parsed = null;
      try { parsed = typeof p === 'string' ? JSON.parse(p) : p; } catch (_) { /* evaluate 可能返回 undefined 或非 JSON */ }
      if (parsed && typeof parsed.pwd === 'boolean') {
        hasPwd = parsed.pwd;
        dpr = Number(parsed.dpr) || null;
      } else {
        // Promise fulfilled is not proof the probe ran: CDP can return undefined
        // when the renderer did not produce the expected value. Never turn that
        // into the stronger claim "there is no visible password input".
        probeSkipped = true;
      }
    } catch (_) {
      // 探测失败（含超时）不影响截图交付，但必须承认"密码框这件事没查成" ——
      // 不能把"没探到"当成"没有密码框"。
      probeSkipped = true;
    }
    if (dpr === null && typeof frame.meta.devicePixelRatio === 'number') dpr = frame.meta.devicePixelRatio;

    const summary = screenshotOpts.describeShot({
      format: finalFormat,
      mime: 'image/' + (finalFormat === 'jpeg' ? 'jpeg' : finalFormat),
      bytes: Buffer.byteLength(imgData, 'base64'),
      width: frame.meta.width,
      height: frame.meta.height,
      url: (this._getView(tid) && this._getView(tid).webContents.getURL()) || undefined,
      hasVisiblePasswordInput: hasPwd,
      passwordProbe: probeSkipped ? 'skipped' : undefined,
      devicePixelRatio: dpr,
      source: frame.source,
      autoFormat,
    });
    const mime = summary.mime;
    // path：直接把图写到磁盘。写失败要如实报错（不是"截图成功但没文件"）。
    let filePath = null;
    if (o.path) {
      try {
        fs.mkdirSync(path.dirname(o.path), { recursive: true });
        fs.writeFileSync(o.path, Buffer.from(imgData, 'base64'));
        filePath = o.path;
      } catch (e) {
        return { ok: false, tab: tid, error: 'screenshot captured but writing to ' + o.path + ' failed: ' + ((e && e.message) || e), ...summary };
      }
    }
    // 未知参数不再静默丢弃：调用方传了什么没被用上，回执里点名。
    //
    // `tab` 必须排除：它是**路由参数**（已经用来选中 tid 了），不是截图选项。
    // 此前调用方照文档传 `{tab, format}` 会收到 `ignored_params:['tab']`，
    // 看起来像"你传的 tab 被忽略了" —— 而它恰恰是唯一生效的那个。
    // 同理 `heal` / `node_id` 这类"调用层参数"也不该出现在这里。
    const known = { format: 1, quality: 1, fullPage: 1, clip: 1, path: 1, source: 1 };
    const ROUTING_ONLY = { tab: 1 };
    const ignored = Object.keys(opts || {})
      .filter((k) => !known[k] && !ROUTING_ONLY[k]);
    return {
      ok: true,
      tab: tid,
      // data 是 base64 裸数据（不带 data: 前缀）—— 调用方按需自己拼。
      data: imgData,
      mime,
      ...(filePath ? { path: filePath } : {}),
      ...(ignored.length ? { ignored_params: ignored } : {}),
      ...summary,
    };
  }

  /**
   * 缩略图：给标签组浮层（宫格）用的低分辨率快照，返回 data URL 或 null。
   *
   * 为什么不复用 screenshot()：那条路是"给 agent 的证明"—— 多档回落、密码框探测、
   * 5s 预算、元数据摘要。人只是想一眼看到每页长什么样，把那一整套跑一遍纯属浪费，
   * 而且 5s 的预算会让宫格里的图一张张慢慢冒出来。这一档只做一件事：拿视图的
   * 合成表面，缩到 460 宽，JPEG 交出去。
   *
   * 拿不到就是 null（从没画过的页确实没有帧），由浮层显示占位符 —— 绝不把空图
   * 当成"这页是白的"（同 _shotFromSurface 的判据）。
   */
  async thumb(tabId, opts = {}) {
    const view = this._getView(tabId);
    const wc = view && view.webContents;
    if (!wc || wc.isDestroyed()) return null;
    const timeoutMs = Math.max(100, Math.min(3000, Number(opts.timeoutMs) || 1200));
    const width = Math.max(80, Math.min(1200, Number(opts.width) || 460));
    const quality = Math.max(30, Math.min(90, Number(opts.quality) || 62));
    // 取图的来源（可切：AI_BROWSER_THUMB_SOURCE=auto|cdp|capture）。
    //
    // 为什么默认走 CDP：capturePage 拷的是**合成表面**。宫格一打开，浮层就盖在
    // 那些页面上面；窗口在后台、或者页面从没被顶上来时，这块表面可能不存在
    // （空图）或停在上一帧（旧内容）—— 后者在界面上就是"缩略图乱"，
    // 而且只在某些平台上明显（2026-12-05 用户在 Windows 上反馈）。
    // CDP 的 Page.captureScreenshot 由渲染进程自己出一帧，与遮挡无关；
    // 实测 10 页一组每张 50–100ms，比"capturePage 空图重试 3 次"还快。
    // 拿不到（页面卡死/调试器挂不上）再退回 capturePage。
    const source = String(process.env.AI_BROWSER_THUMB_SOURCE || 'auto');
    let img = null;
    let from = 'cdp';
    if (source !== 'capture') {
      img = await this._thumbViaCdp(tabId, view, timeoutMs);
    }
    if (!img && source !== 'cdp') {
      from = 'capture';
      const flight = flightBegin('native:capturePage', { tab: tabId, why: 'thumb' });
      try {
        // 后台页（从来没被顶上来的）第一发是空图 —— 这一发本身会把它踢着画一帧，
        // 但那一帧不是立刻就有：实测隔 80ms 再发还是空，150ms 才稳定拿得到。
        // 3 次尝试 + 150ms 间隔是量出来的，不是拍的；再短就退化成"一半格子是空的"。
        for (let attempt = 0; attempt < 3; attempt++) {
          if (attempt) await new Promise((r) => setTimeout(r, 150));
          try { img = await withDeadline(wc.capturePage(), timeoutMs, 'thumb'); }
          catch (_) { img = null; }
          if (img && typeof img.isEmpty === 'function' && img.isEmpty()) img = null;
          if (img) break;
        }
      } finally {
        flightEnd(flight);
      }
    }
    if (!img) return null;
    this._lastThumbSource = from;
    try {
      let out = img;
      const size = typeof img.getSize === 'function' ? img.getSize() : null;
      if (size && size.width > width) out = img.resize({ width });
      const buf = out.toJPEG(quality);
      return buf && buf.length ? 'data:image/jpeg;base64,' + buf.toString('base64') : null;
    } catch (_) {
      return null;
    }
  }

  /**
   * 缩略图的 CDP 档：让渲染进程自己出一帧（不依赖合成表面）。
   *
   * 返回 **NativeImage**（不是 data URL）：缩放与编码统一交给 `thumb()` 做，
   * 这样两档（CDP / capturePage）出来的是同一种东西，不会出现"一档是图、
   * 一档是字符串"的分叉 —— 2026-12-05 我就把这里写错过一次，表现是
   * "CDP 明明抓到了，面板上一张都没有"。
   */
  async _thumbViaCdp(tabId, view, timeoutMs) {
    const wc = view && view.webContents;
    if (!wc || wc.isDestroyed()) return null;
    try {
      this._ensureCdp(tabId, view, 'Page');
    } catch (e) {
      console.error('[thumb] cdp attach failed:', (e && e.message) || e);
      return null;
    }
    const dbg = wc.debugger;
    if (!dbg) return null;
    try {
      const shot = await withDeadline(
        dbg.sendCommand('Page.captureScreenshot', { format: 'jpeg', quality: 78, fromSurface: true }),
        Math.max(400, timeoutMs), 'thumbCdp'
      );
      if (!shot || typeof shot.data !== 'string') return null;
      const img = nativeImage.createFromBuffer(Buffer.from(shot.data, 'base64'));
      if (!img || img.isEmpty()) return null;
      return img;
    } catch (_) {
      return null;
    }
  }

  // surface 档：capturePage() 把视图已经合成好的那一帧拷一份就走 —— 不发 CDP
  // 命令、不要求页面重新配合出一帧，所以"主线程被页面脚本占死"这一类页面照样截得到。
  //
  // 返回 null 只表示"这一档没东西"（视图从未画过、窗口被遮挡时 Electron 给空图、
  // 或超时），由调用方决定回落哪一档。绝不把 null 当成"页面是白的"——
  // 这条和 paintCheck 同一个判据（见 SPEC「取帧两条铁律」）。
  async _shotFromSurface(view, o) {
    const wc = view && view.webContents;
    if (!wc || wc.isDestroyed()) return null;
    // 黑匣子：capturePage 是主进程里最"原生"的一条路（拿视图合成表面 → NSImage）。
    // 2026-11-28 那两次 objc_retain 段错误都在 JS 回调里，capturePage 与
    // addChildView 是两个头号嫌疑，谁都不标就永远只能猜。
    const flight = flightBegin('native:capturePage', {
      tab: (() => { try { return this._tabIdOfWebContents(wc); } catch { return null; } })(),
    });
    // 为什么要重试（2026-11-29，Electron 45 / WebContentsView）：
    //
    // 一个**从没被顶上来的**标签页，合成表面可能还不存在，第一次 capturePage 拿到
    // 的是空图（`no-surface-frame`）。而这一次调用本身会把它踢着画一帧 ——
    // 实测同一个视图：55ms 那发返回空，50ms 后再发就有图了。
    //
    // 所以这里不是"等它画"而是"踢一脚再拿"：每次尝试给 1.5s 上界（真挂住时不能
    // 一口气吃掉全部预算），空图就隔 120ms 再试，总时长仍受 _surfaceShotBudgetMs 约束。
    // 主线程被占死的页面不会因此变快 —— 那种情况本来就该落回 CDP 档。
    const budget = this._surfaceShotBudgetMs();
    const hardStop = Date.now() + budget;
    let img = null;
    try {
      for (let attempt = 0; attempt < 4; attempt++) {
        const left = hardStop - Date.now();
        if (left <= 0) break;
        const slice = Math.min(1500, left);
        try {
          img = await withDeadline(wc.capturePage(), slice, 'capturePage');
        } catch (_) {
          img = null;
        }
        if (img && typeof img.isEmpty === 'function' && !img.isEmpty()) break;
        img = null;
        if (Date.now() >= hardStop) break;
        await new Promise((r) => setTimeout(r, 120));
      }
    } finally {
      flightEnd(flight);
    }
    if (!img) return null;
    let buf = null;
    try {
      buf = o.format === 'jpeg'
        ? img.toJPEG(typeof o.quality === 'number' ? o.quality : 85)
        : img.toPNG();
    } catch (_) {
      return null;
    }
    if (!buf || !buf.length) return null;
    let px = { width: 0, height: 0 };
    try { px = img.getSize() || px; } catch (_) { /* 尺寸读不到就不报 dpr，图照给 */ }
    return {
      source: 'surface',
      data: buf.toString('base64'),
      meta: screenshotOpts.surfaceMeta(px, view.getBounds()),
    };
  }

  // CDP 档。整段是原来唯一那条路，搬进档位而已：截图命令 deadline 20s，
  // `clip.scale < 1` 按 scale=1 抓完本地缩。
  //
  // 顺序是这条档的要点：**先截图，后问元数据**。Page.getLayoutMetrics 和
  // Runtime.evaluate 一样是"要渲染进程主线程接单"的命令，而调用方要的是那张图；
  // 主线程慢（长任务、正在重排，未必占死）时，先问指标就是让截图多排一轮它用不上的队
  // —— 旧实现这里给的是 10s，实测把整发顶到 20s deadline 上（PM-29 钉住顺序）。
  // 指标问不到也不影响交付：尺寸/dpr 本来就有几何答案（视图边界 + 位图尺寸）。
  async _shotFromCdp(tid, view, o) {
    try {
      this._ensureCdp(tid, view, 'Page');
    } catch (e) {
      return { error: 'cdp-unavailable: ' + e.message };
    }
    const dbg = view.webContents && view.webContents.debugger;
    if (!dbg) return { error: 'cdp-unavailable' };
    let meta = {};
    try {
      const params = {
        format: o.format,
        fromSurface: true,
        captureBeyondViewport: o.fullPage,
      };
      if (o.quality !== undefined) params.quality = o.quality;
      // clip.scale < 1（"给我一张缩略概览"）**绝不交给合成器**：带 clip.scale 的
      // 截图会让 Chromium 按该比例临时重建 surface，窗口恰好在合成时就会贴上那张
      // 缩小的图 1–3 帧（见 SPEC「取帧两条铁律」，2026-10-25 实锤）。
      // 现在按 scale=1 抓、用 nativeImage 在我们自己这边缩 —— 输出尺寸一致，
      // 但不再碰合成器。scale>1（放大取值）仍交给 Chromium：本地放大得不到像素。
      let localScale = 1;
      if (o.clip && typeof o.clip.scale === 'number' && o.clip.scale > 0 && o.clip.scale < 1) {
        localScale = o.clip.scale;
        params.clip = { ...o.clip, scale: 1 };
      } else if (o.clip) {
        params.clip = o.clip;
      }
      const shot = await withDeadline(
        dbg.sendCommand('Page.captureScreenshot', params),
        20000, 'captureScreenshot'
      );
      if (!shot || typeof shot.data !== 'string') {
        return { error: 'empty screenshot result' };
      }
      // 需要缩小就自己做（见上：不把缩放交给合成器）。
      let imgData = shot.data;
      if (localScale !== 1) {
        try {
          const img0 = nativeImage.createFromBuffer(Buffer.from(shot.data, 'base64'));
          if (!img0.isEmpty()) {
            const sz = img0.getSize();
            const w = Math.max(1, Math.round(sz.width * localScale));
            const resized = img0.resize({ width: w });
            imgData = o.format === 'jpeg'
              ? resized.toJPEG(typeof o.quality === 'number' ? o.quality : 80).toString('base64')
              : resized.toPNG().toString('base64');
          }
        } catch (_) { /* 缩失败就用原图（宁可图大，不要空图） */ }
      }
      // 回执里的尺寸/dpr：**截图拿到之后**再问，而且只给很短的预算。
      // Page.getLayoutMetrics 和 Runtime.evaluate 一样要排渲染进程主线程的队，
      // 旧实现把它放在截图前面、还给到 10s —— 页面主线程慢的时候，一张本可以早点
      // 交出去的图要先空等一整个指标预算（PM-29 钉住这个顺序）。
      // 问不到就用几何算：视图边界 = CSS 尺寸，位图宽 / 视图宽 = dpr。
      const geo = screenshotOpts.surfaceMeta(this._shotPixelSize(imgData), view.getBounds());
      try {
        const lm = await withDeadline(dbg.sendCommand('Page.getLayoutMetrics'), this._shotMetricsBudgetMs(), 'getLayoutMetrics');
        const vp = lm && lm.cssLayoutViewport ? lm.cssLayoutViewport : (lm && lm.layoutViewport) || null;
        if (vp && vp.clientWidth) {
          meta = { width: Math.round(vp.clientWidth), height: Math.round(vp.clientHeight || 0) };
          // 页面自己缩放过（Ctrl+/-）时 CSS 视口 ≠ 视图边界，dpr 仍按"位图/边界"算。
          if (typeof geo.devicePixelRatio === 'number') meta.devicePixelRatio = geo.devicePixelRatio;
        }
      } catch (_) { /* 布局指标拿不到就算了，截图本身才是主目标 */ }
      if (!meta.width) meta = geo;

      return { source: 'cdp', data: imgData, meta };
    } catch (e) {
      if (e && e.__deadline) {
        // 只陈述这一档自己的事实：**这条命令没被渲染进程接单**。至于"为什么"，要看
        // 另一档说了什么 —— 所以这句不再自带归因（旧文案对所有失败都断言"主线程被占着"，
        // 而现场其实是被兄弟视图盖住，误诊过一次）。两档的理由由 screenshot() 拼进同一句
        // 回执（screenshotOpts.joinShotFailures），调用方看到的是一个整体。
        return { error: e.message + ' — the render process never took this screenshot command' };
      }
      return { error: e.message };
    }
  }

  // surface 档的预算（毫秒）。正常情况下这一档是几十毫秒的事（拷一张已有的位图），
  // 给到 5s 是为了"视图刚被遮挡/正在销毁"这类会迟到的情况；超了就交给另一档。
  // env 可调是为了在 e2e 里造"这一档拿不到 → 落另一档"的对照组。
  _surfaceShotBudgetMs() {
    const v = Number(process.env.AI_BROWSER_SURFACE_SHOT_MS);
    return Number.isFinite(v) && v >= 100 ? v : 5000;
  }

  // 回执里的"布局指标"探测预算（毫秒）。它只是附属信息（CSS 视口尺寸），
  // 拿不到就用视图边界 + 位图尺寸算 —— 所以宁可短，不要让它把整发拖长。
  _shotMetricsBudgetMs() {
    const v = Number(process.env.AI_BROWSER_SHOT_METRICS_MS);
    return Number.isFinite(v) && v >= 100 ? v : 1500;
  }

  /** 位图（base64）的设备像素尺寸；解不开返回 0×0，调用方据此放弃 dpr 而不是报错。 */
  _shotPixelSize(b64) {
    try {
      const img = nativeImage.createFromBuffer(Buffer.from(String(b64), 'base64'));
      if (!img || img.isEmpty()) return { width: 0, height: 0 };
      return img.getSize() || { width: 0, height: 0 };
    } catch (_) {
      return { width: 0, height: 0 };
    }
  }

}

export const snapshotHelperMethods = Object.fromEntries(
  Object.entries(Object.getOwnPropertyDescriptors(SnapshotHelperMethods.prototype))
    .filter(([name]) => name !== 'constructor')
    .map(([name, desc]) => [name, desc.value])
);
