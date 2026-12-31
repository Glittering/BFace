// main/ai_agent_tools.js — page observations and tool dispatch for Web AI.
// This layer knows PageManager and provider DOM contracts; it has no session state.
import aiProviders from '../shared/ai_providers.cjs';
import { runShell } from './system_shell.js';
import { ACT_ACTION_NAMES, oneLine, MAX_PAGE_TEXT, MAX_TREE_NODES, MAX_TREE_QUERY, MAX_JS_LENGTH } from './ai_agent_protocol.js';

export function liveWebContents(pageManager, tabId) {
  try {
    const view = pageManager && pageManager.tabs && pageManager.tabs.get(tabId);
    const wc = view && view.webContents;
    if (!wc) return null;
    if (typeof wc.isDestroyed === 'function' && wc.isDestroyed()) return null;
    return wc;
  } catch (_) { return null; }
}

function replyListScript(reply) {
  const cfg = JSON.stringify(reply || {});
  return `/*bface-agent-replies*/ (() => {
    const cfg = ${cfg};
    const idAttrs = cfg.idAttributes || [cfg.idAttribute || 'data-message-id'];
    // DeepSeek has no message ids in its DOM. Keep a per-document WeakMap so a
    // mounted DOM node keeps the same id while its text streams; both the
    // assistant reader and the conversation-anchor reader call this on every
    // message in DOM order, so they observe the same identities.
    const pagePath = location.pathname || '';
    if (window.__bfaceMessageIdsPath !== pagePath) {
      window.__bfaceMessageIdsPath = pagePath;
      window.__bfaceMessageIds = new WeakMap();
      window.__bfaceMessageSeq = 0;
    }
    window.__bfaceMessageIds = window.__bfaceMessageIds || new WeakMap();
    window.__bfaceMessageSeq = window.__bfaceMessageSeq || 0;
    function stampedId(node) {
      let id = window.__bfaceMessageIds.get(node);
      if (!id) {
        window.__bfaceMessageSeq += 1;
        id = 'bface-ds:' + pagePath + ':' + window.__bfaceMessageSeq;
        window.__bfaceMessageIds.set(node, id);
      }
      return id;
    }
    function readText(el) {
      const exclude = cfg.textExclude || [];
      if (!exclude.length) return el.innerText || el.textContent || '';
      const copy = el.cloneNode(true);
      for (const selector of exclude) {
        for (const node of copy.querySelectorAll(selector)) node.remove();
      }
      return copy.innerText || copy.textContent || '';
    }
    if (cfg.idMode === 'stamp') {
      const all = document.querySelectorAll(cfg.allMessages || cfg.message);
      for (let i = 0; i < all.length; i++) stampedId(all[i]);
    }
    const generating = cfg.generating ? !!document.querySelector(cfg.generating) : false;
    const nodes = document.querySelectorAll(cfg.message);
    const out = [];
    for (let i = 0; i < nodes.length; i++) {
      const message = nodes[i];
      if (cfg.assistant && !message.querySelector(cfg.assistant)) continue;
      let id = '';
      if (cfg.idMode === 'stamp') id = stampedId(message);
      else if (cfg.id) {
        const idEl = (message.matches && message.matches(cfg.id)) ? message : message.querySelector(cfg.id);
        if (idEl) {
          for (const attr of idAttrs) {
            const v = idEl.getAttribute(attr);
            if (v) { id = v; break; }
          }
        }
      }
      const text = Array.from(message.querySelectorAll(cfg.text))
        .map(readText)
        .filter(Boolean)
        .join('\\n');
      out.push({
        id,
        text,
        streaming: generating
          || (message.getAttribute && message.getAttribute('data-streaming') === 'true')
          || (cfg.streaming ? !!message.querySelector(cfg.streaming) : false),
      });
    }
    // A long conversation can contain hundreds of assistant messages. Only
    // the tail can contain a fresh reply; don't serialize the whole history
    // every 300 ms while a persistent listener is idle.
    return out.length > 80 ? out.slice(out.length - 80) : out;
  })()`;
}

export async function readAgentReplies(pageManager, tabId, provider) {
  const wc = liveWebContents(pageManager, tabId);
  if (!wc) return null;
  if (!aiProviders.isProviderChatUrl(wc.getURL ? wc.getURL() : '', provider)) return null;
  try {
    const list = await wc.executeJavaScript(replyListScript(provider.agentReply));
    return Array.isArray(list) ? list : [];
  } catch (_) {
    return null;
  }
}

export function chatKeyOf(url, provider) {
  try {
    if (!aiProviders.isProviderChatUrl(url, provider)) return '';
    const path = new URL(String(url)).pathname;
    const rawBase = new URL(provider.chatUrl).pathname;
    const basePath = rawBase.endsWith('/') ? rawBase : rawBase + '/';
    const bareBase = basePath.length > 1 ? basePath.slice(0, -1) : basePath;
    if (path === basePath || path === bareBase) return '';
    let rest = path;
    if (path.startsWith(basePath)) rest = path.slice(basePath.length);
    return rest.replace(/^\/+|\/+$/g, '');
  } catch (_) { return ''; }
}

export function chatGptConversationIdFromUrl(url) {
  try {
    const pathname = new URL(String(url || '')).pathname;
    const match = pathname.match(/\/(?:c|uc)\/([A-Za-z0-9_-]+)\/?$/);
    return match ? match[1] : '';
  } catch (_) { return ''; }
}

export function chatGptRawMessageText(data, messageId) {
  const node = data && data.mapping && messageId ? data.mapping[messageId] : null;
  const message = node && node.message;
  if (!message) return '';
  const content = message.content || {};
  let text = '';
  if (Array.isArray(content.parts)) {
    text = content.parts
      .map((part) => (typeof part === 'string' ? part : (part && typeof part.text === 'string' ? part.text : '')))
      .filter(Boolean)
      .join('\n');
  }
  if (!text && typeof content.text === 'string') text = content.text;
  return text;
}

/**
 * 网页 Markdown 渲染会改写未进入代码块的 JSON（例如把 \" 吃成 "）。
 * 仅当 DOM 解析失败时，从 ChatGPT 已登录页面的同源会话数据取该条助手原文；
 * 取不到就返回 null，由调用方走原有的重试逻辑。其它平台暂不实现。
 */
export async function readAgentRawReply(pageManager, tabId, provider, messageId) {
  if (!provider || provider.id !== 'chatgpt') return null;
  if (typeof messageId !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(messageId)) return null;
  const wc = liveWebContents(pageManager, tabId);
  if (!wc || typeof wc.executeJavaScript !== 'function') return null;
  const url = wc.getURL ? wc.getURL() : '';
  if (!aiProviders.isProviderChatUrl(url, provider)) return null;
  const convId = chatGptConversationIdFromUrl(url);
  if (!convId) return null;
  const script = `(async () => {
    const cid = ${JSON.stringify(convId)};
    const mid = ${JSON.stringify(messageId)};
    try {
      const sessionRes = await fetch('/api/auth/session', { credentials: 'include' });
      if (!sessionRes.ok) return { ok: false, error: 'session_http_' + sessionRes.status };
      const session = await sessionRes.json();
      const token = session && session.accessToken;
      if (!token) return { ok: false, error: 'no_access_token' };
      const res = await fetch('/backend-api/conversation/' + encodeURIComponent(cid), {
        credentials: 'include',
        headers: { Authorization: 'Bearer ' + token },
      });
      if (!res.ok) return { ok: false, error: 'conversation_http_' + res.status };
      const data = await res.json();
      const node = data && data.mapping && data.mapping[mid];
      const message = node && node.message;
      if (!message) return { ok: false, error: 'message_not_found' };
      const content = message.content || {};
      let text = '';
      if (Array.isArray(content.parts)) {
        text = content.parts
          .map((part) => (typeof part === 'string' ? part : (part && typeof part.text === 'string' ? part.text : '')))
          .filter(Boolean)
          .join('\n');
      }
      if (!text && typeof content.text === 'string') text = content.text;
      return text ? { ok: true, text } : { ok: false, error: 'empty_message' };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e).slice(0, 120) };
    }
  })()`;
  try {
    const res = await wc.executeJavaScript(script);
    return res && res.ok === true && typeof res.text === 'string' && res.text ? res.text : null;
  } catch (_) { return null; }
}

export async function readAgentMessageIds(pageManager, tabId, provider) {
  const wc = liveWebContents(pageManager, tabId);
  if (!wc) return null;
  if (!aiProviders.isProviderChatUrl(wc.getURL ? wc.getURL() : '', provider)) return null;
  try {
    const cfg = provider && provider.agentReply || {};
    if (cfg.idMode === 'stamp') {
      const ids = await wc.executeJavaScript(`/*bface-agent-message-ids*/ (() => {
        const pagePath = location.pathname || '';
        if (window.__bfaceMessageIdsPath !== pagePath) {
          window.__bfaceMessageIdsPath = pagePath;
          window.__bfaceMessageIds = new WeakMap();
          window.__bfaceMessageSeq = 0;
        }
        window.__bfaceMessageIds = window.__bfaceMessageIds || new WeakMap();
        window.__bfaceMessageSeq = window.__bfaceMessageSeq || 0;
        const all = document.querySelectorAll(${JSON.stringify(cfg.allMessages || cfg.message || '')});
        return Array.from(all).map((node) => {
          let id = window.__bfaceMessageIds.get(node);
          if (!id) {
            window.__bfaceMessageSeq += 1;
            id = 'bface-ds:' + pagePath + ':' + window.__bfaceMessageSeq;
            window.__bfaceMessageIds.set(node, id);
          }
          return id;
        });
      })()`);
      return Array.isArray(ids) ? ids : null;
    }
    const idSelector = cfg.id || '[data-message-id]';
    const idAttrs = cfg.idAttributes || [cfg.idAttribute || 'data-message-id'];
    const ids = await wc.executeJavaScript(`/*bface-agent-message-ids*/ (() => Array.from(document.querySelectorAll(${JSON.stringify(idSelector)}))
      .map((el) => { for (const attr of ${JSON.stringify(idAttrs)}) { const v = el.getAttribute(attr); if (v) return v; } return ''; })
      .filter(Boolean))()`);
    return Array.isArray(ids) ? ids : null;
  } catch (_) {
    return null;
  }
}

/**
 * Recent user messages, used only to recognise the site's temporary->permanent
 * conversation-id canonicalisation when the DOM has not exposed message ids
 * yet. Assistant replies are never accepted through this path.
 */
export async function readAgentUserTexts(pageManager, tabId, provider) {
  const wc = liveWebContents(pageManager, tabId);
  if (!wc) return null;
  if (!aiProviders.isProviderChatUrl(wc.getURL ? wc.getURL() : '', provider)) return null;
  const selector = provider && provider.agentReply && provider.agentReply.userMessage
    || '[data-message-role="user"]';
  const assistant = provider && provider.agentReply && provider.agentReply.assistant;
  try {
    const rows = await wc.executeJavaScript(
      `(() => Array.from(document.querySelectorAll(${JSON.stringify(selector)}))`
      + (assistant ? `.filter((node) => !node.querySelector(${JSON.stringify(assistant)}))` : '')
      + `.slice(-2).map((node) => String((node && (node.innerText || node.textContent)) || '')))()`
    );
    return Array.isArray(rows) ? rows : null;
  } catch (_) {
    return null;
  }
}

function readPageScript() {
  // 固定表达式，不接受模型提供的 JS；页面内容只作为数据返回。
  return `/*bface-agent-page*/ (() => {
    try {
      return {
        ok: true,
        title: document.title || '',
        url: location.href || '',
        text: document.body ? (document.body.innerText || '') : '',
      };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  })()`;
}

export async function readAgentPage(pageManager, tabId) {
  const wc = liveWebContents(pageManager, tabId);
  if (!wc) return { ok: false, error: 'tab_closed' };
  try {
    const page = await wc.executeJavaScript(readPageScript());
    if (!page || page.ok === false) {
      return { ok: false, error: String((page && page.error) || 'read_failed').slice(0, 200) };
    }
    const raw = String(page.text || '');
    return {
      ok: true,
      title: String(page.title || ''),
      url: String(page.url || ''),
      text: raw.slice(0, MAX_PAGE_TEXT).trim(),
      truncated: raw.length > MAX_PAGE_TEXT,
    };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 200) };
  }
}

function hintFromAttributes(node) {
  try {
    const attrs = node && node.attributes;
    if (!attrs) return '';
    return oneLine(attrs['aria-label'] || attrs.placeholder || attrs['data-placeholder'] || attrs.title || '');
  } catch (_) { return ''; }
}

/**
 * BFace's DOM tree is rich but far too large for a text chat turn. Keep only
 * the facts the remote model needs to choose a target (stable id, role, label,
 * supported actions), in DOM order. This is a lossy view, not a second tree.
 */
export function compactTreeNodes(tree, options = {}) {
  const query = oneLine(options.query == null ? '' : options.query).slice(0, MAX_TREE_QUERY).toLowerCase();
  const limit = Math.max(1, Math.min(MAX_TREE_NODES, Number(options.limit) || MAX_TREE_NODES));
  const nodes = [];
  let total = 0;

  function walk(node) {
    if (!node || typeof node !== 'object') return;
    const id = typeof node.id === 'string' ? node.id : '';
    const actions = Array.isArray(node.actions)
      ? Array.from(new Set(node.actions.filter((a) => typeof a === 'string' && a)))
      : [];
    const states = Array.isArray(node.states) ? node.states.map(String) : [];
    const usable = id && actions.length && states.indexOf('visible') !== -1
      && states.indexOf('screen_reader_only') === -1;
    if (usable) {
      let label = oneLine(node.label || '');
      if (!label) label = hintFromAttributes(node);
      if (!label && Array.isArray(node.children)) {
        for (const child of node.children.slice(0, 3)) {
          label = hintFromAttributes(child);
          if (label) break;
        }
      }
      const value = node.value === null || node.value === undefined ? '' : oneLine(String(node.value));
      const haystack = (label + ' ' + String(node.role || '') + ' ' + value).toLowerCase();
      if (!query || haystack.indexOf(query) !== -1) {
        total++;
        if (nodes.length < limit) {
          const item = {
            id,
            role: String(node.role || ''),
            label: label.slice(0, 100),
            actions,
          };
          if (value) item.value = value.slice(0, 160);
          const extraStates = states.filter((s) => s !== 'visible' && s !== 'screen_reader_only');
          if (extraStates.length) item.states = extraStates;
          nodes.push(item);
        }
      }
    }
    if (Array.isArray(node.children)) for (const child of node.children) walk(child);
    if (Array.isArray(node.extra_iframes)) for (const frame of node.extra_iframes) walk(frame);
  }

  walk(tree);
  return { nodes, total, truncated: total > nodes.length };
}

export async function readAgentTree(pageManager, tabId, args = {}) {
  if (!pageManager || typeof pageManager.getTree !== 'function') {
    return { ok: false, error: 'get_tree_unsupported' };
  }
  let result;
  try {
    result = await pageManager.getTree(false, tabId, { subset: 'interactive' });
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 200) };
  }
  if (!result || !result.tree) return { ok: false, error: 'tree_unavailable' };
  const compact = compactTreeNodes(result.tree, { query: args.query });
  const context = result.context || {};
  const out = {
    ok: true,
    title: String(context.title || ''),
    url: String(context.url || ''),
    nodes: compact.nodes,
    total: compact.total,
  };
  if (compact.truncated) out.truncated = true;
  if (args.query) out.query = String(args.query).slice(0, MAX_TREE_QUERY);
  return out;
}

export async function runAgentAct(pageManager, tabId, args = {}) {
  const action = String(args.action || '');
  if (!ACT_ACTION_NAMES.has(action)) return { ok: false, error: 'invalid_action' };
  if (typeof pageManager.executeAction !== 'function') return { ok: false, error: 'act_unsupported' };
  const target = args.target === undefined || args.target === null ? '' : args.target;
  if (typeof target !== 'string') return { ok: false, error: 'invalid_target' };
  const params = {};
  for (const [key, value] of Object.entries(args)) {
    if (key === 'action' || key === 'target' || key === 'tab' || key === 'tab_id' || key === 'tabId') continue;
    params[key] = value;
  }
  try {
    return await pageManager.executeAction(action, target, params, tabId);
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 200) };
  }
}

export async function runAgentFill(pageManager, tabId, args = {}) {
  const field = typeof args.field === 'string' ? args.field.trim() : '';
  if (!field) return { ok: false, error: 'missing_field' };
  if (args.value === undefined || args.value === null) return { ok: false, error: 'missing_value' };
  if (typeof pageManager.fill !== 'function') return { ok: false, error: 'fill_unsupported' };
  try {
    return await pageManager.fill(field, String(args.value), tabId);
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 200) };
  }
}

export async function runAgentEvaluate(pageManager, tabId, args = {}) {
  const js = typeof args.js === 'string' ? args.js : '';
  if (!js.trim()) return { ok: false, error: 'empty_js' };
  if (js.length > MAX_JS_LENGTH) return { ok: false, error: 'js_too_long' };
  if (typeof pageManager.evaluate !== 'function') return { ok: false, error: 'evaluate_unsupported' };
  try {
    const value = await pageManager.evaluate(js, tabId, args.frame_ref ? { frameRef: args.frame_ref } : {});
    return { ok: true, value };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 500) };
  }
}

export async function executeAgentTool(pageManager, targetTab, action, options = {}) {
  if (action.name === 'read_page') return readAgentPage(pageManager, targetTab);
  if (action.name === 'get_tree') return readAgentTree(pageManager, targetTab, action.args);
  if (action.name === 'act') return runAgentAct(pageManager, targetTab, action.args);
  if (action.name === 'fill') return runAgentFill(pageManager, targetTab, action.args);
  if (action.name === 'evaluate') return runAgentEvaluate(pageManager, targetTab, action.args);
  if (action.name === 'shell') {
    if (options.shellPool) {
      return options.shellPool.run(action.args, {
        signal: options.signal,
        outputFile: options.outputFile,
      });
    }
    return runShell(action.args, { signal: options.signal });
  }
  if (action.name === 'open_url' || action.name === 'navigate') {
    if (!liveWebContents(pageManager, targetTab)) return { ok: false, error: 'tab_closed' };
    try {
      const nav = await pageManager.navigate(action.args.url, targetTab);
      if (nav && nav.ok === false) return { ok: false, error: String(nav.error || 'navigation_failed') };
      return { ok: true, url: action.args.url };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e).slice(0, 200) };
    }
  }
  return { ok: false, error: 'unknown_tool' };
}

// DOM 渲染可能改写模型原文（例如 ChatGPT 把 JSON 里的 \" 显示成 "）。
// 严格解析失败时回源取一次原文再按同一严格解析器判一次；任何一步失败都原样返回，
// 由调用方继续走原有的一次重试，绝不做宽松 JSON 修复。
export async function recoverAgentReply(parsed, reply, readRawReply, parseReply) {
  if (!(parsed && parsed.kind === 'invalid' && parsed.error === 'invalid_json' && reply && reply.id)) return parsed;
  let rawText = null;
  try { rawText = await readRawReply(reply); } catch (_) { rawText = null; }
  if (typeof rawText !== 'string' || !rawText || rawText === reply.text) return parsed;
  const rawParsed = parseReply(rawText);
  return rawParsed.kind === 'tool' || rawParsed.kind === 'final' ? rawParsed : parsed;
}
