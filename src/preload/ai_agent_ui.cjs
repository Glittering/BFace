'use strict';

// 豆包聊天页里的 BFace 常驻会话控件。
//
// 按钮贴在豆包标题栏「收起侧栏 / 新建」按钮的右边，默认只占一个标题栏按钮的
// 位置；点击才展开面板。它属于 preload（isolated world），页面脚本拿不到
// ipcRenderer，也拿不到 closed ShadowRoot；点击只向主进程发意图，业务状态始终
// 由主进程按 sender 反查 tab 后维护。

const aiProviders = require('../shared/ai_providers.cjs');

const HOST_ID = '__bface_agent_ui__';
const VIEWPORT_INSET = 16;
const LIGHT_FG = [28, 28, 30];
const DARK_FG = [244, 243, 239];

function parseCssRgb(value) {
  const match = /^rgba?\(([^)]+)\)$/i.exec(String(value || '').trim());
  if (!match) return null;
  const parts = match[1].replace(/\//g, ' ').split(/[,\s]+/).filter(Boolean);
  if (parts.length < 3) return null;
  const channel = (token) => token.endsWith('%')
    ? Number(token.slice(0, -1)) * 2.55
    : Number(token);
  const alpha = parts[3] === undefined ? 1 : (parts[3].endsWith('%')
    ? Number(parts[3].slice(0, -1)) / 100
    : Number(parts[3]));
  const rgb = parts.slice(0, 3).map(channel);
  if (!rgb.every(Number.isFinite) || !Number.isFinite(alpha)) return null;
  return [rgb[0], rgb[1], rgb[2], Math.max(0, Math.min(1, alpha))].map((n, i) => (
    i < 3 ? Math.max(0, Math.min(255, n)) : n
  ));
}

function relativeLuminance(rgb) {
  const linear = rgb.slice(0, 3).map((value) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastRatio(a, b) {
  const high = Math.max(a, b);
  const low = Math.min(a, b);
  return (high + 0.05) / (low + 0.05);
}

function themeForBackdrop(rgb) {
  const backdrop = relativeLuminance(rgb);
  const light = contrastRatio(backdrop, relativeLuminance(LIGHT_FG));
  const dark = contrastRatio(backdrop, relativeLuminance(DARK_FG));
  return dark > light ? 'dark' : 'light';
}

function backdropColor(host, view) {
  if (!host || !view || typeof view.getComputedStyle !== 'function') return null;
  const layers = [];
  for (let node = host.parentElement; node; node = node.parentElement) {
    let style = null;
    try { style = view.getComputedStyle(node); } catch (_) { break; }
    const color = parseCssRgb(style && style.backgroundColor);
    if (!color || color[3] <= 0) continue;
    layers.push(color);
  }
  if (!layers.length) return null;
  // 从最远的祖先向宿主方向叠：半透明标题栏压在页面主背景上时，仍能得到实际看到的颜色。
  let result = [255, 255, 255];
  for (let i = layers.length - 1; i >= 0; i -= 1) {
    const alpha = layers[i][3];
    result = result.map((channel, at) => layers[i][at] * alpha + channel * (1 - alpha));
  }
  return result;
}

const SHADOW_CSS = `
:host {
  all: initial;
  /* ChatGPT 的顶栏是 Electron 窗口拖拽区（-webkit-app-region: drag）。落在
     里面的控件必须显式退出拖拽区，否则真实鼠标会被当作拖窗口而不是点击。 */
  -webkit-app-region: no-drag;
  /* 主题由脚本按宿主页控件所在位置的实际背景亮度选择，不跟随系统偏好。 */
  color-scheme: light;
  display: inline-flex;
  align-items: center;
  flex: 0 0 auto;
  position: relative;
  z-index: 60;
  margin-left: 8px;
  width: auto;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  font-size: 12px;
  line-height: 1.35;
  letter-spacing: 0;
  --bf-bg: #ffffff;
  --bf-fg: #1c1c1e;
  --bf-muted: rgba(28, 28, 30, .58);
  --bf-line: rgba(28, 28, 30, .10);
  --bf-soft: rgba(78, 110, 242, .08);
  --bf-live: #1a8a58;
  --bf-live-line: rgba(31, 163, 107, .46);
  --bf-live-bg: rgba(31, 163, 107, .12);
  --bf-busy: #b67316;
}
:host([data-bf-theme="dark"]) {
  color-scheme: dark;
  --bf-bg: #1b1c20;
  --bf-fg: #f4f3ef;
  --bf-muted: rgba(244, 243, 239, .56);
  --bf-line: rgba(255, 255, 255, .12);
  --bf-soft: rgba(132, 153, 255, .16);
  --bf-live: #8fe3b8;
  --bf-live-line: rgba(111, 211, 157, .46);
  --bf-live-bg: rgba(111, 211, 157, .16);
  --bf-busy: #f1b85a;
}
* { box-sizing: border-box; }
.root { position: relative; display: inline-flex; align-items: center; }
.trigger {
  height: 32px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0 9px;
  border: 1px solid var(--bf-line);
  border-radius: 8px;
  background: color-mix(in srgb, var(--bf-fg) 4%, transparent);
  color: var(--bf-fg);
  font: inherit;
  font-size: 12px;
  white-space: nowrap;
  cursor: pointer;
}
.trigger:hover {
  background: color-mix(in srgb, var(--bf-fg) 8%, transparent);
  border-color: color-mix(in srgb, var(--bf-fg) 18%, transparent);
}
.trigger.is-live {
  border-color: var(--bf-live-line);
  background: var(--bf-live-bg);
}
.trigger.is-live:hover { background: var(--bf-live-bg); }
.trigger:focus-visible, .panel button:focus-visible {
  outline: 2px solid #4e6ef2;
  outline-offset: 2px;
}
.logo {
  width: 20px;
  height: 20px;
  flex: 0 0 20px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  color: #fff;
  background: linear-gradient(150deg, #f78643, #de5423);
  font-size: 12px;
  font-weight: 700;
}
.name { font-size: 12px; font-weight: 650; letter-spacing: .01em; }
.dot {
  width: 6px; height: 6px; flex: 0 0 6px; border-radius: 50%;
  background: #a1a1a6; margin-left: 1px;
}
.trigger.is-live .dot { background: #26b36b; box-shadow: 0 0 0 2px rgba(38, 179, 107, .18); }
.trigger.is-busy .dot { background: #e99b2d; }
.chip { margin-left: 1px; color: var(--bf-muted); font-size: 11px; }
.trigger.is-live .chip { color: var(--bf-live); font-weight: 600; }
.trigger.is-busy .chip { color: var(--bf-busy); }
.caret { margin-left: -2px; color: var(--bf-muted); font-size: 9px; line-height: 1; }
.panel {
  position: absolute;
  left: 0;
  top: calc(100% + 8px);
  width: 258px;
  max-width: calc(100vw - ${VIEWPORT_INSET * 2}px);
  max-height: calc(100vh - 72px);
  overflow: auto;
  padding: 0 11px 11px;
  color: var(--bf-fg);
  background: var(--bf-bg);
  border: 1px solid var(--bf-line);
  border-radius: 12px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, .22), 0 2px 6px rgba(0, 0, 0, .08);
}
.panel[hidden] { display: none; }
.panel-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 0 8px;
  border-bottom: 1px solid var(--bf-line);
}
.panel-title { flex: 0 0 auto; font-size: 12px; font-weight: 650; white-space: nowrap; }
.panel-meta {
  margin-left: auto; min-width: 0;
  display: flex; align-items: center; gap: 5px;
  color: var(--bf-muted); font-size: 11px;
}
.panel-state { flex: 0 0 auto; color: var(--bf-muted); white-space: nowrap; }
.panel-state.is-live { color: var(--bf-live); font-weight: 600; }
.panel-state.is-busy { color: var(--bf-busy); }
.target-sep { flex: 0 0 auto; opacity: .5; }
.target-name {
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  color: var(--bf-fg); opacity: .66; min-width: 0;
}
.status {
  margin-top: 7px;
  min-height: 30px;
  padding: 7px 8px;
  border-radius: 7px;
  background: var(--bf-soft);
  color: var(--bf-fg);
  font-size: 11px;
  line-height: 1.45;
  word-break: break-word;
}
.meta {
  display: flex; align-items: center; justify-content: space-between;
  margin-top: 7px; color: var(--bf-muted); font-size: 10px;
}
.actions { display: flex; gap: 7px; margin-top: 9px; }
.actions button {
  flex: 1 1 0;
  min-width: 0;
  height: 29px;
  border-radius: 7px;
  padding: 0 8px;
  font-family: inherit;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  border: 1px solid var(--bf-line);
  background: transparent;
  color: var(--bf-fg);
}
.actions button:hover { background: var(--bf-soft); }
.actions button.primary { border-color: transparent; color: #fff; background: #4e6ef2; }
.actions button.primary:hover { background: #3f5edb; }
.actions button.is-on { color: #d34c3f; border-color: rgba(211, 76, 63, .35); }
.actions button.is-on:hover { background: rgba(211, 76, 63, .08); }
.pacing {
  display: flex; align-items: center; gap: 6px;
  margin-top: 9px;
}
.pacing-label { color: var(--bf-muted); font-size: 10px; white-space: nowrap; }
.pacing-range { display: flex; align-items: center; gap: 4px; margin-left: auto; }
.pacing input {
  width: 58px; height: 26px; padding: 0 5px;
  border: 1px solid var(--bf-line); border-radius: 6px;
  background: transparent; color: var(--bf-fg);
  font: inherit; font-size: 11px; font-variant-numeric: tabular-nums; text-align: center;
}
.pacing input:focus { outline: 2px solid #4e6ef2; outline-offset: 1px; }
.pacing-sep { color: var(--bf-muted); font-size: 12px; line-height: 1; }
.pacing-unit { color: var(--bf-muted); font-size: 10px; }
.pacing-hint { margin-top: 5px; color: var(--bf-muted); font-size: 10px; line-height: 1.4; }
.pacing-hint.is-error { color: #c2412d; }
.permissions { display: flex; gap: 6px; margin-top: 8px; }
.perm {
  flex: 1 1 0; min-width: 0; height: 28px;
  display: inline-flex; align-items: center; gap: 6px;
  padding: 0 8px;
  border: 1px solid var(--bf-line); border-radius: 7px;
  background: transparent; color: var(--bf-fg);
  font: inherit; font-size: 11px; white-space: nowrap; cursor: pointer;
}
.perm:hover { background: var(--bf-soft); }
.perm-box {
  width: 12px; height: 12px; flex: 0 0 12px;
  display: inline-flex; align-items: center; justify-content: center;
  border: 1.5px solid color-mix(in srgb, var(--bf-fg) 32%, transparent);
  border-radius: 3px;
}
.perm-box::after {
  content: ''; width: 3px; height: 7px;
  border: solid #fff; border-width: 0 1.5px 1.5px 0;
  transform: translateY(-1px) rotate(45deg);
  opacity: 0;
}
.perm.is-on { border-color: rgba(78, 110, 242, .4); background: var(--bf-soft); }
.perm.is-on .perm-box { border-color: #4e6ef2; background: #4e6ef2; }
.perm.is-on .perm-box::after { opacity: 1; }
@media (prefers-reduced-motion: no-preference) {
  .trigger, .dot { transition: background .18s ease; }
}
`;

const SHADOW_HTML = `
<div class="root">
  <button type="button" class="trigger" data-role="trigger" data-act="panel"
    aria-haspopup="dialog" aria-expanded="false" aria-label="BFace 双面，未监听，打开监听面板">
    <span class="logo" aria-hidden="true">B</span>
    <span class="name">BFace 双面</span>
    <span class="dot" aria-hidden="true"></span>
    <span class="chip" data-role="chip">未监听</span>
    <span class="caret" aria-hidden="true">▾</span>
  </button>
  <div class="panel" data-role="panel" role="dialog" aria-label="BFace 双面监听" hidden>
    <div class="panel-head">
      <span class="panel-title">BFace 监听</span>
      <span class="panel-meta">
        <span class="panel-state" data-role="chip">未监听</span>
        <span class="target-sep" aria-hidden="true">·</span>
        <span class="target-name" data-role="target">—</span>
      </span>
    </div>
    <div class="status" data-role="status" role="status" aria-live="polite">未监听</div>
    <div class="pacing">
      <span class="pacing-label">发送间隔</span>
      <div class="pacing-range">
        <input type="text" inputmode="decimal" autocomplete="off" spellcheck="false"
          data-role="sendMin" aria-label="最小发送间隔（秒）" value="0.00">
        <span class="pacing-sep" aria-hidden="true">–</span>
        <input type="text" inputmode="decimal" autocomplete="off" spellcheck="false"
          data-role="sendMax" aria-label="最大发送间隔（秒）" value="0.00">
        <span class="pacing-unit">秒</span>
      </div>
    </div>
    <div class="pacing-hint" data-role="pacingHint">0 秒 = 不等待；精确到 0.01 秒</div>
    <div class="permissions">
      <button type="button" class="perm" data-act="system_toggle" data-role="systemToggle" aria-pressed="true">
        <span class="perm-box" aria-hidden="true"></span><span>操作双面</span>
      </button>
      <button type="button" class="perm" data-act="computer_toggle" data-role="computerToggle" aria-pressed="true">
        <span class="perm-box" aria-hidden="true"></span><span>操作电脑</span>
      </button>
    </div>
    <div class="meta">
      <span data-role="steps">尚未执行工具</span>
      <span data-role="hint">先开始监听，再手动注入提示词</span>
    </div>
    <div class="actions">
      <button type="button" class="primary" data-act="inject" data-role="inject">注入提示词</button>
      <button type="button" data-act="toggle" data-role="toggle">开始监听</button>
    </div>
  </div>
</div>
`;

function makeState(providerId) {
  return {
    providerId: providerId || '',
    listening: false,
    injected: false,
    busy: false,
    steps: 0,
    toolCalls: 0,
    systemEnabled: true,
    computerEnabled: true,
    status: '未监听',
    target: null,
    targetCount: 0,
    error: '',
    sendMin: 0,
    sendMax: 0,
    pacingError: '',
  };
}

function isInsideSidebar(el, selector) {
  try {
    return !!(selector && el && typeof el.closest === 'function' && el.closest(selector));
  } catch (_) {
    return false;
  }
}

/**
 * 豆包标题栏的插入点：在“收起侧栏/新建对话”所在的左容器右侧，且作为标题栏
 * 的直接子节点（不能放进带 overflow-hidden 的按钮组，否则展开面板会被裁掉）。
 */
function hasLayoutBox(el) {
  try {
    const rect = el && typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null;
    return !!(rect && rect.width > 0 && rect.height > 0);
  } catch (_) {
    return false;
  }
}

function findHeaderAnchor(doc, options) {
  if (!doc || typeof doc.querySelectorAll !== 'function') return null;
  const config = options && typeof options === 'object' ? options : {};
  // 新对话空页面没有标题栏的「新建对话」图标，只有侧栏开关；普通对话两个都在。
  // 侧栏开关是两态共同拥有的那个锚点，所以先找它，再用新建按钮兜底。两个
  // 都是标题栏左组的成员，不需要依赖某一个图标是否出现。
  const selectors = Array.isArray(config.headerAnchorSelectors) && config.headerAnchorSelectors.length
    ? config.headerAnchorSelectors
    : [
        '[data-testid="siderbar_close_btn"]',
        '[data-testid="siderbar_closed_status_btn"]',
        '[data-testid="create_conversation_button"]',
      ];
  const headerSelector = config.headerSelector || '[class*="h-header-height"]';
  const sidebarSelector = config.sidebarSelector || '[data-testid="sidebar-skills"]';
  let fallback = null;
  let visible = null;
  for (const selector of selectors) {
    const nodes = Array.from(doc.querySelectorAll(selector));
    for (const node of nodes) {
      if (isInsideSidebar(node, sidebarSelector)) continue;
      let found = null;
      try { found = typeof node.closest === 'function' ? node.closest(headerSelector) : null; } catch (_) {}
      if (!found) continue;
      let after = node;
      for (let i = 0; i < 7 && after && after.parentElement; i++) {
        if (after.parentElement === found) break;
        after = after.parentElement;
      }
      if (!after || !after.parentElement || after.parentElement !== found) continue;
      const spot = { header: found, after };
      if (!fallback) fallback = spot;
      // ChatGPT 登录态新聊天会同时留着旧 header 的 0×0 壳和真正可见的 header。
      // 有排版时优先有尺寸的 header；测试环境没有排版引擎时仍用第一个候选。
      if (hasLayoutBox(found)) {
        visible = spot;
        break;
      }
    }
    if (visible) break;
  }
  return visible || fallback;
}

function createAiAgentUi({ doc, ipc, providerId, initial }) {
  if (!doc || !ipc) return null;
  if (doc.getElementById(HOST_ID)) return null;
  const providerConfig = aiProviders.getAiProvider(providerId);
  const anchor = findHeaderAnchor(doc, providerConfig && providerConfig.agentUi);
  if (!anchor) return null;

  const host = doc.createElement('div');
  host.id = HOST_ID;
  host.setAttribute('data-bface-agent-ui', '1');
  const shadow = host.attachShadow({ mode: 'closed' });
  const style = doc.createElement('style');
  style.textContent = SHADOW_CSS;
  shadow.appendChild(style);
  const hostGapLeft = Number(providerConfig && providerConfig.agentUi && providerConfig.agentUi.hostGapLeft) || 0;
  const wrap = doc.createElement('div');
  wrap.innerHTML = SHADOW_HTML;
  shadow.appendChild(wrap);

  const el = {
    root: wrap.querySelector('.root'),
    trigger: wrap.querySelector('[data-role="trigger"]'),
    panel: wrap.querySelector('[data-role="panel"]'),
    chip: wrap.querySelector('[data-role="chip"]'),
    panelState: wrap.querySelector('.panel-state'),
    target: wrap.querySelector('[data-role="target"]'),
    status: wrap.querySelector('[data-role="status"]'),
    steps: wrap.querySelector('[data-role="steps"]'),
    hint: wrap.querySelector('[data-role="hint"]'),
    inject: wrap.querySelector('[data-act="inject"]'),
    toggle: wrap.querySelector('[data-act="toggle"]'),
    systemToggle: wrap.querySelector('[data-act="system_toggle"]'),
    computerToggle: wrap.querySelector('[data-act="computer_toggle"]'),
    sendMin: wrap.querySelector('[data-role="sendMin"]'),
    sendMax: wrap.querySelector('[data-role="sendMax"]'),
    pacingHint: wrap.querySelector('[data-role="pacingHint"]'),
  };

  let state = Object.assign(makeState(providerId), initial && typeof initial === 'object' ? initial : {});
  let panelOpen = false;
  let editingPacing = false;

  function viewportWidth() {
    return Number((doc.documentElement && doc.documentElement.clientWidth)
      || (doc.defaultView && doc.defaultView.innerWidth) || 0);
  }

  function refreshTheme() {
    let theme = null;
    try {
      const color = backdropColor(host, doc.defaultView);
      if (color) theme = themeForBackdrop(color);
    } catch (_) { /* 页面更换 DOM 时下一拍再读 */ }
    if (!theme) {
      try {
        const view = doc.defaultView;
        theme = view && typeof view.matchMedia === 'function'
          && view.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
      } catch (_) { theme = 'light'; }
    }
    if (host.getAttribute('data-bf-theme') !== theme) host.setAttribute('data-bf-theme', theme);
  }

  function placeHost() {
    // 先去掉自己的修正再量：margin 会改变宿主几何，拿加过 margin 的右缘判断
    // 会反复加、清。以站点排版的原始位置为准，钳制才幂等。
    host.style.marginLeft = hostGapLeft > 0 ? hostGapLeft + 'px' : '';
    host.style.marginRight = '';
    const rect = host.getBoundingClientRect();
    const width = viewportWidth();
    if (!(rect.width > 0) || !(width > 0)) return;
    const overshoot = rect.right - (width - VIEWPORT_INSET);
    if (overshoot > 0) host.style.marginRight = overshoot + 'px';
  }

  function placePanel() {
    if (!panelOpen) return;
    // 恢复 CSS 的默认左对齐再量：这样反复开关或状态刷新都不会把偏移累加。
    el.panel.style.left = '';
    const rect = el.panel.getBoundingClientRect();
    const width = viewportWidth();
    if (!(rect.width > 0) || !(width > 0)) return;
    const maxLeft = Math.max(VIEWPORT_INSET, width - VIEWPORT_INSET - rect.width);
    const left = Math.min(Math.max(rect.left, VIEWPORT_INSET), maxLeft);
    el.panel.style.left = (left - rect.left) + 'px';
  }

  function refreshLayout() {
    refreshTheme();
    placeHost();
    if (panelOpen) placePanel();
  }

  function render(next) {
    if (next && typeof next === 'object') state = Object.assign(makeState(providerId), next);
    el.trigger.classList.toggle('is-live', !!state.listening);
    el.trigger.classList.toggle('is-busy', !!state.busy);
    el.panel.hidden = !panelOpen;
    el.trigger.setAttribute('aria-expanded', panelOpen ? 'true' : 'false');

    const chipText = state.busy ? '处理中' : (state.listening ? '监听中' : '未监听');
    el.chip.textContent = chipText;
    el.panelState.textContent = chipText;
    el.panelState.classList.toggle('is-live', !!state.listening && !state.busy);
    el.panelState.classList.toggle('is-busy', !!state.busy);
    el.trigger.title = state.status || chipText;
    el.trigger.setAttribute('aria-label', 'BFace 双面，' + (state.status || chipText) + '，打开监听面板');
    el.status.textContent = state.status || (state.listening ? '监听中' : '未监听');
    el.steps.textContent = Number(state.steps) > 0
      ? '已处理 ' + Number(state.steps) + ' 步'
      : '尚未执行工具';

    const target = state.target;
    el.target.textContent = target ? (target.title || target.url || '未命名页面') : '未找到可操作页';
    el.target.title = target ? (target.title ? target.title + ' ' + (target.url || '') : target.url || '') : '';

    el.inject.textContent = state.injected ? '再次注入' : '注入提示词';
    el.toggle.textContent = state.listening ? '停止监听' : '开始监听';
    el.toggle.classList.toggle('is-on', !!state.listening);
    el.toggle.setAttribute('aria-pressed', state.listening ? 'true' : 'false');
    el.systemToggle.classList.toggle('is-on', !!state.systemEnabled);
    el.systemToggle.setAttribute('aria-pressed', state.systemEnabled ? 'true' : 'false');
    el.systemToggle.title = '操作双面：允许当前对话通过 BFace 在本机执行命令（你的用户权限）；默认开启，仅本次 BFace 标签会话有效，可随时关闭';
    el.computerToggle.classList.toggle('is-on', !!state.computerEnabled);
    el.computerToggle.setAttribute('aria-pressed', state.computerEnabled ? 'true' : 'false');
    el.computerToggle.title = '操作电脑：允许当前对话读取窗口/无障碍树并用鼠标键盘操作本机应用；截图会附到当前对话；默认开启，仅本次 BFace 标签会话有效，可随时关闭';
    el.hint.textContent = state.listening
      ? (state.injected ? '监听不会因一次任务完成而停止' : '请手动注入提示词')
      : '先开始监听，再手动注入提示词';
    if (!editingPacing && !state.pacingError) {
      el.sendMin.value = (Number(state.sendMin) || 0).toFixed(2);
      el.sendMax.value = (Number(state.sendMax) || 0).toFixed(2);
    }
    const min = Number(state.sendMin) || 0;
    const max = Number(state.sendMax) || 0;
    if (state.pacingError) {
      el.pacingHint.textContent = state.pacingError;
      el.pacingHint.classList.add('is-error');
    } else if (!(max > 0)) {
      el.pacingHint.textContent = '0 秒 = 不等待；精确到 0.01 秒';
      el.pacingHint.classList.remove('is-error');
    } else {
      el.pacingHint.textContent = min === max
        ? '每次发送前等待 ' + max.toFixed(2) + ' 秒'
        : '每次发送前等待 ' + min.toFixed(2) + '–' + max.toFixed(2) + ' 秒';
      el.pacingHint.classList.remove('is-error');
    }
    if (!panelOpen) el.panel.style.left = '';
    refreshLayout();
  }

  function send(action, extra) {
    try {
      ipc.send('ai:agent-ui', Object.assign({ action }, extra && typeof extra === 'object' ? extra : {}));
    } catch (_) { /* 页面正在销毁时忽略 */ }
  }

  function savePacing() {
    send('set_pacing', {
      min: el.sendMin.value.trim(),
      max: el.sendMax.value.trim(),
    });
  }

  function onClick(event) {
    const target = event && event.target;
    if (!target || typeof target.closest !== 'function') return;
    const button = target.closest('button[data-act]');
    if (!button) return;
    const act = button.getAttribute('data-act');
    event.preventDefault();
    event.stopPropagation();
    if (act === 'panel') {
      panelOpen = !panelOpen;
      render();
      return;
    }
    if (act === 'toggle') {
      send(state.listening ? 'listen_off' : 'listen_on');
      return;
    }
    if (act === 'inject') send(act);
    if (act === 'system_toggle') send(state.systemEnabled ? 'system_off' : 'system_on');
    if (act === 'computer_toggle') send(state.computerEnabled ? 'computer_off' : 'computer_on');
  }

  function onState(_event, next) {
    if (!next || typeof next !== 'object') return;
    if (state.providerId && next.providerId && state.providerId !== next.providerId) return;
    render(next);
  }

  function onDocClick(event) {
    if (!panelOpen) return;
    let path = [];
    try { path = typeof event.composedPath === 'function' ? event.composedPath() : []; } catch (_) {}
    if (path.indexOf(host) !== -1) return;
    if (!path.length) {
      try { if (host.contains(event.target)) return; } catch (_) {}
    }
    panelOpen = false;
    render();
  }

  function onDocKey(event) {
    if (!panelOpen) return;
    if (String(event.key || '') === 'Escape') {
      panelOpen = false;
      render();
    }
  }

  function onResize() {
    refreshLayout();
  }

  wrap.addEventListener('click', onClick);
  wrap.addEventListener('focusin', () => { editingPacing = true; });
  wrap.addEventListener('focusout', () => { editingPacing = false; });
  wrap.addEventListener('change', (event) => {
    if (event.target === el.sendMin || event.target === el.sendMax) savePacing();
  });
  wrap.addEventListener('keydown', (event) => {
    if (String(event.key || '') !== 'Enter') return;
    if (event.target !== el.sendMin && event.target !== el.sendMax) return;
    event.preventDefault();
    event.target.blur();
  });
  doc.addEventListener('click', onDocClick, true);
  doc.addEventListener('keydown', onDocKey, true);
  if (doc.defaultView) doc.defaultView.addEventListener('resize', onResize);
  ipc.on('ai:agent-ui-state', onState);
  anchor.header.insertBefore(host, anchor.after.nextSibling);
  render();
  send('hello');

  return {
    host,
    shadow,
    elements: el,
    getState: () => state,
    setState: render,
    refreshLayout,
    destroy: () => {
      try { doc.removeEventListener('click', onDocClick, true); } catch (_) {}
      try { doc.removeEventListener('keydown', onDocKey, true); } catch (_) {}
      try { if (doc.defaultView) doc.defaultView.removeEventListener('resize', onResize); } catch (_) {}
      try { ipc.removeListener('ai:agent-ui-state', onState); } catch (_) { /* 兼容没有 removeListener 的测试桩 */ }
      try { host.remove(); } catch (_) { /* 已移除 */ }
    },
  };
}

function maybeAgentHost(w) {
  try {
    const host = String((w.location && w.location.hostname) || '').toLowerCase();
    if (!host) return false;
    for (const row of aiProviders.listAiProviders()) {
      if (!row.agent) continue;
      const p = aiProviders.getAiProvider(row.id);
      if (!p) continue;
      try {
        if (new URL(p.chatUrl).hostname.toLowerCase() === host) return true;
      } catch (_) { /* 忽略坏配置 */ }
    }
  } catch (_) { /* 忽略 */ }
  return false;
}

function installAiAgentUi({ ipc, win, doc } = {}) {
  const w = win || (typeof window !== 'undefined' ? window : null);
  const d = doc || (w && w.document) || (typeof document !== 'undefined' ? document : null);
  if (!w || !d || !ipc) return null;
  try { if (w.top !== w) return null; } catch (_) { /* 跨域 frame 不挂 */ }
  // 其它站点一个 DOM 观察器、一个定时器都不要装。
  if (!maybeAgentHost(w)) return null;

  let mounted = null;
  let scheduled = false;
  let scheduledTimer = null;
  let destroyed = false;
  let observer = null;
  let themeMedia = null;
  let lastHref = '';
  try { lastHref = String((w.location && w.location.href) || ''); } catch (_) { /* 忽略 */ }

  function currentProvider() {
    try { return aiProviders.getAgentProviderForUrl(w.location && w.location.href || ''); } catch (_) { return null; }
  }

  function apply() {
    if (destroyed) return;
    const provider = currentProvider();
    let href = '';
    try { href = String((w.location && w.location.href) || ''); } catch (_) { /* 忽略 */ }
    if (href && href !== lastHref) {
      lastHref = href;
      // pushState/replaceState do not fire the Navigation API event. The DOM
      // observer still schedules this after the route has rendered and the URL
      // has committed, so this is the reliable point to ask the main process
      // to reclassify the idle session.
      if (provider) {
        try { ipc.send('ai:agent-ui', { action: 'hello' }); } catch (_) { /* 页面正在销毁 */ }
      }
    }
    if (mounted) {
      if (!provider) {
        mounted.host.style.display = 'none';
        return;
      }
      mounted.host.style.display = '';
      if (!mounted.host.isConnected) {
        const spot = findHeaderAnchor(d, provider && provider.agentUi);
        if (spot) spot.header.insertBefore(mounted.host, spot.after.nextSibling);
      } else if (!hasLayoutBox(mounted.host)) {
        // SPA 的新聊天重渲染可能留下已经折叠的旧 header：host 还 connected，但
        // 它所在的 header 已 0×0。此时要主动找另一个可见 header，不能只在
        // isConnected 为 false 时重新挂。
        const spot = findHeaderAnchor(d, provider && provider.agentUi);
        if (spot && hasLayoutBox(spot.header)
            && (mounted.host.parentElement !== spot.header || mounted.host.previousElementSibling !== spot.after)) {
          spot.header.insertBefore(mounted.host, spot.after.nextSibling);
        }
      }
      mounted.refreshLayout();
      return;
    }
    if (!provider) return;
    mounted = createAiAgentUi({ doc: d, ipc, providerId: provider.id });
  }

  function schedule() {
    if (destroyed || scheduled) return;
    scheduled = true;
    scheduledTimer = w.setTimeout(() => {
      scheduled = false;
      scheduledTimer = null;
      if (destroyed) return;
      try { apply(); } catch (_) { /* 页面重排时下一拍再试 */ }
    }, 80);
  }

  function onNavigate() {
    schedule();
  }

  function onMutations(records) {
    const relevant = (records || []).some((record) => {
      if (!record || record.type !== 'attributes') return true;
      // 主题切换通常只改 html/body 上的 class/style/data-theme；只对宿主祖先
      // 的属性变化重算，忽略宿主自己写入的 margin/主题标记，避免自激循环。
      let node = mounted && mounted.host && mounted.host.parentElement;
      for (; node; node = node.parentElement) {
        if (node === record.target) return true;
      }
      return false;
    });
    if (relevant) schedule();
  }

  if (d.readyState === 'loading') {
    d.addEventListener('DOMContentLoaded', apply, { once: true });
  } else {
    apply();
  }

  try {
    // Use the page's constructor: in tests (and isolated worlds generally) the
    // Node-global MutationObserver is not the same object as window's.
    observer = new w.MutationObserver(onMutations);
    observer.observe(d.documentElement || d, { childList: true, subtree: true, attributes: true });
  } catch (_) { /* 无 MutationObserver 时靠初始挂载与导航事件 */ }

  try {
    if (w.navigation && typeof w.navigation.addEventListener === 'function') {
      w.navigation.addEventListener('navigate', onNavigate);
    }
  } catch (_) { /* 旧内核没有 Navigation API */ }
  try {
    if (typeof w.matchMedia === 'function') {
      themeMedia = w.matchMedia('(prefers-color-scheme: dark)');
      if (themeMedia && typeof themeMedia.addEventListener === 'function') {
        themeMedia.addEventListener('change', onNavigate);
      } else if (themeMedia && typeof themeMedia.addListener === 'function') {
        themeMedia.addListener(onNavigate);
      }
    }
  } catch (_) { /* 没有系统主题事件时，DOM 变化仍会重算 */ }
  try { w.addEventListener('popstate', onNavigate); } catch (_) { /* 忽略 */ }

  return {
    get mounted() { return mounted; },
    destroy() {
      destroyed = true;
      if (scheduledTimer) {
        try { w.clearTimeout(scheduledTimer); } catch (_) { /* 已销毁 */ }
        scheduledTimer = null;
      }
      scheduled = false;
      if (observer) { try { observer.disconnect(); } catch (_) {} observer = null; }
      try {
        if (w.navigation && typeof w.navigation.removeEventListener === 'function') {
          w.navigation.removeEventListener('navigate', onNavigate);
        }
      } catch (_) { /* 旧内核 */ }
      try { w.removeEventListener('popstate', onNavigate); } catch (_) { /* 忽略 */ }
      if (themeMedia) {
        try {
          if (typeof themeMedia.removeEventListener === 'function') {
            themeMedia.removeEventListener('change', onNavigate);
          } else if (typeof themeMedia.removeListener === 'function') {
            themeMedia.removeListener(onNavigate);
          }
        } catch (_) { /* 已销毁 */ }
        themeMedia = null;
      }
      if (mounted) mounted.destroy();
      mounted = null;
    },
  };
}

module.exports = {
  HOST_ID,
  findHeaderAnchor,
  createAiAgentUi,
  installAiAgentUi,
};
