// pm_network_query.js — PageManager 的网络抓包查询协作者（S3a 从 page_manager.js 拆出）
//
// 方法以 this = PageManager 实例调用（挂在同一个原型上，见 page_manager.js 末尾）。
// 抓包存储与 CDP 订阅在 network_monitor / page_manager；这里只组装查询回执。

class NetworkQueryMethods {
  // ==== 网络抓包查询（ui.network_list / get / clear / configure）====

  networkList(filter = {}) {
    return this.networkMonitor.list(filter);
  }

  async networkGet(networkId, opts = {}) {
    return await this.networkMonitor.get(networkId, opts);
  }

  networkClear(tabId) {
    const cleared = this.networkMonitor.clear(tabId);
    // 只清内存日志。浏览器 cache / cookie / storage 一概不动 —— 命名与响应都
    // 要避免被调用方误以为清了会话。
    return {
      ok: true,
      ...cleared,
      cleared_browser_cache: false,
      cleared_cookies: false,
      cleared_storage: false,
      scope: 'in_memory_request_log_only',
      warning: 'only the in-memory request log was cleared; browser cache, cookies and storage are untouched',
    };
  }

  async networkConfigure(tabId, opts = {}) {
    // 没有这个 tab 就不该产生任何抓包配置状态；先确认归属，再写配置。
    const view = this._getView(tabId);
    if (!view) throw new Error('Tab not found');
    // 上限只能由受控 env/config 改，调用方不能通过 WS 设成无限。
    const cfg = this.networkMonitor.configure(tabId, opts);
    let stopped = true;
    if (cfg.enabled) {
      // 上一次关闭可能还在 disable 重试退避里：重新打开先撤销关闭意图，
      // 仍开着的域才能原样继续服务；若恰有一轮 disable 在途，它随后会 re-enable。
      this._cancelNetworkStop(tabId);
      this._ensureNetworkCapture(tabId, view);
    } else {
      // 只清日志不是关闭：Network 域的资源表在 renderer 侧，必须等 CDP
      // Network.disable 成功。失败不假装成功，返回 pending，后台有界重试。
      stopped = await this._stopNetworkCapture(tabId);
    }
    return {
      enabled: cfg.enabled,
      capture_bodies: cfg.capture_bodies,
      effective: cfg.enabled ? 'future_requests' : (stopped ? 'disabled' : 'disable_pending'),
      reload_required_for_initial_navigation: true,
      capabilities: {
        request_headers: true,
        request_body: true,
        durable_response_bodies: false,
        sensitive_headers_optin: this.networkMonitor.sensitiveAllowed,
      },
      limits: this.networkMonitor.captureInfo(tabId).limits,
      // 诊断用：淘汰优先级与当前占用。回答"我的 body 为什么是 evicted"。
      active_tab: this.networkMonitor.captureInfo(tabId).active_tab,
      body_bytes: this.networkMonitor.captureInfo(tabId).body_bytes,
      max_body_bytes: this.networkMonitor.captureInfo(tabId).max_body_bytes,
      note: 'retention limits are controlled by AI_BROWSER_NETWORK_* env only, never by this call',
    };
  }
}

export const networkQueryMethods = Object.fromEntries(
  Object.entries(Object.getOwnPropertyDescriptors(NetworkQueryMethods.prototype))
    .filter(([name]) => name !== 'constructor')
    .map(([name, desc]) => [name, desc.value])
);
