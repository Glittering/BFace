// preload/watcher.cjs — Mutation/state/captcha/message/JS-error watchers (CommonJS)
// Split out of bridge.js v6.9. No Electron dependency — side effects are
// emitted through an injected `onEvent(eventType, data)` callback so the
// module can be unit-tested under jsdom (bridge.js passes ipcRenderer.send).
// Exports: startTracking(callbacks), stopTracking()

// ============================================================
// 4. CAPTCHA + MESSAGE WATCHERS
// ============================================================

var observer = null;
var lastCaptchaSig = "";
var lastMessageSig = "";
var mutationQueue = [];
var mutationFlushTimer = null;
var scanTimer = null;
var initialScanListener = null;
var MUTATION_FLUSH_DELAY = 500;
var SCAN_INTERVAL = 5000;
var activeEmit = null;
var noticeDedupe = new Map();
var eventListeners = null;
var shadowObservers = [];
var observedShadowRoots = new WeakSet();
var shadowHookInstalled = false;
var originalAttachShadow = null;
var MAX_OBSERVATION_CHANGES = 32;
var NOTICE_DEDUPE_MS = 700;
var OBSERVATION_ATTRIBUTES = ["disabled", "checked", "selected", "open", "hidden", "readonly", "required", "aria-disabled", "aria-checked", "aria-selected", "aria-expanded", "aria-pressed", "aria-invalid", "aria-current", "aria-busy", "aria-hidden", "aria-label", "aria-labelledby", "aria-describedby", "aria-haspopup", "aria-controls", "aria-roledescription", "role", "href", "title", "alt", "placeholder", "type", "name", "src"];
var NOTICE_SELECTOR = '[role="alert"],[role="status"],[aria-live],[class*=toast],[class*=snackbar],[class*=notification],[class*=notice],[class*=alert],[class*=errortip],[class*=errorTip],[class*=error-tip],[class*=error_tip]';
var MUTATION_OPTIONS = {
  childList: true,
  subtree: true,
  characterData: true,
  attributes: true,
  attributeFilter: ["disabled", "class", "open", "checked", "selected", "aria-expanded", "aria-selected", "aria-disabled", "aria-checked", "aria-pressed", "aria-invalid", "aria-current", "aria-busy", "aria-hidden", "aria-live", "aria-label", "aria-labelledby", "aria-describedby", "aria-haspopup", "aria-controls", "aria-roledescription", "role", "hidden", "required", "value", "readonly", "href", "title", "alt", "placeholder", "type", "name", "src"]
};

function scanCaptcha() {
  var byCSS = document.querySelectorAll("[class*=captcha],[class*=verify],[class*=slider],[class*=slide],[class*=drag],[id*=captcha],[id*=verify],[class*=JDJRV],[class*=geetest],[class*=yidun],[class*=small-jd]");
  var byAlt = document.querySelectorAll("img[alt*=验证码],img[alt*=captcha],img[alt*=verify],img[alt*=滑块],img[alt*=slide]");
  var all = [];
  for (var bi = 0; bi < byCSS.length; bi++) all.push(byCSS[bi]);
  for (var ai = 0; ai < byAlt.length; ai++) { if (all.indexOf(byAlt[ai]) < 0) all.push(byAlt[ai]); }

  var visible = [];
  for (var i = 0; i < all.length; i++) {
    var r = all[i].getBoundingClientRect();
    if (r.width >= 0 || r.height >= 0) {
      visible.push({
        tag: all[i].tagName,
        cls: String(all[i].className || "").slice(0, 80),
        id: all[i].id || "",
        text: String(all[i].textContent || "").trim().slice(0, 50),
        bounds: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }
      });
    }
  }

  // Also scan for canvases in captcha areas
  var canvases = document.querySelectorAll("canvas");
  for (var ci = 0; ci < canvases.length; ci++) {
    var cr = canvases[ci].getBoundingClientRect();
    if (cr.width > 10 && cr.height > 10) {
      // Check if canvas is inside a captcha-like container
      var parent = canvases[ci].parentElement;
      var pCls = (parent && parent.className || "") + (parent && parent.id || "");
      if (/captcha|verify|slider|slide|drag|yidun|geetest/i.test(pCls)) {
        visible.push({
          tag: "CANVAS",
          cls: (canvases[ci].className || "").slice(0, 40),
          id: canvases[ci].id || "",
          text: "[canvas captcha]",
          bounds: { x: Math.round(cr.x), y: Math.round(cr.y), width: Math.round(cr.width), height: Math.round(cr.height) },
          parent_cls: pCls.slice(0, 60)
        });
      }
    }
  }

  return visible;
}

function scanMessages() {
  var selectors = [
    "[class*=toast]", "[class*=message]", "[class*=notification]", "[class*=alert]",
    "[class*=snackbar]", "[class*=notice]", "[class*=tip]",
    "[role=alert]", "[role=status]", "[class*=banner]"
  ];
  var msgs = [];
  for (var si = 0; si < selectors.length; si++) {
    var els = document.querySelectorAll(selectors[si]);
    for (var ei = 0; ei < els.length; ei++) {
      if (els[ei].offsetParent === null && window.getComputedStyle(els[ei]).display === "none") continue;
      var r = els[ei].getBoundingClientRect();
      var t = (els[ei].textContent || "").trim();
      if (t && t.length < 200) {
        msgs.push({ text: t.slice(0, 100), bounds: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) } });
      }
    }
  }
  return msgs;
}

function asElement(node) {
  if (!node) return null;
  if (node.nodeType === 1) return node;
  return node.parentElement || null;
}

function elementIdentity(node) {
  var targetId = null;
  var ancestors = [];
  var current = asElement(node);
  var depth = 0;
  while (current && depth++ < 32) {
    var id = null;
    try { id = current.getAttribute && current.getAttribute("data-ai-id"); } catch (e) {}
    if (id) {
      if (!targetId) targetId = String(id).slice(0, 120);
      else if (ancestors.length < 16) ancestors.push(String(id).slice(0, 120));
    }
    current = current.parentElement || (current.getRootNode && current.getRootNode().host) || null;
  }
  return { target_id: targetId, ancestor_ids: ancestors };
}

function classString(el) {
  try {
    var value = el && el.className;
    if (value && typeof value === "object" && typeof value.baseVal === "string") value = value.baseVal;
    return String(value || "");
  } catch (e) { return ""; }
}

function isVolatileRegion(node) {
  var el = asElement(node);
  var depth = 0;
  while (el && depth++ < 32) {
    var tag = String(el.tagName || "").toLowerCase();
    if (tag === "video" || tag === "audio" || tag === "canvas") return true;
    try {
      if (el.hasAttribute && el.hasAttribute("data-ai-volatile")) return true;
      if (String(el.getAttribute && el.getAttribute("aria-roledescription") || "").toLowerCase() === "carousel") return true;
    } catch (e) {}
    if (/(^|\s)(swiper-wrapper|slick-track|splide__list|owl-stage)(\s|$)/i.test(classString(el))) return true;
    el = el.parentElement || (el.getRootNode && el.getRootNode().host) || null;
  }
  return false;
}

function hasNoticeSemantics(el) {
  if (!el || el.nodeType !== 1) return false;
  var role = String(el.getAttribute("role") || "").toLowerCase();
  var live = String(el.getAttribute("aria-live") || "").toLowerCase();
  var cls = classString(el);
  var id = String(el.id || "");
  // "message" alone is a layout/chat word (.message on mail, chat, comment UIs),
  // not a notice contract. Real toast libraries carry "toast"/"snackbar"/etc.;
  // transient libraries that call themselves message also expose aria-live.
  return role === "alert" || role === "status" || (live && live !== "off")
    || /toast|snackbar|notification|notice|alert|err(or)?[-_]?tip/i.test(cls + " " + id);
}

function noticeFromElement(el) {
  if (!hasNoticeSemantics(el)) return null;
  var text = "";
  try { text = String(el.innerText || el.textContent || "").replace(/\s+/g, " ").trim(); } catch (e) {}
  if (!text || text.length > 1200) return null;
  try {
    var style = window.getComputedStyle(el);
    if (style && (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0)) return null;
  } catch (e) {}
  var rect = null;
  try { rect = el.getBoundingClientRect(); } catch (e) {}
  if (!rect || !(rect.width > 0 && rect.height > 0)) return null;
  if (rect.right <= 0 || rect.bottom <= 0 || rect.left >= window.innerWidth || rect.top >= window.innerHeight) return null;
  var role = String(el.getAttribute("role") || "").toLowerCase();
  var live = String(el.getAttribute("aria-live") || "").toLowerCase();
  // An .error-tip / #errorNotifier carrying "请填写数量" has no keyword in its
  // text but its class/id declares an error. Use both signals.
  var hint = (classString(el) + " " + String(el.id || "")).toLowerCase();
  var severity = role === "alert" || live === "assertive" || /error|fail|denied|错误|失败|拒绝/i.test(text + " " + hint)
    ? "error" : (/success|saved|完成|成功/i.test(text) ? "success" : "info");
  var identity = elementIdentity(el);
  var source = role === "alert" || role === "status" || live ? "aria_live" : "toast_pattern";
  return { type: "notice", severity: severity, text: text.slice(0, 240), target_id: identity.target_id,
    ancestor_ids: identity.ancestor_ids, source: source };
}

function noticesInNode(node, out) {
  var el = asElement(node);
  if (!el || !out || out.length >= 12) return;
  // A text mutation may happen several descendants below the live region.
  // Walk upward so we retain the notice semantics of the owning container.
  var ancestor = el;
  var depth = 0;
  while (ancestor && depth++ < 16 && out.length < 12) {
    if (hasNoticeSemantics(ancestor)) {
      var ownerNotice = noticeFromElement(ancestor);
      if (ownerNotice) out.push(ownerNotice);
      break;
    }
    ancestor = ancestor.parentElement || (ancestor.getRootNode && ancestor.getRootNode().host) || null;
  }
  if (typeof el.querySelectorAll !== "function" || out.length >= 12) return;
  deepQueryNotices(el, out);
}

// Collect notice elements through open shadow roots. `root` is an Element or
// ShadowRoot; noticeFromElement still applies visibility/size checks.
function deepQueryNotices(root, out) {
  if (!root || !out || out.length >= 12) return;
  var matches = [];
  try { matches = root.querySelectorAll(NOTICE_SELECTOR); } catch (e) { matches = []; }
  for (var i = 0; i < matches.length && out.length < 12; i++) {
    var one = noticeFromElement(matches[i]);
    if (one) out.push(one);
  }
  var branch = null;
  try { branch = root.shadowRoot || null; } catch (e) { branch = null; }
  if (branch) deepQueryNotices(branch, out);
  var descendants = [];
  try { descendants = root.querySelectorAll("*"); } catch (e) { descendants = []; }
  for (var j = 0; j < descendants.length && out.length < 12; j++) {
    var shadow = null;
    try { shadow = descendants[j].shadowRoot || null; } catch (e) { shadow = null; }
    if (shadow) deepQueryNotices(shadow, out);
  }
}

function observeShadowRoot(root, emit) {
  if (!root || !emit || observedShadowRoots.has(root)) return;
  observedShadowRoots.add(root);
  var shadowObserver = new MutationObserver(function(mutations) {
    if (!activeEmit) return;
    mutationQueue.push.apply(mutationQueue, mutations);
    flushObservationMutations(mutations, activeEmit);
    if (!mutationFlushTimer) {
      mutationFlushTimer = setTimeout(function() { flushMutations(activeEmit); }, MUTATION_FLUSH_DELAY);
    }
    discoverShadowRootsInMutations(mutations);
  });
  try {
    shadowObserver.observe(root, MUTATION_OPTIONS);
  } catch (e) {
    return;
  }
  shadowObservers.push(shadowObserver);
  discoverShadowRoots(root);
}

function discoverShadowRoots(node) {
  if (!node) return;
  var elements = [];
  try {
    if (node.nodeType === 1 && node.shadowRoot) observeShadowRoot(node.shadowRoot, activeEmit);
    if (node.querySelectorAll) elements = node.querySelectorAll("*");
  } catch (e) { elements = []; }
  for (var i = 0; i < elements.length; i++) {
    var shadow = null;
    try { shadow = elements[i].shadowRoot || null; } catch (e) { shadow = null; }
    if (shadow) observeShadowRoot(shadow, activeEmit);
  }
}

function discoverShadowRootsInMutations(mutations) {
  for (var i = 0; i < mutations.length; i++) {
    var added = mutations[i].addedNodes || [];
    for (var j = 0; j < added.length; j++) {
      if (added[j] && added[j].nodeType === 1) discoverShadowRoots(added[j]);
    }
  }
}

// Shadow roots created after startTracking are only observable at attachShadow
// time; closed roots are deliberately not reachable.
function hookShadowRoots(emit) {
  if (!shadowHookInstalled && window.Element && window.Element.prototype) {
    originalAttachShadow = window.Element.prototype.attachShadow;
    if (typeof originalAttachShadow === "function") {
      window.Element.prototype.attachShadow = function() {
        var root = originalAttachShadow.apply(this, arguments);
        if (activeEmit) observeShadowRoot(root, activeEmit);
        return root;
      };
      shadowHookInstalled = true;
    }
  }
  discoverShadowRoots(document);
}

function emitNoticeOnce(notice, emit) {
  if (!notice || typeof emit !== "function") return;
  var now = Date.now();
  var sig = (notice.target_id || notice.source) + "|" + notice.text;
  var prev = noticeDedupe.get(sig) || 0;
  if (now - prev < NOTICE_DEDUPE_MS) return;
  noticeDedupe.set(sig, now);
  emit("notice_appeared", notice);
  if (noticeDedupe.size > 64) {
    var cutoff = now - 5000;
    noticeDedupe.forEach(function(at, key) { if (at < cutoff) noticeDedupe.delete(key); });
    while (noticeDedupe.size > 64) noticeDedupe.delete(noticeDedupe.keys().next().value);
  }
}

function noticeFromInvalidTarget(target) {
  var el = asElement(target);
  if (!el) return null;
  var text = "";
  try { text = String(el.validationMessage || "").trim(); } catch (e) { text = ""; }
  if (!text) return null;
  var identity = elementIdentity(el);
  return { type: "notice", severity: "error", text: text.slice(0, 240), target_id: identity.target_id,
    ancestor_ids: identity.ancestor_ids, source: "native_validation", reason: "invalid_event" };
}

function onInvalid(event, emit) {
  var notice = noticeFromInvalidTarget(event && event.target);
  if (notice) emitNoticeOnce(notice, emit);
}

function semanticClassChange(el) {
  return /(^|[-_\s])(disabled|selected|active|checked|open|expanded|collapsed|hidden|error|invalid|loading|success)([-_\s]|$)/i.test(classString(el));
}

function collectIdsFromNode(node, out, limit) {
  if (!node || !out || out.length >= limit) return false;
  var el = asElement(node);
  if (!el) return false;
  try {
    var own = el.getAttribute && el.getAttribute("data-ai-id");
    if (own && out.indexOf(String(own).slice(0, 120)) < 0) out.push(String(own).slice(0, 120));
  } catch (e) {}
  if (typeof el.querySelectorAll !== "function") return false;
  var descendants;
  try { descendants = el.querySelectorAll("[data-ai-id]"); } catch (e) { descendants = []; }
  var remaining = Math.max(0, limit - out.length);
  var overflow = descendants.length > remaining;
  for (var i = 0; i < descendants.length && out.length < limit; i++) {
    var id = descendants[i].getAttribute("data-ai-id");
    if (id && out.indexOf(String(id).slice(0, 120)) < 0) out.push(String(id).slice(0, 120));
  }
  return overflow;
}

function flushObservationMutations(mutations, emit) {
  if (!mutations || !mutations.length || typeof emit !== "function") return;
  var changes = [];
  var notices = [];
  var seen = Object.create(null);
  for (var mi = 0; mi < mutations.length; mi++) {
    var m = mutations[mi];
    var el = asElement(m.target);
    if (m.type === "childList") {
      for (var ai = 0; ai < m.addedNodes.length; ai++) noticesInNode(m.addedNodes[ai], notices);
    } else if (el) {
      noticesInNode(el, notices);
    }
    // A ShadowRoot/Document is a valid mutation target but not an Element:
    // notices above were still collected from added/edited nodes; there is
    // no target identity to journal for the root itself.
    if (!el) continue;
    // Notice and interaction-state semantics win over volatile suppression.
    // Only structural/text churn is ignored inside media/carousel regions.
    var volatile = isVolatileRegion(el);
    if (volatile && m.type !== "attributes") continue;
    var identity = elementIdentity(el);
    var change = null;
    if (m.type === "attributes") {
      var attr = String(m.attributeName || "").toLowerCase();
      if (OBSERVATION_ATTRIBUTES.indexOf(attr) < 0 && !(attr === "class" && semanticClassChange(el))) continue;
      if (!identity.target_id) continue;
      var attrValue = "changed";
      if (["disabled", "checked", "selected", "open", "hidden", "readonly", "required", "aria-disabled", "aria-checked", "aria-selected", "aria-expanded", "aria-pressed", "aria-invalid", "aria-current", "aria-busy", "aria-hidden"].indexOf(attr) >= 0) {
        try { attrValue = el.getAttribute(attr); } catch (e) { attrValue = null; }
      }
      change = { type: "target_state_changed", target_id: identity.target_id, ancestor_ids: identity.ancestor_ids,
        attribute: attr, value: attrValue === null ? "absent" : String(attrValue).slice(0, 80), source: "mutation" };
    } else if (m.type === "characterData") {
      change = { type: "content_changed", target_id: identity.target_id, ancestor_ids: identity.ancestor_ids,
        source: "character_data", added: 0, removed: 0 };
    } else if (m.type === "childList" && (m.addedNodes.length || m.removedNodes.length)) {
      var addedIds = [];
      var removedIds = [];
      var idsOverflow = false;
      for (var an = 0; an < m.addedNodes.length; an++) idsOverflow = collectIdsFromNode(m.addedNodes[an], addedIds, 24) || idsOverflow;
      for (var rn = 0; rn < m.removedNodes.length; rn++) idsOverflow = collectIdsFromNode(m.removedNodes[rn], removedIds, 24) || idsOverflow;
      change = { type: "content_changed", target_id: identity.target_id, ancestor_ids: identity.ancestor_ids,
        added_ids: addedIds, removed_ids: removedIds, added: m.addedNodes.length, removed: m.removedNodes.length,
        source: "child_list", ...(idsOverflow ? { scope: "document" } : {}) };
    }
    if (change) {
      var key = change.type + "|" + (change.target_id || "document") + "|" + (change.attribute || "");
      if (!seen[key] && changes.length < MAX_OBSERVATION_CHANGES) { seen[key] = true; changes.push(change); }
    }
  }
  if (changes.length) emit("observation_change", { changes: changes,
    overflow: mutations.length > changes.length && changes.length >= MAX_OBSERVATION_CHANGES });
  var now = Date.now();
  for (var ni = 0; ni < notices.length; ni++) {
    emitNoticeOnce(notices[ni], emit);
  }
}

function onTrackedFocus(event, emit) {
  var identity = elementIdentity(event && event.target);
  emit("observation_change", { changes: [{ type: "focus_changed", target_id: identity.target_id,
    ancestor_ids: identity.ancestor_ids, source: event.type }] });
}

function onTrackedInput(event, emit) {
  var identity = elementIdentity(event && event.target);
  if (!identity.target_id) return;
  emit("observation_change", { changes: [{ type: "target_state_changed", target_id: identity.target_id,
    ancestor_ids: identity.ancestor_ids, attribute: "value", source: event.type }] });
}

function runScan(emit) {
  scanTimer = null;
  var cap = scanCaptcha();
  if (cap.length > 0) {
    var sig = JSON.stringify(cap.map(function(c) { return c.cls + "|" + c.bounds.width + "x" + c.bounds.height; }));
    if (sig !== lastCaptchaSig) {
      lastCaptchaSig = sig;
      emit("captcha_appeared", { elements: cap });
    }
  }
  var msg = scanMessages();
  if (msg.length > 0) {
    var msig = JSON.stringify(msg.map(function(m) { return m.text; }));
    if (msig !== lastMessageSig) {
      lastMessageSig = msig;
      emit("message_appeared", { messages: msg });
    }
  }
}

function flushMutations(emit) {
  mutationFlushTimer = null;
  var mutations = mutationQueue;
  mutationQueue = [];
  if (mutations.length === 0) return;

  var stateChanges = [];

  for (var mi = 0; mi < mutations.length; mi++) {
    var m = mutations[mi];

    if (m.type === "attributes") {
      var attrName = (m.attributeName || "").toLowerCase();
      var trackedAttrs = ["disabled", "class", "open", "checked", "aria-expanded", "aria-selected", "hidden", "value", "readonly"];
      if (trackedAttrs.indexOf(attrName) >= 0) {
        var el = m.target;
        if (el instanceof HTMLElement) {
          var aiId = el.getAttribute("data-ai-id");
          if (aiId) {
            stateChanges.push({
              type: "state_changed",
              targetId: aiId,
              attribute: attrName,
              value: el.getAttribute(attrName)
            });
          }
        }
      }
    }

    if (m.type === "childList") {
      var parentId = m.target instanceof HTMLElement ? m.target.getAttribute("data-ai-id") : null;
      if (m.addedNodes.length > 0 || m.removedNodes.length > 0) {
        stateChanges.push({
          type: "dom_changed",
          parentId: parentId,
          added: m.addedNodes.length,
          removed: m.removedNodes.length
        });
      }
    }
  }

  if (stateChanges.length > 0) {
    var batch = [];
    for (var si = 0; si < Math.min(stateChanges.length, 20); si++) batch.push(stateChanges[si]);
    emit("state_changed", { changes: batch });
  }
}

function bindObserver(emit) {
  if (observer) observer.disconnect();
  mutationQueue = [];
  if (mutationFlushTimer) {
    clearTimeout(mutationFlushTimer);
    mutationFlushTimer = null;
  }
  if (scanTimer) {
    clearInterval(scanTimer);
    scanTimer = null;
  }

  observer = new MutationObserver(function(mutations) {
    // Keep the delayed legacy batch, but publish semantic changes immediately.
    mutationQueue.push.apply(mutationQueue, mutations);
    flushObservationMutations(mutations, emit);
    if (!mutationFlushTimer) {
      mutationFlushTimer = setTimeout(function() { flushMutations(emit); }, MUTATION_FLUSH_DELAY);
    }
  });

  // Observe the Document, not documentElement: the observer is installed at
  // preload time, before the parser may have created <html>. A Document node
  // is a valid MutationObserver target and keeps working across a late <html>
  // creation; waiting for documentElement would silently drop early nodes.
  observer.observe(document, MUTATION_OPTIONS);

  // Captcha/message scan runs on its own low-frequency timer to avoid
  // blocking the renderer with querySelectorAll during page load.
  scanTimer = setInterval(function() { runScan(emit); }, SCAN_INTERVAL);
  setTimeout(function() { runScan(emit); }, 1000);
}

// ============================================================
// JS error capture
// ============================================================

var oldOnError = null;

function hookJsErrors(emit) {
  oldOnError = window.onerror;
  window.onerror = function(msg, url, line, col, err) {
    emit("js_error", { message: String(msg), url: String(url), line: line, col: col, stack: (err && err.stack ? String(err.stack).slice(0, 300) : "") });
    if (oldOnError) return oldOnError.apply(this, arguments);
    return false;
  };

  window.addEventListener("unhandledrejection", function(ev) {
    var reason = ev.reason;
    var msg = reason instanceof Error ? reason.message : String(reason);
    emit("js_error", { message: msg, type: "unhandledrejection", stack: (reason instanceof Error && reason.stack ? String(reason.stack).slice(0, 300) : "") });
  });
}

// ============================================================
// Public API
// ============================================================

// Preload starts while the parser is still running. SSR-rendered alerts, or
// toasts inserted before DOMContentLoaded, produce no mutation we could see
// (or were already visible before the observer existed), so do one bounded
// scan of the finished initial DOM. emitNoticeOnce suppresses duplicates for
// nodes the mutation path already reported.
function scanInitialNotices(emit) {
  if (activeEmit !== emit) return;
  var found = [];
  try { deepQueryNotices(document, found); } catch (e) { found = []; }
  for (var i = 0; i < found.length; i++) emitNoticeOnce(found[i], emit);
}

function startTracking(callbacks) {
  callbacks = callbacks || {};
  function nullEmit() {}
  var emit = typeof callbacks.onEvent === "function" ? callbacks.onEvent : nullEmit;
  activeEmit = emit;
  if (initialScanListener) {
    document.removeEventListener("DOMContentLoaded", initialScanListener);
    initialScanListener = null;
  }
  bindObserver(emit);
  hookShadowRoots(emit);
  if (!eventListeners) {
    eventListeners = {
      focusin: function(e) { onTrackedFocus(e, emit); },
      focusout: function(e) { onTrackedFocus(e, emit); },
      input: function(e) { onTrackedInput(e, emit); },
      change: function(e) { onTrackedInput(e, emit); },
      invalid: function(e) { onInvalid(e, emit); }
    };
    document.addEventListener("focusin", eventListeners.focusin, true);
    document.addEventListener("focusout", eventListeners.focusout, true);
    document.addEventListener("input", eventListeners.input, true);
    document.addEventListener("change", eventListeners.change, true);
    document.addEventListener("invalid", eventListeners.invalid, true);
  }
  hookJsErrors(emit);
  emit("observation_watcher_ready", { ready: true, coverage: "main-document-and-open-shadow-mutations; initial-visible-notices; native-validation-dialog; native-js-dialogs; beforeunload-block; all-frame-document-navigation" });
  if (document.readyState === "loading") {
    initialScanListener = function() {
      initialScanListener = null;
      scanInitialNotices(emit);
    };
    document.addEventListener("DOMContentLoaded", initialScanListener, { once: true });
  } else {
    scanInitialNotices(emit);
  }
  return { ready: true };
}

// Drain mutations waiting in the browser's observer queue before a main-process
// action guard runs. The bridge ACK follows the emitted IPC events from this
// same sender, so those events are visible before the flush acknowledgement.
function flushTracking() {
  if (!observer || !activeEmit) return { ready: false, pending: 0 };
  var pending = [];
  try { pending = observer.takeRecords() || []; } catch (e) { pending = []; }
  for (var i = 0; i < shadowObservers.length; i++) {
    try { pending.push.apply(pending, shadowObservers[i].takeRecords() || []); } catch (e) {}
  }
  if (pending.length) {
    mutationQueue.push.apply(mutationQueue, pending);
    flushObservationMutations(pending, activeEmit);
    if (!mutationFlushTimer) {
      mutationFlushTimer = setTimeout(function() { flushMutations(activeEmit); }, MUTATION_FLUSH_DELAY);
    }
  }
  return { ready: true, pending: pending.length };
}

function stopTracking() {
  if (initialScanListener) {
    document.removeEventListener("DOMContentLoaded", initialScanListener);
    initialScanListener = null;
  }
  if (observer) {
    observer.disconnect();
    observer = null;
  }
  for (var si = 0; si < shadowObservers.length; si++) {
    try { shadowObservers[si].disconnect(); } catch (e) {}
  }
  shadowObservers = [];
  observedShadowRoots = new WeakSet();
  if (eventListeners) {
    document.removeEventListener("focusin", eventListeners.focusin, true);
    document.removeEventListener("focusout", eventListeners.focusout, true);
    document.removeEventListener("input", eventListeners.input, true);
    document.removeEventListener("change", eventListeners.change, true);
    document.removeEventListener("invalid", eventListeners.invalid, true);
    eventListeners = null;
  }
  activeEmit = null;
  noticeDedupe.clear();
  mutationQueue = [];
  if (mutationFlushTimer) {
    clearTimeout(mutationFlushTimer);
    mutationFlushTimer = null;
  }
  if (scanTimer) {
    clearInterval(scanTimer);
    scanTimer = null;
  }
  if (oldOnError !== null) {
    window.onerror = oldOnError;
    oldOnError = null;
  }
}

module.exports = { startTracking, flushTracking, stopTracking };
