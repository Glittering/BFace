'use strict';

// 豆包聊天页里的 BFace 常驻会话控件。
//
// 只属于 preload（isolated world）。页面脚本拿不到 ipcRenderer，也拿不到这里的
// ShadowRoot；按钮发出的动作由主进程按 sender 反查 tab。控件不承载任何业务状态，
// 主进程才是监听/注入/取消的唯一真相。

const aiProviders = require('../shared/ai_providers.cjs');

const HOST_ID = '__bface_agent_ui__';

const SHADOW_CSS = `
:host {
  all: initial;
  position: fixed;
  right: 18px;
  top: 64px;
  z-index: 2147483647;
  display: block;
  width: 258px;
  max-width: calc(100vw - 32px);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
}
* { box-sizing: border-box; }
.card {
  --bf-bg: #ffffff;
  --bf-fg: #1c1c1e;
  --bf-muted: rgba(28, 28, 30, .58);
  --bf-line: rgba(28, 28, 30, .10);
  --bf-soft: rgba(78, 110, 242, .08);
  color: var(--bf-fg);
  background: var(--bf-bg);
  border: 1px solid var(--bf-line);
  border-radius: 12px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, .18), 0 2px 6px rgba(0, 0, 0, .06);
  overflow: hidden;
  font-size: 12px;
  line-height: 1.35;
  letter-spacing: 0;
}
@media (prefers-color-scheme: dark) {
  .card {
    --bf-bg: #1b1c20;
    --bf-fg: #f4f3ef;
    --bf-muted: rgba(244, 243, 239, .56);
    --bf-line: rgba(255, 255, 255, .12);
    --bf-soft: rgba(132, 153, 255, .16);
    box-shadow: 0 12px 32px rgba(0, 0, 0, .44), 0 2px 6px rgba(0, 0, 0, .25);
  }
}
.top {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 10px 8px 11px;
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
  background: #a1a1a6; margin-left: 2px;
}
.card.is-live .dot { background: #26b36b; box-shadow: 0 0 0 2px rgba(38, 179, 107, .18); }
.card.is-busy .dot { background: #e99b2d; }
.state-chip {
  margin-left: auto;
  color: var(--bf-muted);
  font-size: 11px;
  white-space: nowrap;
}
.fold {
  flex: 0 0 auto;
  width: 20px; height: 20px;
  border: 0; border-radius: 6px;
  background: transparent; color: var(--bf-muted);
  cursor: pointer; padding: 0; font-size: 15px; line-height: 20px;
}
.fold:hover { background: var(--bf-soft); color: var(--bf-fg); }
.body { padding: 0 11px 11px; border-top: 1px solid var(--bf-line); }
.card.is-collapsed .body { display: none; }
.target-row {
  display: flex; align-items: center; gap: 6px;
  padding: 9px 0 0;
  color: var(--bf-muted);
  font-size: 11px;
}
.target-label { flex: 0 0 auto; }
.target-name {
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  color: var(--bf-fg); opacity: .82; min-width: 0;
}
.target-switch {
  flex: 0 0 auto;
  border: 0; background: transparent; padding: 0;
  color: #4e6ef2; cursor: pointer; font-size: 11px;
}
.target-switch[hidden] { display: none; }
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
.actions button:focus-visible, .fold:focus-visible, .target-switch:focus-visible {
  outline: 2px solid #4e6ef2; outline-offset: 2px;
}
@media (prefers-reduced-motion: no-preference) {
  .card { transition: box-shadow .18s ease; }
  .dot { transition: background .18s ease; }
}
`;

const SHADOW_HTML = `
<div class="card" data-role="card" role="region" aria-label="BFace 双面监听">
  <div class="top">
    <span class="logo" aria-hidden="true">B</span>
    <span class="name">BFace 双面</span>
    <span class="dot" aria-hidden="true"></span>
    <span class="state-chip" data-role="chip">未监听</span>
    <button type="button" class="fold" data-role="fold" data-act="fold" aria-label="收起 BFace 控件" aria-expanded="true">−</button>
  </div>
  <div class="body">
    <div class="target-row">
      <span class="target-label">操作页</span>
      <span class="target-name" data-role="target">—</span>
      <button type="button" class="target-switch" data-act="next_target" hidden>换一个</button>
    </div>
    <div class="status" data-role="status" role="status" aria-live="polite">未监听</div>
    <div class="meta">
      <span data-role="steps">尚未执行工具</span>
      <span data-role="hint">注入后会自动开始监听</span>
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
    status: '未监听',
    target: null,
    targetCount: 0,
    error: '',
  };
}

function createAiAgentUi({ doc, ipc, providerId, initial }) {
  if (!doc || !ipc) return null;
  if (doc.getElementById(HOST_ID)) return null;

  const host = doc.createElement('div');
  host.id = HOST_ID;
  host.setAttribute('data-bface-agent-ui', '1');
  const shadow = host.attachShadow({ mode: 'closed' });
  const style = doc.createElement('style');
  style.textContent = SHADOW_CSS;
  shadow.appendChild(style);
  const wrap = doc.createElement('div');
  wrap.innerHTML = SHADOW_HTML;
  const card = wrap.firstElementChild;
  shadow.appendChild(card);

  const el = {
    card,
    chip: card.querySelector('[data-role="chip"]'),
    fold: card.querySelector('[data-role="fold"]'),
    target: card.querySelector('[data-role="target"]'),
    switch: card.querySelector('[data-act="next_target"]'),
    status: card.querySelector('[data-role="status"]'),
    steps: card.querySelector('[data-role="steps"]'),
    hint: card.querySelector('[data-role="hint"]'),
    inject: card.querySelector('[data-act="inject"]'),
    toggle: card.querySelector('[data-act="toggle"]'),
  };

  let state = Object.assign(makeState(providerId), initial && typeof initial === 'object' ? initial : {});
  let collapsed = false;

  function render(next) {
    if (next && typeof next === 'object') state = Object.assign(makeState(providerId), next);
    card.classList.toggle('is-live', !!state.listening);
    card.classList.toggle('is-busy', !!state.busy);
    card.classList.toggle('is-collapsed', collapsed);
    el.fold.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    el.fold.setAttribute('aria-label', collapsed ? '展开 BFace 控件' : '收起 BFace 控件');
    el.fold.textContent = collapsed ? '+' : '−';

    el.chip.textContent = state.listening ? '监听中' : '未监听';
    el.status.textContent = state.status || (state.listening ? '监听中' : '未监听');
    el.steps.textContent = Number(state.steps) > 0
      ? '已处理 ' + Number(state.steps) + ' 步'
      : '尚未执行工具';

    const target = state.target;
    el.target.textContent = target ? (target.title || target.url || '未命名页面') : '未找到可操作页';
    el.target.title = target ? (target.title ? target.title + ' ' + (target.url || '') : target.url || '') : '';
    el.switch.hidden = Number(state.targetCount) <= 1;

    el.inject.textContent = state.injected ? '再次注入' : '注入提示词';
    el.toggle.textContent = state.listening ? '停止监听' : '开始监听';
    el.toggle.classList.toggle('is-on', !!state.listening);
    el.toggle.setAttribute('aria-pressed', state.listening ? 'true' : 'false');
    el.hint.textContent = state.listening ? '监听不会因一次任务完成而停止' : '注入后会自动开始监听';
  }

  function send(action) {
    try { ipc.send('ai:agent-ui', { action }); } catch (_) { /* 页面正在销毁时忽略 */ }
  }

  function onClick(event) {
    const target = event && event.target;
    if (!target || typeof target.closest !== 'function') return;
    const button = target.closest('button[data-act]');
    if (!button) return;
    const act = button.getAttribute('data-act');
    if (act === 'fold') {
      collapsed = !collapsed;
      render();
      return;
    }
    if (act === 'toggle') {
      send(state.listening ? 'listen_off' : 'listen_on');
      return;
    }
    if (act === 'inject' || act === 'next_target') send(act);
  }

  function onState(_event, next) {
    if (!next || typeof next !== 'object') return;
    if (state.providerId && next.providerId && state.providerId !== next.providerId) return;
    render(next);
  }

  card.addEventListener('click', onClick);
  ipc.on('ai:agent-ui-state', onState);
  (doc.body || doc.documentElement || doc).appendChild(host);
  render();
  send('hello');

  return {
    host,
    shadow,
    elements: el,
    getState: () => state,
    setState: render,
    destroy: () => {
      try { ipc.removeListener('ai:agent-ui-state', onState); } catch (_) { /* 兼容没有 removeListener 的测试桩 */ }
      try { host.remove(); } catch (_) { /* 已移除 */ }
    },
  };
}

function installAiAgentUi({ ipc, win, doc } = {}) {
  const w = win || (typeof window !== 'undefined' ? window : null);
  const d = doc || (w && w.document) || (typeof document !== 'undefined' ? document : null);
  if (!w || !d || !ipc) return null;
  try { if (w.top !== w) return null; } catch (_) { /* 跨域 frame 不挂 */ }
  if (d.getElementById(HOST_ID)) return null;

  let mounted = null;
  function currentProvider() {
    try { return aiProviders.getAgentProviderForUrl(w.location && w.location.href || ''); } catch (_) { return null; }
  }
  function maybeMount() {
    if (mounted) return mounted;
    const provider = currentProvider();
    if (!provider || !d.body) return null;
    mounted = createAiAgentUi({ doc: d, ipc, providerId: provider.id });
    return mounted;
  }
  function checkRoute() {
    if (maybeMount()) return;
    if (mounted && !currentProvider()) {
      try { mounted.host.style.display = 'none'; } catch (_) { /* 忽略 */ }
    }
  }

  if (d.readyState === 'loading') {
    d.addEventListener('DOMContentLoaded', checkRoute, { once: true });
  } else {
    checkRoute();
  }
  try {
    if (w.navigation && typeof w.navigation.addEventListener === 'function') {
      w.navigation.addEventListener('navigate', () => setTimeout(checkRoute, 0));
    }
  } catch (_) { /* 旧内核没有 Navigation API 时依赖初始挂载 */ }
  try { w.addEventListener('popstate', checkRoute); } catch (_) { /* 忽略 */ }
  return mounted;
}

module.exports = {
  HOST_ID,
  createAiAgentUi,
  installAiAgentUi,
};
