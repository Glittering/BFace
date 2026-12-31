// shared/ai_providers.cjs — 地址栏 AI 搜索支持的平台（纯数据 + 页面注入脚本）。
//
// 目前支持 DeepSeek、豆包、千问、ChatGPT 与元宝，默认 DeepSeek。UI、持久化与自动发送共用这一份定义，
// 避免"界面显示一个、实际发去另一个"。
'use strict';

const DEFAULT_AI_ID = 'deepseek';

const PROVIDERS = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    color: '#4D6BFE',
    icon: '<img src="assets/ai-deepseek.svg" alt="" draggable="false">',
    chatUrl: 'https://chat.deepseek.com/',
    // The chat app only lives at / (new chat) and /a/chat/s/<id>.
    // The hostname alone is not enough: sign-in and other pages share it.
    chatPathPattern: '^/(?:$|a/chat/s/[^/]+/?$)',
    loginPathPattern: '^/sign_in/?$',
    inputSelectors: ['textarea#chat-input', 'textarea[placeholder*="DeepSeek"]', 'textarea[placeholder*="发送消息"]', 'textarea'],
    sendSelectors: ['button[aria-label="发送"]', '[role="button"][aria-label="发送"]', '[data-testid="send-button"]', 'button[type="submit"]'],
    loginTip: 'DeepSeek 需要先登录，登录后再点一次 AI 按钮发送',
    agentReply: {
      message: '.ds-message',
      userMessage: '.ds-message',
      assistant: '.ds-assistant-message-main-content',
      allMessages: '.ds-message',
      text: '.ds-assistant-message-main-content',
      // DeepSeek does not expose message ids in the DOM. The injected reader
      // stamps stable ids on the DOM nodes (the same node keeps the same id).
      idMode: 'stamp',
      // DeepSeek swaps the send button to a square stop button (or a spinner)
      // while the assistant is generating; neither state appears while idle.
      generating: '.ds-button--primary:has(.ds-loading), .ds-button--primary:not(.ds-button--disabled):has(path[d^="M2 4.88"])',
      attachmentInput: 'input[type=file]',
    },
    agentUi: {
      // The top bar is ._2be88ba > two .the-header groups + the new-chat button.
      // Insert after the first (title) group so the widget sits with the header
      // actions at the right, never floating over the conversation.
      headerSelector: '._2be88ba',
      headerAnchorSelectors: ['.the-header'],
      sidebarSelector: 'nav',
    },
  },
  {
    id: 'doubao',
    name: '豆包',
    color: '#4E6EF2',
    icon: '<img src="assets/ai-doubao.png" alt="" draggable="false">',
    chatUrl: 'https://www.doubao.com/chat/',
    inputSelectors: ['[contenteditable="true"].ProseMirror', 'textarea[placeholder*="发消息"]', 'textarea'],
    sendSelectors: ['#flow-end-msg-send', '[data-testid="chat_input_send_button"]', 'button[aria-label="发送"]'],
    // 未登录时点开可见登录入口；普通 AI 搜索和显式 agent 都走同一条提示路径。
    // data-testid 是页面自己的稳定标记；class 只作 UI 改版时的兜底。
    loginSelectors: ['button[data-testid="to_login_button"]', 'button[class*="login-btn-header"]'],
    loginTexts: ['登录', '立即登录'],
    // 首次进聊天页会弹出「下载电脑版 新用户领 30 天订阅权益」全屏弹窗，
    // 挡住输入区与发送按钮。只点弹窗自己的「关闭」，绝不点「立即下载」。
    promoDialogTexts: ['下载电脑版', '权益'],
    // 登录态 cookie：主进程在发送前先查一次，未登录时不等发送失败，直接引导扫码登录
    authCookies: ['sessionid', 'sessionid_ss', 'sid_tt'],
    loginTip: '豆包需要先登录：已打开登录窗口，请扫码登录后再点一次 AI 按钮发送',
    // 仅用于显式启动的 Web AI agent；主进程用它识别“新回复”和“生成完成”。
    agentReply: {
      message: '[data-testid="receive_message"][data-message-role="assistant"]',
      userMessage: '[data-message-role="user"]',
      text: '[data-testid="message_text_content"]',
      id: '[data-message-id]',
      streaming: '[data-streaming="true"]',
      temporaryChatPrefix: 'local_',
      // The hidden multi-file input used for CUA screenshots, the same input
      // the page's "+" uses. Provider DOM contract, like the reply selectors.
      attachmentInput: 'input[type=file][data-testid="upload-file-input"]',
    },
    // Provider-owned DOM contract for the in-page widget. The generic preload
    // code only knows how to mount a button/panel; it never hardcodes Doubao's
    // header class names or test ids.
    agentUi: {
      headerSelector: '[class*="h-header-height"]',
      headerAnchorSelectors: [
        '[data-testid="siderbar_close_btn"]',
        '[data-testid="siderbar_closed_status_btn"]',
        '[data-testid="create_conversation_button"]',
      ],
      sidebarSelector: '[data-testid="sidebar-skills"]',
    },
  },
  {
    id: 'qwen',
    name: '千问',
    color: '#615CED',
    icon: '<img src="assets/ai-qwen.png" alt="" draggable="false">',
    chatUrl: 'https://www.qianwen.com/',
      chatPathPattern: '^/(?:$|chat(?:/[^/]+)?/?$)',
    inputSelectors: ['[role="textbox"][contenteditable="true"]', 'textarea'],
    sendSelectors: ['button[aria-label="发送消息"]'],
    // Slate 的页内 execCommand insertText 只改 DOM，不更新编辑器模型，发送按钮
    // 始终禁用。这里交回主进程的 insertText（真实输入管线），让编辑器自己接住。
    trustedInput: true,
    // 千问未登录也允许匿名聊天，不能拿页面上的「登录」入口充当门禁。只有页面
    // 真的弹出扫码登录框（或落到真正的登录路径/密码页）时，通用检测才返回登录态。
    loginTip: '千问需要先登录：请登录后再点一次 AI 按钮发送',
    agentReply: {
      message: '.chat-round',
      userMessage: '.chat-question-wrap',
      assistant: '.chat-answers-card-wrap',
      allMessages: '.chat-round',
      // 读块级正文而不是 .qk-md-text：行内 <strong> 会把一个段落拆成多个
      // .qk-md-text，逐段 join 会在 JSON 字符串里插入假换行。代码块读 pre
      // 并剔除行号；段落里的推荐追问按钮也要排除，否则严格 JSON 解析会失败。
      text: '.qk-md-paragraph, .qk-md-ul, .qk-md-ol, pre',
      textExclude: ['.linenumber', 'button'],
      idMode: 'stamp',
      // 「停止回答」在作答末段就消失，但正文仍在流式输出；最终的 complete
      // 标记才会落在两个 markdown 节点的 class 上。
      generating: 'button[aria-label="停止回答"], .qk-markdown:not(.qk-markdown-complete)',
      // 千问的截图附件入口藏在「添加附件」菜单里：打开菜单后点「上传图片」，
      // 页面才创建一个真正的 input[type=file]。没有稳定的 aria-label/id 能区分
      // 「上传图片」和「上传文档」，只能按菜单项的可见文字定位。
      attachmentInput: {
        open: 'button[aria-label="添加附件"]',
        item: { selector: '[role="menuitem"]', text: '上传图片' },
      },
    },
    agentUi: {
      // 顶栏中间是 .min-w-4 弹性占位；把控件插在它和右侧操作组之间。
      headerSelector: 'div.h-12',
      headerAnchorSelectors: ['.min-w-4'],
      sidebarSelector: 'aside',
    },
  },
  {
    id: 'chatgpt',
    name: 'ChatGPT',
    color: '#10A37F',
    icon: '<img src="assets/ai-chatgpt.svg" alt="" draggable="false">',
    chatUrl: 'https://chatgpt.com/',
    // 未登录的新对话在 /，发送后进入 /uc/<uuid>；登录态的旧路径仍可能是 /c/<uuid>。
    chatPathPattern: '^/(?:$|(?:uc|c)/[^/]+/?$)',
    inputSelectors: [
      '#mobile-composer-prompt',
      'textarea[data-mobile-composer-prompt]',
      // 登录后的新版 Web 用 ProseMirror contenteditable，没有 textarea。
      'div.ProseMirror[contenteditable="true"][data-composer-markdown]',
      'div[contenteditable="true"][role="textbox"]',
      '#prompt-textarea',
      'textarea[placeholder*="ChatGPT"]',
      'textarea',
    ],
    sendSelectors: [
      'button[data-composer-submit]',
      'button[aria-label="发送消息"]',
      'button[aria-label="发送"]',
      '#composer-submit-button',
      '[data-testid="send-button"]',
    ],
    // ChatGPT 的 React composer 不认原生 value setter：虽然按钮会解除
    // aria-disabled，但随后点击仍走表单原生提交（POST / 400 Bad Request）。
    // 必须由主进程 insertText 走真实输入事件，提交状态才会完整。
    trustedInput: true,
    // ChatGPT 未登录也可直接匿名对话；页面顶部始终有「登录 / 免费注册」，
    // 不能把它当登录门禁（否则会像千问/豆包一样永远被挡在聊天页外）。
    loginTip: 'ChatGPT 需要先登录：请登录后再点一次 AI 按钮发送',
    // 网页端上下文满后的提示（中英文都见过）：只认包含上限文案的弹窗/紧凑容器里
    // 的「新聊天」按钮，绝不点侧栏里同名的普通「新聊天」。
    contextLimit: {
      textPattern: '上下文窗口(?:已满|已达上限|已经满)|已达到?上下文窗口上限|对话记忆(?:已满|达到上限)|context window (?:is )?full|chat memory (?:is )?full',
      newChatLabels: ['新聊天', '新建聊天', '开启新聊天', '开始新聊天', 'start a new chat', 'start new chat', 'new chat'],
    },
    agentReply: {
      // 匿名布局是 data-message-role 的 li + 正文 data-assistant-markdown；
      // 登录后的 Web 是 data-turn-response="answer" + 正文 data-dil-response。
      // 两套同时保留 union，页面从匿名切到登录不至于丢监听。
      message: '[data-message-role="assistant"], [data-turn-response="answer"]',
      userMessage: '[data-message-role="user"], [data-accepted-prompt-id]',
      text: '[data-assistant-markdown], [data-dil-response]',
      id: '[data-message-role], [data-dil-message-id]',
      // 匿名消息把 uuid 放 id；登录态在正文内核 data-dil-message-id 上。
      idAttributes: ['id', 'data-dil-message-id'],
      generating: '[data-message-streaming], button[aria-label="停止"]',
      // 匿名页的 #octane-mobile-composer-photos-input 和登录态的图片 input
      // 共享这些属性；upload 的 CSS 选择器判定不收逗号分组（会被当成可见文案）。
      attachmentInput: 'input[type="file"][accept="image/*"][multiple]',
    },
    agentUi: {
      // 匿名页有撑开空间的 span；登录页是 header 的三段 slot，start 后面插入。
      // 登录态新聊天会同时留下一个 0×0 的旧 header，选锚点时以有尺寸的 header 为准。
      headerSelector: 'header',
      headerAnchorSelectors: ['header > span:first-child', 'header [data-app-shell-header-slot="start"]'],
      sidebarSelector: 'nav',
      // 登录态 header 的 start slot 紧贴左缘，insertAfter 后控件会贴住页面边界。
      hostGapLeft: 12,
    },
  },
  {
    id: 'yuanbao',
    name: '元宝',
    color: '#2D7EFF',
    icon: '<img src="assets/ai-yuanbao.png" alt="" draggable="false">',
    chatUrl: 'https://yuanbao.tencent.com/chat/',
    // 未登录的新对话是 /chat/<agent>，首次发送后才追加会话 id：
    // /chat/<agent>/<conversation>。
    chatPathPattern: '^/(?:$|chat(?:/[^/]+)*/?$)',
    inputSelectors: [
      '#searchbar-editor .ql-editor[contenteditable="true"]',
      'div.ql-editor[contenteditable="true"]',
      'textarea',
    ],
    // 发送控件是 div（不是 button），没有 role，只能按它自己的稳定 id 找。
    sendSelectors: ['#yuanbao-send-btn'],
    // Quill 只认真实输入事件：execCommand 不会让编辑器模型更新发送按钮。
    trustedInput: true,
    // 元宝未登录也能匿名聊天；不能把顶栏常驻的「登录」当作门禁。
    loginTip: '元宝需要先登录：请登录后再点一次 AI 按钮发送',
    agentReply: {
      message: '.agent-chat__list__item--ai',
      userMessage: '.agent-chat__list__item--human',
      text: '.hyc-content-md',
      id: '[data-conv-id]',
      idAttributes: ['data-conv-id'],
      generating: '.agent-chat__list__item--ai[data-conv-outputting="true"]',
    },
    agentUi: {
      // 元宝顶栏是右侧悬浮的工具栏；插到工具栏内、紧跟其直接子节点「下载
      // 电脑版」之后，作为工具栏的 flex 子项参与排列。
      headerSelector: '.agent-dialogue__tool',
      headerAnchorSelectors: ['.agent-dialogue__tool__download'],
      sidebarSelector: '.yb-nav-fixed',
    },
  },
];

const BY_ID = new Map(PROVIDERS.map((p) => [p.id, p]));

function isProviderChatUrl(url, provider) {
  try {
    const at = new URL(String(url || ''));
    const base = new URL(provider.chatUrl);
    if (at.protocol !== base.protocol || at.hostname !== base.hostname) return false;
    if (provider.chatPathPattern && !(new RegExp(provider.chatPathPattern)).test(at.pathname)) return false;
    const basePath = base.pathname.endsWith('/') ? base.pathname : base.pathname + '/';
    const bareBase = basePath.length > 1 ? basePath.slice(0, -1) : basePath;
    // 豆包的新对话页会呈现成 /chat（没有尾部斜杠）。同一个聊天页的两种写法
    // 必须走同一条 provider 判定，否则标题栏控件会在这条真实入口上消失。
    return at.pathname === base.pathname
      || at.pathname === bareBase
      || at.pathname.startsWith(basePath);
  } catch (_) {
    return false;
  }
}

// Only providers that expose a reply protocol get the in-page BFace controls.
// The preload and main process both use this one rule, so a widget can never be
// mounted on a host where the listener would refuse to work.
function getAgentProviderForUrl(url) {
  for (const provider of PROVIDERS) {
    if (provider.agentReply && isProviderChatUrl(url, provider)) return provider;
  }
  return null;
}

function listAiProviders() {
  return PROVIDERS.map((p) => ({
    id: p.id, name: p.name, color: p.color, icon: p.icon, agent: !!p.agentReply,
  }));
}

function getAiProvider(id) {
  return BY_ID.get(String(id == null ? '' : id).trim().toLowerCase()) || null;
}

function normalizeAiId(id) {
  const p = getAiProvider(id);
  return p ? p.id : DEFAULT_AI_ID;
}

/**
 * 生成在 AI 聊天页里执行的自动发送脚本。
 * 幂等：同一页面上下文里只填一次；填完等发送按钮可用后点击，找不到按钮则让主进程按回车。
 * 返回值：'waiting' | 'dismissed' | 'login_required' | 'need_type' | 'filled' | 'click:<x>,<y>' | 'press_enter' | 'error'
 * 'click:<x>,<y>' 交给主进程用可信鼠标事件点击发送按钮（页面内 element.click() 无用户手势，部分站点不认）。
 */
function buildAutoSendScript(providerId, text, options) {
  const provider = getAiProvider(providerId) || getAiProvider(DEFAULT_AI_ID);
  const payload = JSON.stringify({
    id: provider.id,
    text: String(text == null ? '' : text),
    inputSelectors: provider.inputSelectors || [],
    sendSelectors: provider.sendSelectors || [],
    loginSelectors: provider.loginSelectors || [],
    loginTexts: provider.loginTexts || [],
    promoDialogTexts: provider.promoDialogTexts || [],
    contextLimitPattern: provider.contextLimit ? provider.contextLimit.textPattern : '',
    contextLimitLabels: provider.contextLimit ? (provider.contextLimit.newChatLabels || []).map((x) => String(x).toLowerCase()) : [],
    trustedInput: !!provider.trustedInput,
    append: !!(options && options.append),
    probeOnly: !!(options && options.probeOnly),
    loginOnly: !!(options && options.loginOnly),
    loginProbeOnly: !!(options && options.loginProbeOnly),
  });
  return `(function(){
  try {
    var cfg = ${payload};
    function visible(el) {
      if (!el || !el.getBoundingClientRect) return false;
      var r = el.getBoundingClientRect();
      if (!r || r.width <= 0 || r.height <= 0) return false;
      try {
        var st = window.getComputedStyle && window.getComputedStyle(el);
        if (st && (st.visibility === 'hidden' || st.display === 'none' || st.opacity === '0')) return false;
      } catch (e) {}
      return true;
    }
    function pick(selectors) {
      for (var i = 0; i < selectors.length; i++) {
        var list;
        try { list = document.querySelectorAll(selectors[i]); } catch (e) { continue; }
        for (var j = 0; j < list.length; j++) if (visible(list[j])) return list[j];
      }
      return null;
    }
    function contextLimitAction() {
      if (!cfg.contextLimitPattern) return '';
      var re;
      try { re = new RegExp(cfg.contextLimitPattern, 'i'); } catch (e) { return ''; }
      var labels = cfg.contextLimitLabels || [];
      if (!labels.length) return '';
      var nodes = document.querySelectorAll('button, [role="button"], a');
      for (var i = 0; i < nodes.length; i++) {
        var el = nodes[i];
        if (!visible(el)) continue;
        // 侧栏/顶栏本来就有常驻的「新聊天」入口，绝不把它当成上下文满弹窗按钮；
        // 但 ChatGPT 的上限提示条本身是 <aside role="status">，不能一起排除。
        try {
          if (el.closest('nav, header, [role="navigation"]')) continue;
          var asideWrap = el.closest('aside');
          if (asideWrap && asideWrap.getAttribute('role') !== 'status' && asideWrap.getAttribute('role') !== 'alert') continue;
        } catch (e) {}
        var label = String(el.getAttribute('aria-label') || el.getAttribute('title') || el.innerText || el.textContent || '')
          .replace(/\\s+/g, ' ').trim().toLowerCase();
        if (!label || label.length > 48) continue;
        var matched = false;
        for (var l = 0; l < labels.length; l++) {
          if (label === labels[l] || label.indexOf(labels[l]) !== -1) { matched = true; break; }
        }
        if (!matched) continue;
        var p = el.parentElement;
        for (var depth = 0; depth < 7 && p && p !== document.body && p !== document.documentElement; depth++, p = p.parentElement) {
          var tag = String(p.tagName || '').toLowerCase();
          if (tag === 'nav' || tag === 'header') break;
          // 已经爬到包含消息 <article> 的外层容器，说明命中的是聊天正文里
          // 恰好出现的同名字样，不是弹窗；继续向上只会误点到侧栏入口。
          try { if (p.querySelector('article')) break; } catch (e) {}
          var txt = String(p.innerText || p.textContent || '');
          if (txt.length > 800) break;
          if (re.test(txt)) {
            var r = el.getBoundingClientRect();
            if (!r || r.width <= 0 || r.height <= 0) return '';
            return 'new_chat:' + Math.round(r.left + r.width / 2) + ',' + Math.round(r.top + r.height / 2);
          }
        }
      }
      return '';
    }
    function dismissPromoDialog() {
      var markers = cfg.promoDialogTexts || [];
      if (!markers.length) return false;
      var dialogs = document.querySelectorAll('[role="dialog"], [role="alertdialog"]');
      for (var d = 0; d < dialogs.length; d++) {
        var dialog = dialogs[d];
        if (!visible(dialog)) continue;
        var text = String(dialog.innerText || dialog.textContent || '');
        var matched = true;
        for (var m = 0; m < markers.length; m++) {
          if (text.indexOf(markers[m]) === -1) { matched = false; break; }
        }
        if (!matched) continue;
        var close = dialog.querySelector('button[aria-label="关闭"], [role="button"][aria-label="关闭"]');
        if (close && !visible(close)) close = null;
        if (!close) {
          var buttons = dialog.querySelectorAll('button, [role="button"]');
          for (var b = 0; b < buttons.length; b++) {
            if (!visible(buttons[b])) continue;
            var label = String(buttons[b].getAttribute('aria-label') || buttons[b].getAttribute('title') || buttons[b].innerText || buttons[b].textContent || '').trim();
            if (/^(关闭|Close|暂不需要|以后再说)$/i.test(label)) { close = buttons[b]; break; }
          }
        }
        if (close) {
          try { close.click(); return true; } catch (e) {}
        }
      }
      return false;
    }
    function findLoginEntry() {
      if (!cfg.loginSelectors || !cfg.loginSelectors.length) return null;
      var entry = pick(cfg.loginSelectors);
      if (entry) return entry;
      if (!cfg.loginTexts || !cfg.loginTexts.length) return null;
      var nodes = document.querySelectorAll('button, [role="button"], a');
      for (var i = 0; i < nodes.length; i++) {
        if (!visible(nodes[i])) continue;
        var t = String(nodes[i].innerText || nodes[i].textContent || '').trim();
        if (cfg.loginTexts.indexOf(t) !== -1) return nodes[i];
      }
      return null;
    }
    // 下载广告比登录入口晚出现。装一次 DOM 观察器，广告什么时候挂上来都能立刻
    // 关掉，不依赖主进程“登录后多等几秒还在轮询”的时间窗。
    function armPromoWatcher() {
      if (window.__bfacePromoWatcher || !cfg.promoDialogTexts || !cfg.promoDialogTexts.length) return;
      window.__bfacePromoWatcher = true;
      try {
        var scheduled = false;
        function sweep() {
          if (scheduled) return;
          scheduled = true;
          var run = function () {
            scheduled = false;
            try { dismissPromoDialog(); } catch (e) {}
          };
          // 不用 requestAnimationFrame：后台窗口里它会停，广告就永远不走了。
          setTimeout(run, 100);
        }
        new MutationObserver(sweep).observe(document.documentElement, { childList: true, subtree: true });
      } catch (e) {}
    }
    function loginDialogVisible() {
      var qrs = document.querySelectorAll('[class*="qrcode"], [class*="qr-code"], [class*="login-modal"], [class*="loginModal"]');
      for (var i = 0; i < qrs.length; i++) if (visible(qrs[i])) return true;
      var dialogs = document.querySelectorAll('[role="dialog"]');
      for (var j = 0; j < dialogs.length; j++) {
        if (visible(dialogs[j]) && /扫码登录/.test(String(dialogs[j].innerText || ''))) return true;
      }
      return false;
    }
    // 第一次打开豆包会弹“下载电脑版 新用户领 30 天订阅权益”的全屏弹窗。
    // 它挡着输入区，先关闭；观察器负责处理随后迟到的同一种弹窗。
    armPromoWatcher();
    if (dismissPromoDialog()) return 'dismissed';
    if (!cfg.loginOnly && !cfg.loginProbeOnly) {
      var limitAction = contextLimitAction();
      if (limitAction) return limitAction;
    }
    // 未登录检测放在最前：页面可能仍有可用输入框。
    if (loginDialogVisible()) return 'login_required';
    // loginOnly 的第二次探测：刚点过登录入口，先等扫码框渲染，别每
    // 150ms 重复点同一个按钮。1.2s 后仍未出现时主进程会再让这里点一次。
    if (cfg.loginProbeOnly) return 'waiting';
    var loginEntry = findLoginEntry();
    if (loginEntry) {
      try { loginEntry.click(); } catch (e) {}
      // 确认扫码框真的弹出来了才算处理完；页面还没挂载完时交给主进程下一轮再试
      if (loginDialogVisible()) return 'login_required';
      return cfg.loginOnly ? 'login_clicked' : 'login_required';
    }
    // 主进程在明确未登录时会单独轮询登录入口，只负责等登录按钮出现并点开，不填内容
    if (cfg.loginOnly) return 'waiting';
    var input = pick(cfg.inputSelectors);
    if (!input) {
      var editables = document.querySelectorAll('textarea, [contenteditable="true"], [contenteditable=""]');
      for (var k = 0; k < editables.length; k++) if (visible(editables[k])) { input = editables[k]; break; }
    }
    if (!input) {
      if (/\\/(sign[_-]?in|log[_-]?in)(\\/|$)/i.test(location.pathname)) return 'login_required';
      var pws = document.querySelectorAll('input[type="password"]');
      for (var q = 0; q < pws.length; q++) if (visible(pws[q])) return 'login_required';
      return 'waiting';
    }
    var isCE = !!input.isContentEditable || input.getAttribute('contenteditable') === 'true' || input.getAttribute('contenteditable') === '';
    function selectAllEditable() {
      try { input.focus(); } catch (e) {}
      try {
        var sel = window.getSelection();
        var range = document.createRange();
        range.selectNodeContents(input);
        sel.removeAllRanges();
        sel.addRange(range);
      } catch (e) {}
    }
    function contentText() {
      if (!isCE) return String(input.value || '');
      // 编辑器会用 contenteditable=false 的子树画占位符/非用户控件，读回时必须
      // 排除；Slate 等富文本还会把文本拆成多个行内节点，比较时不能依赖 innerText。
      var copy = input.cloneNode(true);
      var excluded = copy.querySelectorAll('[contenteditable="false"]');
      for (var c = excluded.length - 1; c >= 0; c--) {
        if (excluded[c].parentNode) excluded[c].parentNode.removeChild(excluded[c]);
      }
      return String(copy.textContent || '').replace(/\\s+/g, '');
    }
    function normText(v) { return String(v == null ? '' : v).replace(/\\s+/g, ''); }
    function hasEditorContent() {
      return isCE ? contentText().length > 0 : String(input.value || '').trim().length > 0;
    }
    function caretToEnd() {
      try { input.focus(); } catch (e) {}
      try {
        if (isCE) {
          var sel = window.getSelection();
          var range = document.createRange();
          range.selectNodeContents(input);
          range.collapse(false);
          sel.removeAllRanges();
          sel.addRange(range);
        } else if (input.setSelectionRange) {
          var len = String(input.value || '').length;
          input.setSelectionRange(len, len);
        }
      } catch (e) {}
    }
    function matchesText() {
      var cur = isCE ? contentText() : String(input.value || '').trim();
      if (cfg.append) {
        var want = normText(cfg.text);
        return want ? normText(cur).indexOf(want) !== -1 : cur.length === 0;
      }
      return isCE ? cur === normText(cfg.text) : cur === cfg.text.trim();
    }
    if (cfg.probeOnly) {
      if (!hasEditorContent()) return 'empty';
      return matchesText() ? 'filled' : 'other';
    }
    var store = window.__aiBrowserAsk || (window.__aiBrowserAsk = {});
    var key = cfg.id + '\\u0000' + cfg.text;
    // 常驻会话每个工具结果的内容都不同；只留当前这一条，别把整段会话的
    // 提示词/结果文本永久堆在页面全局。
    for (var oldKey in store) {
      if (Object.prototype.hasOwnProperty.call(store, oldKey) && oldKey !== key) delete store[oldKey];
    }
    var state = store[key];
    // The site clears the editor after a successful send. The old cache entry
    // stayed forever, so re-injecting the identical prompt took the "already
    // filled" branch with an empty editor and never typed anything again.
    // A cache entry only describes a filled editor if that text is still there.
    if (state && !matchesText()) {
      delete store[key];
      state = null;
    }
    if (!state) {
      var alreadyFilled = matchesText();
      if (!alreadyFilled) {
        var appendHere = !!(cfg.append && hasEditorContent());
        if (cfg.trustedInput) {
          // trustedInput 不只适用于 contenteditable：React 受控 textarea
          // 也要求可信输入，否则站点只更新了 DOM/启用态，提交逻辑仍是旧的。
          if (isCE) {
            if (appendHere) caretToEnd(); else selectAllEditable();
          } else {
            try {
              input.focus();
              if (appendHere) caretToEnd();
              else if (input.select) input.select();
            } catch (e) {}
          }
          return appendHere ? 'need_type_append' : 'need_type';
        }
        if (isCE) {
          // contenteditable（tiptap/ProseMirror 等）尽量先在页内插入；失败则全选后交主进程可信输入
          selectAllEditable();
          try { document.execCommand('insertText', false, cfg.text); } catch (e) {}
          if (!matchesText()) {
            try { input.textContent = ''; } catch (e) {}
            selectAllEditable();
            return 'need_type';
          }
        } else {
          try {
            input.focus();
            var proto = input.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
            var desc = Object.getOwnPropertyDescriptor(proto, 'value');
            if (desc && desc.set) desc.set.call(input, cfg.text); else input.value = cfg.text;
            input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
          } catch (e) {
            try { input.value = cfg.text; input.dispatchEvent(new Event('input', { bubbles: true })); } catch (_) {}
          }
          if (!matchesText()) {
            try { input.focus(); if (input.select) input.select(); } catch (e) {}
            return 'need_type';
          }
        }
      }
      // Electron 的 insertText 只把文字写进受控 textarea；React 的 input 状态
      // 还欠一次失焦提交。没有它，按钮即使看似启用，submit 仍会用旧状态
      // 提交到站点根路径得到 400 Bad Request（ChatGPT 实测）。
      if (alreadyFilled && cfg.trustedInput && !isCE) {
        try { input.blur(); } catch (e) {}
      }
      store[key] = { filledAt: Date.now() };
      return 'filled';
    }
    var sawSendCandidate = false;
    function findSend() {
      var sels = cfg.sendSelectors.concat([
        'button[type="submit"]',
        'button[aria-label*="发送"]',
        'button[title*="发送"]',
        '[role="button"][aria-label*="发送"]',
        '[role="button"][title*="发送"]',
        'button[data-testid*="send"]',
        '[data-testid*="send-button"]'
      ]);
      for (var i = 0; i < sels.length; i++) {
        var list;
        try { list = document.querySelectorAll(sels[i]); } catch (e) { continue; }
        for (var j = 0; j < list.length; j++) {
          var b = list[j];
          if (!visible(b)) continue;
          sawSendCandidate = true;
          if (b.disabled === true) continue;
          if (String(b.getAttribute('aria-disabled')) === 'true') continue;
          return b;
        }
      }
      return null;
    }
    var send = findSend();
    if (send) {
      // 按钮刚启用时先稳定一小会儿，再交主进程点；避免恰好点在页面初始化/重排过程中
      if (!state.armedAt) {
        state.armedAt = Date.now();
        return 'filled';
      }
      if (Date.now() - state.armedAt < 220) return 'filled';
      var rect = send.getBoundingClientRect();
      var cx = Math.round(rect.left + rect.width / 2);
      var cy = Math.round(rect.top + rect.height / 2);
      return 'click:' + cx + ',' + cy;
    }
    state.armedAt = 0;
    // 按钮在但一直禁用：多等一会儿；页面根本没有发送按钮：更快退回回车发送
    var waitMs = sawSendCandidate ? 6000 : 1500;
    if (Date.now() - state.filledAt > waitMs) return 'press_enter';
    return 'filled';
  } catch (e) { return 'error'; }
})()`;
}

module.exports = {
  DEFAULT_AI_ID,
  listAiProviders,
  getAiProvider,
  normalizeAiId,
  isProviderChatUrl,
  getAgentProviderForUrl,
  buildAutoSendScript,
};
