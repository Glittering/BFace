// pm_cdp_lifecycle.js — PageManager 的 CDP entry 生命周期、对话框 arming、身份与网络抓包/监视器（S5 从 page_manager.js 拆出）
//
// 方法以 this = PageManager 实例调用（挂在同一个原型上，见 page_manager.js 末尾）。
// 职责：CDP entry 创建/retire/dispose、Page 域 arming 与 watch 记录、OOPIF 身份传播、
//       Network/Runtime 监视器与 capture 状态机、CDP 消息分发；不负责标签页生命周期。
import { config } from '../shared/config.js';
import { withDeadline } from '../shared/deadline.js';
import findRefUtil from '../shared/find_ref.cjs';
import { MAX_POST_DATA_SIZE, NETWORK_CAPTURE_RESET_REASON } from './network_monitor.js';
import { recordError } from './error_log.js';

const probeRefExpr = findRefUtil.probeRefExpr;
const ACK_MANAGED_DOMAINS = new Set(['Page']);
const FAST_PATH_ACTIONS = new Set(['click', 'hover', 'type', 'setContent', 'clear', 'paste']);
export const NETWORK_CAPTURE_DEFAULT = !(process.env.AI_BROWSER_NETWORK_CAPTURE === '0' || process.env.AI_BROWSER_NETWORK_CAPTURE === 'false');


class CdpLifecycleMethods {
  // ===========================================================================
  // ER-010B Phase A（提案 §3A）：CDP attach 不变量与"验证过的 Ready"契约。
  //
  // 一句话版：`Page` 域启用过的**唯一可信证据**是 entry.acked（由
  // "当前 entry + 同一 wc/wcId/generation + 同一 pending 记录对象 + 未被放弃"
  // 的 fulfillment 写入），而不是 domains 请求登记、不是 attach 成功、更不是
  // "别人也挂了调试器"。快路径的探针 / Runtime.evaluate / Input.dispatchMouseEvent
  // 只在 Ready 为真时允许发出；任何一环失败都 fail-closed。
  //
  // 生命周期唯一事务：
  //   · 创建唯一入口 _newCdpEntry（一个活 wc 永远至多一个 entry，因此至多一条
  //     Page.enable 在途；先 attach → 监听 → 发布 → 才允许 _startArming）；
  //   · 补装唯一启动器 _startArming（唯一 armRequested 声明者、唯一 record 创建者）；
  //   · 清理唯一事务 _retireCdpEntry / _disposeDeadEntry（监听器先摘、detach 只
  //     摘自己 own 的、pending 未决时保留所有权而不是假装取消）；
  //   · 记账清理唯一入口 _cleanupAttempt（身份守卫：record 对象 + wc/wcId/generation）。
  // ===========================================================================

  /** wc 的存活三态（P2-10-02）：unknown ≠ dead —— 量不出就不许 detach/attach。 */
  _wcState(wc) {
    try {
      return (wc && typeof wc.isDestroyed === 'function' && wc.isDestroyed() === true) ? 'dead' : 'alive';
    } catch (_) {
      return 'unknown';
    }
  }

  /**
   * 单一 entry 工厂（§3A.4(a)/§3A.8）。所有 `_cdpTabs` 创建点必须走这里。
   * 返回 null = 本次不创建（close 冻结 / wc 死亡 / 同一活 wc 已有 entry /
   * 监听器安装失败且回滚未证实 / registry 不一致）。arm=true 由工厂在**发布之后**
   * 启动唯一一次补装（P1-16-02：发布先于补装）。
   */
  _newCdpEntry(tabId, wc, opts = {}) {
    const arm = opts.arm === true;
    if (this._closing === true) return null;
    // 1. wc 三态闸门：dead → 先按身份释放旧所有权（监听器摘除成功才释放 registry）；
    //    unknown → 不创建、不动所有权。
    let st;
    try { st = this._wcState(wc); } catch (_) { return null; }
    if (st === 'dead') {
      this._disposeDeadEntry(wc);
      return null;
    }
    if (st === 'unknown') return null;
    // 2. unknown 恢复（同一 wc 曾 own 过附件，现在确认还活着 → 显式还清再重建）。
    const rec = this._tryRecoverUnknown(wc);
    if (rec !== 'no-entry' && rec !== 'recovered') return null;
    // 3. 同一个**活** wc 永远不给第二个 entry —— 无论旧 entry 现役、退休还是中毒。
    if (this._cdpEntriesByWc.get(wc)) return null;
    // 4. 分配（generation 单调，永不复用）。
    const entry = {
      tabId, wc, wcId: wc.id, generation: ++this._cdpGeneration,
      domains: new Set(), pending: new Map(), nextAttemptId: 0,
      acked: new Set(), poisoned: new Set(),
      listener: false, listenerState: 'none', listenerFn: null,
      detachListenerState: 'none', detachListenerFn: null,
      armRequested: false, rollbackPending: false,
      ownedAttachment: false, retired: false, disposing: false,
    };
    // 5. attach：只在**本进程** attach 成功后记 ownedAttachment；外部客户端占着时
    //    attach 抛错 → 不发布任何状态，也永不 detach 别人的会话。
    try {
      wc.debugger.attach('1.3');
      entry.ownedAttachment = true;
    } catch (e) {
      recordError('cdp_attach_failed', {
        tab: tabId,
        message: String((e && e.message) || e).slice(0, 300),
        note: 'debugger.attach 失败（可能被外部客户端占用）；不发布 entry、不 detach',
      });
      return null;
    }
    // 6. 监听器：先存 fn 再注册；注册抛错**绝不**当"没注册成"处理 —— 用同一个 fn
    //    走回滚摘除。摘除被证实 → 不发布 entry（下次调用重试整个创建事务）；
    //    摘除未证实 → entry 以 rollbackPending 保留在两个 registry 里，等待
    //    close()/清理用同一个 fn 重试（P2-12-03：listenerState:'none' 永不作证据）。
    const fn = this._makeCdpListener(tabId, entry);
    entry.listenerFn = fn;
    entry.listenerState = 'removalPending';
    entry.listener = false;
    const detachFn = this._makeCdpDetachListener(tabId, entry, wc);
    entry.detachListenerFn = detachFn;
    entry.detachListenerState = 'removalPending';
    try {
      wc.debugger.on('message', fn);
      entry.listener = true;
      entry.listenerState = 'installed';
      wc.debugger.on('detach', detachFn);
      entry.detachListenerState = 'installed';
    } catch (e) {
      const removed = this._disposeListener(entry);
      if (removed) {
        try {
          if (entry.ownedAttachment) {
            wc.debugger.detach();
            entry.ownedAttachment = false;
          }
        } catch (_e) {
          // F-5：监听器已摘、但 own 的 detach 抛错 —— 绝不丢弃所有权记录。
          // 保留在两个 registry（**不**进现役 _cdpTabs），listenerState:'removed'、
          // listenerFn:null、ownedAttachment:true、detachFailed:true；后续
          // _newCdpEntry 走显式恢复（isAttached → detach），close() 也能从
          // _allCdpEntries 枚举到它重试处置。绝不二次建 entry、绝不丢所有权。
          entry.detachFailed = true;
          entry.listenerState = 'removed';
          entry.listenerFn = null;
          this._cdpEntriesByWc.set(wc, entry);
          this._allCdpEntries.add(entry);
          this._installDestroyedHandler(tabId, entry, wc);
          recordError('cdp_rollback_detach_failed', {
            tab: tabId,
            note: 'listener removed but owned detach threw; ownership retained for retry',
          });
        }
        return null;
      }
      entry.rollbackPending = true;
      entry.listenerState = 'removalFailed';
      this._cdpEntriesByWc.set(wc, entry);
      this._allCdpEntries.add(entry);
      this._installDestroyedHandler(tabId, entry, wc);
      return null;
    }
    // 7. 发布（同一同步轮次：per-wc 弱表 + 强集合 + per-tab 现役表）。
    this._cdpEntriesByWc.set(wc, entry);
    this._allCdpEntries.add(entry);
    this._cdpTabs.set(tabId, entry);
    // 7b. 唯一的 destroyed 消费者（P2-12-02）：幂等，close() 竞态是 no-op。
    this._installDestroyedHandler(tabId, entry, wc);
    // 8. arm=false（只有 _ensureNetworkCapture）绝不补装；arm=true 在**发布之后**
    //    启动唯一一次补装 —— 此时 _cdpTabs.get(tabId) === entry 正是 _startArming
    //    的身份前置条件。
    if (arm) this._startArming(tabId, entry);
    return entry;
  }

  /** 每个 entry 恰好一个 message 监听器（§3A.4(i)）：全回调 try 包裹，异常只落账。 */
  _makeCdpListener(tabId, entry) {
    const capturedWc = entry.wc;
    const capturedWcId = entry.wcId;
    const capturedGeneration = entry.generation;
    return (_event, method, params, sessionId) => {
      try {
        // 派发闸门先于一切状态读取：闸门关着的事件直接丢弃。
        if (entry.listener !== true) return;
        if (entry.listenerState !== 'installed') return;
        if (entry.rollbackPending === true) return;
        // 退休/被替换/正在拆除的 entry 不许再改任何当前 tab 的状态。
        if (this._cdpTabs.get(tabId) !== entry) return;
        if (entry.retired === true || entry.disposing === true) return;
        if (entry.wc !== capturedWc || entry.wcId !== capturedWcId
            || entry.generation !== capturedGeneration) return;
        if (this._wcState(capturedWc) !== 'alive') return;
        const view = this._getView(tabId);
        if (!view || view.webContents !== capturedWc) return;
        this._onCdpMessage(tabId, method, params, entry, sessionId);
      } catch (err) {
        // 异常绝不逃进 EventEmitter；丢弃该事件并落一条可查的账。
        recordError('cdp_listener_callback_failed', {
          tab: tabId, method, generation: capturedGeneration,
          message: String(err && err.message).slice(0, 300),
        });
      }
    };
  }

  /**
   * Electron emits `detach` when the CDP target/session is disconnected outside
   * PageManager. A live WebContents can outlive its CDP entry, so retire that exact
   * entry immediately and let the next independent Ready request create a new one.
   */
  _makeCdpDetachListener(tabId, entry, wc) {
    return (_event, reason) => {
      try {
        if (entry.disposing === true || entry.retired === true) return;
        if (this._cdpTabs.get(tabId) !== entry
            || this._cdpEntriesByWc.get(wc) !== entry
            || entry.wc !== wc || entry.wcId !== wc.id) return;
        // The event proves this entire CDP session is gone. No command still pending
        // on it can affect a later attachment, so abandon its attempts and settle its
        // arming waiter now; otherwise a never-settling Page.enable would pin the old
        // per-WebContents registry forever and prevent a fresh session from attaching.
        const arming = this._dialogWatchArming.get(tabId);
        if (arming && arming.entry === entry && arming.wc === wc) {
          this._dialogWatchArming.delete(tabId);
          if (arming.settled !== true) {
            arming.settled = true;
            arming.resolve(false);
          }
        }
        for (const attempt of entry.pending.values()) {
          if (attempt && typeof attempt === 'object') attempt.abandoned = true;
        }
        entry.pending.clear();
        entry.domains.clear();
        entry.acked.clear();
        entry.poisoned.clear();
        // The event proves the physical attachment is already gone; avoid a second detach.
        entry.ownedAttachment = false;
        recordError('cdp_debugger_detached', {
          tab: tabId,
          reason: String(reason || 'unknown').slice(0, 100),
          generation: entry.generation,
        });
        this._retireCdpEntry(tabId, entry, 'debugger-detached');
      } catch (err) {
        recordError('cdp_detach_cleanup_failed', {
          tab: tabId,
          generation: entry.generation,
          message: String(err && err.message).slice(0, 200),
        });
      }
    };
  }

  _installDestroyedHandler(tabId, entry, wc) {
    try {
      wc.on('destroyed', () => { this._onWebContentsDestroyed(tabId, entry, wc); });
    } catch (_) { /* 已销毁的 wc 不会再发事件；此处无账可落 */ }
  }

  /** 唯一的 destroyed 消费路径（§3A.4(d)）：身份不匹配直接返回，绝不误删后任。 */
  _onWebContentsDestroyed(tabId, entry, wc) {
    if (this._cdpEntriesByWc.get(wc) !== entry) return; // 已释放 / 已被替换：幂等 no-op
    if (this._cdpTabs.get(tabId) === entry) this._cdpTabs.delete(tabId);
    this._dropWatchRecordIfOwned(tabId, entry, wc);
    this._dropArmingRecordIfOwned(tabId, entry, wc);
    entry.retired = true;
    this._disposeDeadEntry(wc);
  }

  /** 监听器拆除（§3A.4(i)）：先关派发闸，再用**同一个** listenerFn 摘物理监听。 */
  _disposeListener(entry) {
    let ok = true;
    if (entry.listenerState !== 'none' && entry.listenerState !== 'removed') {
      if (!entry.listenerFn) {
        entry.listenerState = 'removalFailed';
        entry.listener = false;
        recordError('cdp_listener_fn_missing', { tab: entry.tabId });
        ok = false;
      } else {
        entry.listener = false;
        entry.listenerState = 'removalPending';
        try {
          entry.wc.debugger.removeListener('message', entry.listenerFn);
          entry.listenerFn = null;
          entry.rollbackPending = false;
          entry.listenerState = 'removed';
        } catch (_) {
          entry.listenerState = 'removalFailed';
          recordError('cdp_listener_remove_failed', { tab: entry.tabId });
          ok = false;
        }
      }
    }
    if (entry.detachListenerState !== 'none' && entry.detachListenerState !== 'removed') {
      if (!entry.detachListenerFn) {
        entry.detachListenerState = 'removalFailed';
        recordError('cdp_detach_listener_fn_missing', { tab: entry.tabId });
        ok = false;
      } else {
        entry.detachListenerState = 'removalPending';
        try {
          entry.wc.debugger.removeListener('detach', entry.detachListenerFn);
          entry.detachListenerFn = null;
          entry.detachListenerState = 'removed';
        } catch (_) {
          entry.detachListenerState = 'removalFailed';
          recordError('cdp_detach_listener_remove_failed', { tab: entry.tabId });
          ok = false;
        }
      }
    }
    return ok;
  }

  /** 死亡/销毁 wc 的处置：监听器先摘；摘不成就保留全部所有权（绝不假装干净）。 */
  _disposeDeadEntry(wc) {
    const entry = this._cdpEntriesByWc.get(wc);
    if (!entry) return 'no-entry';
    // WebContents 已销毁，任何还挂在 Network.disable 上的调用方都不可能再拿到
    // “域仍开着”的确认；先如实释放等待方，再处理监听器/登记表。
    this._settleNetworkStop(entry, false);
    // 已销毁的 wc 也要先做监听器处置 —— 这个返回值是权威：失败意味着回调可能还在派发。
    if (!this._disposeListener(entry)) return 'retained-listener';
    for (const [domain, attempt] of Array.from(entry.pending)) {
      if (entry.pending.get(domain) === attempt) {
        entry.pending.delete(domain);
        entry.domains.delete(domain);
        entry.acked.delete(domain);
        entry.poisoned.delete(domain);
      }
    }
    entry.ownedAttachment = false;
    this._releaseEntryRegistries(entry);
    return 'released';
  }

  _releaseEntryRegistries(entry) {
    try {
      // _cdpTabs 也按身份摘：_disposeDeadEntry 会从 _newCdpEntry 的死亡 wc 分支进
      // 来 —— 若当前 tab 指针就是本 entry 必须一并摘掉，否则登记表干净了却留下
      // 一个指向死 entry 的"现役"指针；同样绝不删后任 entry 的值。
      if (this._cdpTabs.get(entry.tabId) === entry) this._cdpTabs.delete(entry.tabId);
      if (entry.wc && this._cdpEntriesByWc.get(entry.wc) === entry) this._cdpEntriesByWc.delete(entry.wc);
      this._allCdpEntries.delete(entry);
    } catch (_) { /* WeakMap 摘除失败（wc 已死）不影响强集合的释放 */ }
  }

  /**
   * 唯一退休事务（§3A.8）：所有退役路径（视图替换 / 关 tab / 空闲拆除 / close）
   * 都走这里。pending 未决时保留所有权（不把 detach 当取消）；监听器摘除失败时
   * 保留 entry 等待同一个 fn 的重试。
   */
  _retireCdpEntry(tabId, entry, _reason) {
    if (!entry || entry.disposing === true) return false;
    entry.disposing = true;
    try {
      if (this._cdpTabs.get(tabId) === entry) this._cdpTabs.delete(tabId);
      entry.retired = true;
      // A stop request may be waiting on a Network.disable that can no longer
      // settle (or whose tab is going away). Release the waiter; a destroyed or
      // retired entry can never confirm a live capture domain.
      this._settleNetworkStop(entry, false);

      // 1. 先关派发并摘掉本 entry 自己的监听器，才允许 detach。
      const listenerGone = this._disposeListener(entry);
      // 2. watch/arming 记录只按 record 身份摘（绝不碰后任 entry 的）。
      this._dropWatchRecordIfOwned(tabId, entry, entry.wc);
      this._dropArmingRecordIfOwned(tabId, entry, entry.wc);
      if (!listenerGone) return 'retained-listener';   // 绝不假装 Disposed

      const st = this._wcState(entry.wc);
      // 3. 只 detach 本进程 own 的附件，且只在无在途 attempt 时。
      if (entry.ownedAttachment && st === 'alive' && entry.pending.size === 0) {
        try {
          entry.wc.debugger.detach();
          entry.ownedAttachment = false;
          entry.detachFailed = false;
        } catch (_) {
          entry.detachFailed = true;
          recordError('cdp_detach_failed', { tab: tabId, note: 'ownership retained' });
          return 'retained-detach';
        }
      }
      if (entry.detachFailed === true) return 'retained-detach';

      // 4. attempt 可能还在跑、或所有权状态未知 → 保留 entry（退休但留在 per-wc registry）。
      if (st !== 'dead' && entry.pending.size > 0) return 'retired-pending';
      if (st === 'unknown' && entry.ownedAttachment) return 'retained-unknown';
      if (entry.cleanupFailed === true) return 'retained-cleanup';

      // 5. 无在途、无所有权义务：释放两个 registry。
      this._releaseEntryRegistries(entry);
      return 'disposed';
    } finally {
      entry.disposing = false;
    }
  }

  /** 退休 entry 的最后一条 pending 结清后的收尾（§3A.3/§3A.8）。 */
  _finalizeRetiredEntry(entry) {
    if (!entry || !entry.retired || entry.pending.size > 0) return false;
    // 此前的摘除失败**不**阻塞重试；只有可证实的物理状态或无关失败才保留。
    if (entry.detachFailed === true) return false;
    if (entry.cleanupFailed === true) return false;
    if (entry.ownedAttachment && this._wcState(entry.wc) === 'unknown') return false;

    if (!this._disposeListener(entry)) return false;
    const st = this._wcState(entry.wc);
    if (entry.ownedAttachment && st === 'alive') {
      try {
        entry.wc.debugger.detach();
        entry.ownedAttachment = false;
      } catch (_) {
        entry.detachFailed = true;
        recordError('cdp_detach_failed', { tab: entry.tabId });
        return false;
      }
    }
    if (entry.ownedAttachment && st === 'unknown') return false;
    if (st === 'dead') entry.ownedAttachment = false;

    this._releaseEntryRegistries(entry);
    return true;
  }

  /** unknown → alive 的显式恢复（P2-10-02）：先核对 isAttached，绝不盲 attach。 */
  _tryRecoverUnknown(wc) {
    const existing = this._cdpEntriesByWc.get(wc);
    if (!existing || existing.ownedAttachment !== true) return 'no-entry';
    if (this._wcState(wc) !== 'alive') return 'retained-unknown';
    if (existing.pending.size > 0) return 'retained-pending';
    if (!this._disposeListener(existing)) return 'retained-listener';
    try {
      if (wc.debugger.isAttached()) wc.debugger.detach();
      existing.ownedAttachment = false;
    } catch (_) {
      existing.detachFailed = true;
      return 'retained-detach';
    }
    this._releaseEntryRegistries(existing);
    return 'recovered';
  }

  /**
   * 唯一的 attempt 记账清理入口（§3A.4(f)）。身份 = pending **record 对象** +
   * entry 的 wc 对象 / wcId / generation；attemptId 只进日志，永不参与判定。
   * 退休 entry 只能清理它自己，永远碰不到后任。
   */
  _cleanupAttempt(tabId, entry, domain, attempt, event) {
    try {
      const current = this._cdpTabs.get(tabId) === entry;
      const retired = entry.retired === true && this._cdpEntriesByWc.get(entry.wc) === entry;
      if (!current && !retired) return 'stale-entry';
      if (!attempt) return 'stale-attempt';
      if (!entry.wc || !attempt.wc || entry.wc !== attempt.wc
          || entry.wcId !== attempt.wcId) {
        if (entry.pending.get(domain) === attempt) entry.pending.delete(domain);
        return 'stale-wc';
      }
      if (entry.generation !== attempt.generation) return 'stale-generation';
      // record 对象身份是唯一权威；attemptId 只用于日志。
      if (entry.pending.get(domain) !== attempt) return 'stale-attempt';

      const managed = ACK_MANAGED_DOMAINS.has(domain);

      if (event === 'fulfilled') {
        // 被放弃的 attempt 迟到 fulfill **绝不**补写 acked（不造伪回执）。
        if (!attempt.abandoned && current && managed) entry.acked.add(domain);
        entry.pending.delete(domain);
        entry.poisoned.delete(domain);
        // F-2：被放弃 attempt 的迟到结清 = 已确认结算的失败 → 发放一次性重试许可。
        if (managed && attempt.abandoned && entry.armRequested === true) {
          entry.armRetryPermit = true;
        }
      } else if (event === 'timeout') {
        entry.poisoned.add(domain);              // pending **故意保留**
      } else {                                    // 'rejected' | 'sync-throw' | 'non-thenable'
        entry.pending.delete(domain);
        // legacy 撤销记账适用于所有域：enable 失败下次重试（旧行为保留）。
        entry.domains.delete(domain);
        if (managed) entry.acked.delete(domain);
        entry.poisoned.delete(domain);
        // F-2：普通 rejection 同样是一次已确认结清 → 发放一次性重试许可。
        if (managed && entry.armRequested === true) entry.armRetryPermit = true;
      }

      // Page watch/arming records belong to the Page attempt. An unrelated domain
      // settling on the live entry must not invalidate that independent readiness.
      // A retired entry still releases its own records when any pending attempt settles.
      if (domain === 'Page' || retired) {
        this._dropWatchRecordIfOwned(tabId, entry, entry.wc);
        this._dropArmingRecordIfOwned(tabId, entry, entry.wc);
      }
      if (entry.retired && entry.pending.size === 0) this._finalizeRetiredEntry(entry);
      return 'cleaned';
    } catch (_) {
      // 清理自身抛错：保留所有权并把失败亮给 close/生命周期，绝不假装清干净。
      try {
        entry.cleanupFailed = true;
        entry.poisoned.add(domain);
        if (entry.retired || this._cdpTabs.get(tabId) !== entry) entry.retired = true;
        if (!this._allCdpEntries.has(entry)) this._allCdpEntries.add(entry);
      } catch (_e) {}
      return 'cleanup-failed';
    }
  }

  /** 超时（预算耗尽）路径：标 abandoned + poisoned；pending 保留，绝不重叠新 attempt。 */
  _markAttemptAbandoned(tabId, entry, domain, attempt) {
    const current = this._cdpTabs.get(tabId) === entry;
    const retired = entry.retired === true && this._cdpEntriesByWc.get(entry.wc) === entry;
    if (!current && !retired) return false;
    if (entry.pending.get(domain) !== attempt) return false;
    if (attempt.wc !== entry.wc || attempt.wcId !== entry.wcId
        || attempt.generation !== entry.generation) return false;
    attempt.abandoned = true;
    entry.poisoned.add(domain);
    return true;
  }

  _setWatchRecord(tabId, wc, entry) {
    // 只有"本 tabId 的现役 entry 且由这个活 wc 持有"才能拥有盯梢记录。
    if (this._cdpTabs.get(tabId) !== entry) return false;
    if (!wc || entry.wc !== wc || entry.wcId !== wc.id || this._wcState(wc) !== 'alive') return false;
    this._dialogWatched.set(tabId, { wc, wcId: wc.id, entry, hooked: true });
    return true;
  }

  _dropWatchRecordIfOwned(tabId, entry, wc) {
    const rec = this._dialogWatched.get(tabId);
    if (!rec) return false;
    if (rec.entry !== entry) return false;            // 绝不摘新 entry 的记录
    if (wc && rec.wc !== wc) return false;            // 绝不摘别的 wc 的记录
    this._dialogWatched.delete(tabId);
    return true;
  }

  _dropArmingRecordIfOwned(tabId, entry, wc) {
    const rec = this._dialogWatchArming.get(tabId);
    if (!rec) return false;
    if (rec.entry !== entry) return false;
    if (wc && rec.wc !== wc) return false;
    this._dialogWatchArming.delete(tabId);
    return true;
  }

  /** wc 绑定的"已盯住"判定（§3A.4(d)）：记录、wc、现役 entry 三者必须同身。 */
  _isDialogWatched(tabId, view) {
    const rec = this._dialogWatched.get(tabId);
    const wc = view && view.webContents;
    if (!rec || !wc) return false;
    return rec.wc === wc && this._wcState(wc) === 'alive' && rec.wcId === wc.id
      && rec.hooked === true && this._cdpTabs.get(tabId) === rec.entry;
  }

  /** 持久成功态（P1-13-02 / T-ATT-78）：arming record 早已删除后，warm 请求仍从这里读到 true。 */
  _isArmingComplete(entry, wc, tabId) {
    return !!entry && this._cdpTabs.get(tabId) === entry && entry.wc === wc
      && entry.wcId === wc.id && entry.listener === true && entry.listenerState === 'installed'
      && entry.rollbackPending !== true && entry.acked.has('Page')
      && !entry.pending.has('Page') && !entry.poisoned.has('Page')
      && this._isDialogWatched(tabId, { webContents: wc });
  }

  /**
   * 唯一的补装启动器（§3A.4(c)）：唯一把 armRequested 从 false 翻成 true 的人，
   * 唯一创建并发布 arming record 的人。record 在 _armDialogWatch 第一个 await 之前
   * 就同步存在，并发请求必然拿到同一条 promise。
   */
  _startArming(tabId, entry) {
    if (!entry || this._cdpTabs.get(tabId) !== entry) return null;
    const wc = entry.wc;
    if (!wc || entry.wcId !== wc.id || this._wcState(wc) !== 'alive') return null;
    if (entry.retired === true || entry.disposing === true) return null;
    let rec = this._dialogWatchArming.get(tabId);
    if (rec && rec.entry === entry && rec.wc === wc) return rec.promise; // 在途复用
    if (rec) this._dropArmingRecordIfOwned(tabId, rec.entry, rec.wc);    // 只清过期 entry 的
    if (this._isArmingComplete(entry, wc, tabId)) return Promise.resolve(true);
    if (entry.pending.has('Page')) return null;   // F-2：绝不与在途 attempt 重叠
    if (entry.poisoned.has('Page')) return null;
    if (entry.armRequested === true) {
      // F-2：上一发 Page 尝试确认结清后发放的一次性许可。armRequested 单调
      // （false → true），重试绝不重置它；许可用完即焚。
      if (entry.armRetryPermit !== true) return null;
      entry.armRetryPermit = false;
    } else {
      // 原子声明：所有闸门都过了，promote 永远不会被自家 flag 拒掉（P1-14-02）。
      entry.armRequested = true;
    }
    let resolveRecord;
    rec = { wc, wcId: wc.id, entry, settled: false,
            promise: new Promise((resolve) => { resolveRecord = resolve; }),
            resolve: resolveRecord };
    this._dialogWatchArming.set(tabId, rec);       // 任何 await 之前先可见
    (async () => {
      let ok = false;
      try { ok = await this._armDialogWatch(tabId, { webContents: wc }, rec); }
      catch (err) {
        recordError('cdp_arming_failed', { tab: tabId, message: String(err && err.message).slice(0, 300) });
        entry.armFailure = 'async-throw';
        ok = false;
      } finally {
        rec.settled = true;
        rec.resolve(ok === true);                  // 永不产生 unhandled rejection
        if (this._dialogWatchArming.get(tabId) === rec) this._dialogWatchArming.delete(tabId);
      }
    })().catch(() => {
      rec.settled = true;
      rec.resolve(false);
      if (this._dialogWatchArming.get(tabId) === rec) this._dialogWatchArming.delete(tabId);
    });
    return rec.promise;
  }

  /** 已发布的 arm:false entry 的在位晋升：同一 entry、同一监听器、绝不二次 attach。 */
  _promoteEntryArming(tabId, entry) {
    if (!entry || this._cdpTabs.get(tabId) !== entry) return false;
    const wc = entry.wc;
    if (!wc || entry.wcId !== wc.id || this._wcState(wc) !== 'alive') return false;
    if (this._isArmingComplete(entry, wc, tabId)) return true;   // 已确认
    if (entry.poisoned.has('Page')) return false;                // 不盲目重启
    const rec = this._dialogWatchArming.get(tabId);
    if (rec && rec.entry === entry && rec.wc === wc) return true; // 同一条 promise
    if (entry.armRequested === true && entry.armRetryPermit !== true) return false; // 上一次已失败（结清许可除外）
    // 这里**不**置 armRequested：_startArming 是那个翻位的唯一声明者（P1-14-02）。
    return this._startArming(tabId, entry) !== null;
  }

  /**
   * 唯一的补装请求路径（§3A.4(c)）：_ensurePageReady / executeAction 外沿 /
   * 导航钩子都从这里进。返回 promise 或 null；null = 现在不 ready，
   * **绝不**对已确认的 entry 返回 null（warm 短路在 in-flight map 之前）。
   */
  _requestEntryArming(tabId, view) {
    const v = view || this._getView(tabId);
    const wc = v && v.webContents;
    if (!wc || this._wcState(wc) !== 'alive') return null;
    let entry = this._cdpTabs.get(tabId);
    if (!entry || entry.wc !== wc || entry.wcId !== wc.id) {
      entry = this._newCdpEntry(tabId, wc, { arm: true }); // 工厂启动唯一一次补装
      if (!entry) entry = this._cdpEntriesByWc.get(wc) || null;
      if (!entry || entry.wc !== wc) return null;
    }
    if (this._isArmingComplete(entry, wc, tabId)) return Promise.resolve(true); // warm
    if (entry.poisoned.has('Page')) return null;
    const rec = this._dialogWatchArming.get(tabId);
    if (rec && rec.entry === entry && rec.wc === wc) return rec.promise;        // 在途
    if (entry.armRequested === true && entry.armRetryPermit !== true) return null; // 失败过；不盲启（结清许可除外）
    if (!this._promoteEntryArming(tabId, entry)) return null;                   // arm:false 晋升
    const started = this._dialogWatchArming.get(tabId);
    return started && started.entry === entry && started.wc === wc ? started.promise : null;
  }

  /**
   * 私有 Ready 闸（§3A.4(e)）：每个有资格的快路径动作在探针/任何 sendCommand 之前
   * 必须通过。绝不裸 await enable promise —— 只 await 有界（预算内）的 arming 结果，
   * 所以"永不返回的命令"也只损失预算、不挂死动作。
   */
  async _ensurePageReady(tabId, view) {
    // T-ATT-39：isDestroyed() 抛错 = wc 状态**未知** —— 绝不让这个异常从 Ready 路径
    // 逃出去，也绝不 attach/detach/建新 entry。一切存活判断经 _wcState（内部
    // try/catch 归一为 'unknown'）→ 一律 fail-closed not-ready。
    let wc = null;
    try {
      wc = view && view.webContents;
    } catch (_) {
      return { ready: false, reason: 'no-view' };
    }
    if (!wc) return { ready: false, reason: 'no-view' };
    if (this._wcState(wc) !== 'alive') return { ready: false, reason: 'wc-unknown' };
    let wcId;
    try {
      wcId = wc.id;
    } catch (_) {
      return { ready: false, reason: 'wc-unknown' };
    }
    const sameView = () => {
      const cur = this._getView(tabId);
      return !!cur && cur.webContents === wc && this._wcState(wc) === 'alive' && wc.id === wcId;
    };
    try {
      const entry0 = this._cdpTabs.get(tabId);
      if (entry0 && entry0.wc === wc && entry0.poisoned && entry0.poisoned.has('Page')) {
        return { ready: false, reason: 'page-poisoned' };
      }
      // 旧 wc 名下的中毒 entry 不得牵连本 wc：创建前置只负责安全退役/建档，
      // 绝不直接发 Page.enable（F-2：enable 只能由 arming 记录路径发出）。
      this._ensureCdp(tabId, view, 'Page', { createOnly: true });
      // 唯一工厂请求路径：无 entry 时以 {arm:true} 创建；arm:false 在位时幂等晋升。
      const arming = this._requestEntryArming(tabId, view);
      if (!arming) return { ready: false, reason: 'arming-unavailable' };
      const armed = await arming;
      if (!sameView()) return { ready: false, reason: 'view-replaced' };
      const entry = this._cdpTabs.get(tabId);
      if (!entry || entry.wc !== wc) return { ready: false, reason: 'entry-not-owned' };
      if (entry.listener !== true || entry.listenerState !== 'installed'
          || entry.rollbackPending === true) {
        return { ready: false, reason: 'listener-missing' };
      }
      if (entry.poisoned.has('Page')) return { ready: false, reason: 'page-poisoned' };
      if (entry.pending.has('Page')) return { ready: false, reason: 'page-enabling' };
      if (!entry.acked.has('Page')) return { ready: false, reason: 'page-not-acked' };
      if (!armed) return { ready: false, reason: 'page-not-confirmed' };
      if (!this._isDialogWatched(tabId, view)) return { ready: false, reason: 'dialog-not-watched' };
      if (!wc.debugger.isAttached()) return { ready: false, reason: 'detached' };
      return { ready: true, wc, wcId };
    } catch (_) {
      return { ready: false, reason: 'ready-check-failed' };
    }
  }

  /**
   * 目标感知闸（提案 §3A.6 顺序 + §4 资格判定）。只对有资格的顶层 `e:` 动作调用。
   *
   * 返回三态，严格区分（不能合并）：
   *   'fast'   —— Ready 成功 → 恰好一次探针 → 探针后复核通过 → DTO 判定唯一
   *               data-ai-id 命中 → 调用方跳过 AX/DOM 准备直接动作；
   *   'legacy' —— Ready 成功且探针**确实跑过**、但 DTO 不合格/不确定/抛错：
   *               调用方走原样的 _ensureAxHandles + findRefExpr 旧路线；
   *   'closed' —— Ready 失败、或探针后身份/Ready 复核失败：fail-closed，调用方
   *               不得发探针/Runtime/Input，也不得做 AX/DOM CDP 准备，只走
   *               既有的非 CDP preload 兜底或如实失败路径。
   */
  async _targetAwareGate(view, action, target, tid, opts = {}) {
    // Existing callers keep the compact string contract. Click requests opt into
    // a structured decision so a fail-closed result can explain *why* readiness
    // failed without weakening the gate or leaking raw exception details.
    const decision = (mode, reason) => opts.diagnostics === true
      ? { mode, ...(reason ? { reason: String(reason).slice(0, 64) } : {}) }
      : mode;
    if (!FAST_PATH_ACTIONS.has(action)) return decision('legacy');
    if (!/^e:/.test(String(target || ''))) return decision('legacy');
    // 1. Ready gate: every not-ready state fails closed before probe or CDP work.
    const ready = await this._ensurePageReady(tid, view);
    if (!ready || ready.ready !== true) {
      return decision('closed', ready && ready.reason ? ready.reason : 'not-ready');
    }
    const wc = ready.wc;
    const wcId = ready.wcId;
    const dbg = wc.debugger;
    // 2. Exactly one probe: use the captured wc.debugger (never re-resolve a new
    // view mid-transaction). A failed/uncertain probe is legacy, never a second probe.
    let dto = null;
    try {
      const r = await withDeadline(
        dbg.sendCommand('Runtime.evaluate', {
          expression: probeRefExpr(JSON.stringify(String(target))),
          returnByValue: true,
        }),
        1500,
        'er010b_probe'
      );
      const v = r && r.result && r.result.value;
      if (v && typeof v === 'object') dto = v;
    } catch (_) { dto = null; } // Probe ran but is uncertain → legacy; never issue a second probe.
    // 3. Revalidate captured view/entry/listener/acked/pending/poisoned/watch/attachment
    // after the probe. Any change is fail-closed, not legacy. Keep this in one guarded
    // boundary: a throwing getter or ownership check must never escape into input.
    try {
      const cur = this._getView(tid);
      const viewOk = !!cur && cur.webContents === wc && this._wcState(wc) === 'alive'
        && wc.id === wcId;
      if (!viewOk) return decision('closed', 'view-replaced');
      const entry = this._cdpTabs.get(tid);
      if (!entry) return decision('closed', 'entry-not-owned');
      if (entry.wc !== wc || entry.wcId !== wcId) return decision('closed', 'view-replaced');
      if (entry.listener !== true || entry.listenerState !== 'installed'
          || entry.rollbackPending === true) return decision('closed', 'listener-missing');
      if (entry.poisoned.has('Page')) return decision('closed', 'page-poisoned');
      if (entry.pending.has('Page')) return decision('closed', 'page-enabling');
      if (!entry.acked.has('Page')) return decision('closed', 'page-not-acked');
      if (!this._isDialogWatched(tid, cur)) return decision('closed', 'dialog-not-watched');
      if (!dbg.isAttached()) return decision('closed', 'detached');
    } catch (_) {
      return decision('closed', 'post-probe-check-failed');
    }
    // 4. Fast-path qualification: one global data-ai-id match, still connected.
    if (dto && dto.found === true && dto.count === 1
        && dto.matchedBy === 'data-ai-id' && dto.connected === true) {
      return decision('fast');
    }
    return decision('legacy');
  }

  _ensureCdp(tabId, view, domain, opts = {}) {
    // ER-010B §3A.3 十四步序列。概要：
    //   校验 wc → （缺 entry 则工厂创建，arm:true）→ 外主校验（他人 entry 先退休）→
    //   poisoned/cleanupFailed 拒发 → acked 短路 → 在途共享（托管域）/legacy 去重 →
    //   同步 throw / 非 thenable 的身份化清理 → 创建 attempt → 结清 handler → 返回裸 promise。
    const managed = ACK_MANAGED_DOMAINS.has(domain);
    // 1. 解析并校验 wc（活着、没销毁）。
    let wc = null;
    try { wc = view && view.webContents; } catch (_) { return undefined; }
    if (!wc || !wc.debugger || this._wcState(wc) !== 'alive') return undefined;
    // 2. 无 entry → 工厂创建（attach/监听/发布/补装都归工厂事务）。
    let entry = this._cdpTabs.get(tabId);
    let factoryCreated = false;
    if (!entry) {
      entry = this._newCdpEntry(tabId, wc, { arm: true });
      if (!entry) return undefined;
      factoryCreated = true;
    }
    // 5. entry 属于别的 wc：绝不写进别人的 entry。退休它，再为当前 wc 建新 entry。
    if (entry.wc !== wc) {
      this._retireCdpEntry(tabId, entry, 'view-replaced');
      entry = this._newCdpEntry(tabId, wc, { arm: true });
      if (!entry) return undefined;
      factoryCreated = true;
    }
    // 6. poisoned：绝不与被放弃的 attempt 重叠发命令。
    if (entry.poisoned.has(domain)) return undefined;
    // 6b. 清理失败过的 entry 不许再当现役用；留给 close()/清理枚举（P3-10-01）。
    if (entry.cleanupFailed === true) return undefined;
    // 7. 托管域已 acked 且无在途：不再发第二条 enable。
    if (managed && entry.acked.has(domain) && !entry.pending.has(domain)) return undefined;
    // 8. 在途 attempt：
    if (entry.pending.has(domain)) {
      // 托管域（Page）：所有调用方共享同一条 attempt promise（不重复发）。
      if (managed) return entry.pending.get(domain).promise;
      // legacy 域：保持旧语义 —— 第二个调用方看到 domains 已登记，拿 undefined。
      return undefined;
    }
    // 9. domains 有登记但无 acked 也无 pending：
    if (entry.domains.has(domain)) {
      if (managed) {
        entry.domains.delete(domain);   // 只删托管域的陈旧请求登记；legacy 记账不碰
      } else {
        return undefined;               // legacy 去重（domains 是 legacy 的成功账本）
      }
    }
    // 9b. F-1：本次调用由工厂新建的 arm:true entry —— 工厂自带的补装就是本次唯一
    //     的 Page.enable 尝试。走到这里说明它没有可共享的在途 promise（同步 throw /
    //     非 thenable / 未启动），外层绝不再补发第二条。
    if (factoryCreated && managed) return undefined;
    // 9c. F-2：_ensurePageReady 的创建前置（createOnly）只建档/退役/共享在途，
    //     绝不直接发 enable —— Page.enable 只允许由 arming 记录路径
    //     （_armDialogWatch → _ensureCdp）发出。
    if (opts.createOnly === true && managed) {
      const inflight = entry.pending.get(domain);
      return inflight ? inflight.promise : undefined;
    }
    // 10. sendCommand 独立 try：同步 throw 做身份化清理后返回 undefined（row 9），
    //     绝不留半条域记录给外层 catch 吞掉。
    let p;
    try {
      p = wc.debugger.sendCommand(domain + '.enable');
    } catch (e) {
      try {
        if (this._cdpTabs.get(tabId) === entry) {
          entry.pending.delete(domain);
          entry.domains.delete(domain);
          if (managed) entry.acked.delete(domain);
          entry.poisoned.delete(domain);
          // F-2（Controller 澄清）：同步 throw / 非 thenable 已确认结清，但许可
          // **不得**在本次请求内被消费 —— 发放推迟到当前调用栈展开之后，只允许
          // 下一次独立的 Page-ready 请求消费；同一次 _ensurePageReady / 失败动作
          // 绝不内联重试。armRequested 保持单调，不在这里重置。
          if (managed && entry.armRequested === true) {
            Promise.resolve().then(() => {
              if (this._cdpTabs.get(tabId) === entry
                  && !entry.pending.has(domain) && !entry.poisoned.has(domain)
                  && entry.armRequested === true) {
                entry.armRetryPermit = true;
              }
            });
          }
        }
      } catch (_e) {}
      recordError('cdp_enable_sync_failed', {
        tab: tabId, domain,
        message: String((e && e.message) || e).slice(0, 300),
        note: 'sendCommand 同步抛错：不记任何域账，下次调用重试',
      });
      return undefined;
    }
    // 11. 非 thenable：同样清理（row 10），"登记过"绝不被当成"启用成功"。
    if (!p || typeof p.then !== 'function') {
      try {
        if (this._cdpTabs.get(tabId) === entry) {
          entry.pending.delete(domain);
          entry.domains.delete(domain);
          if (managed) entry.acked.delete(domain);
          entry.poisoned.delete(domain);
          // F-2（Controller 澄清）：同步 throw / 非 thenable 已确认结清，但许可
          // **不得**在本次请求内被消费 —— 发放推迟到当前调用栈展开之后，只允许
          // 下一次独立的 Page-ready 请求消费；同一次 _ensurePageReady / 失败动作
          // 绝不内联重试。armRequested 保持单调，不在这里重置。
          if (managed && entry.armRequested === true) {
            Promise.resolve().then(() => {
              if (this._cdpTabs.get(tabId) === entry
                  && !entry.pending.has(domain) && !entry.poisoned.has(domain)
                  && entry.armRequested === true) {
                entry.armRetryPermit = true;
              }
            });
          }
        }
      } catch (_e) {}
      recordError('cdp_enable_unconfirmed', {
        tab: tabId, domain,
        note: 'sendCommand 未返回 promise：无法确认启用结果，不记任何域账',
      });
      return undefined;
    }
    // 12. attempt 记录：抓同一条 promise、entry 当时的 wc/wcId/generation。
    const attempt = {
      attemptId: ++entry.nextAttemptId,
      generation: entry.generation,
      promise: p, wc, wcId: entry.wcId, abandoned: false,
    };
    entry.domains.add(domain);
    entry.pending.set(domain, attempt);
    // 13. 结清 handler（独立 reaction；导数 promise 吞掉，裸 promise 留给等待方）。
    //     acked 只在这里、只在 fulfilled + 现役 + 未放弃 + 托管域时写入。
    const settled = p.then(
      () => { this._cleanupAttempt(tabId, entry, domain, attempt, 'fulfilled'); },
      (e) => {
        this._cleanupAttempt(tabId, entry, domain, attempt, 'rejected');
        recordError('cdp_enable_failed', {
          tab: tabId, domain,
          message: String((e && e.message) || e).slice(0, 300),
          note: 'CDP 域启用失败，已撤销记账（下次调用会重试）',
        });
        throw e;   // 让等待方（有界 await）如常观察到 rejection
      }
    );
    settled.catch(() => {});
    // 14. 返回裸 promise（同一批调用方共享）。
    return p;
  }

  /**
   * 把浏览器身份交给内核：UA + UA-CH 元数据 + Accept-Language 一次下发。
   *
   * 为什么不能只靠 webContents.setUserAgent：那条改的**只有 UA 字符串**，
   * 内核的 client hints 仍按自己那一套算。实测（2026-11-01，postman-echo）：
   * 文档导航请求里 sec-ch-ua 三个头**一个都不发**，而同页 fetch 却发
   * `"Chromium";v="130"`（没有 Google Chrome 品牌），UA 却写着
   * `Macintosh … Chrome/130.0.0.0` —— UA / 头 / 页面 JS 三处各说一套。
   * CDP 这条带上 userAgentMetadata，由内核同时供给 header 与
   * navigator.userAgentData，不需要往页面 world 注入任何脚本。
   *
   * 时序：命令在 renderer 刚就绪时**响应回不来**（本文件多处踩过），所以
   * 发了不等；生效与否由 ui.server_info 的 identity 字段暴露，不靠猜。
   */
  _applyIdentity(tabId, view) {
    try {
      const wc = view.webContents;
      if (!wc || wc.isDestroyed() || typeof wc.debugger?.sendCommand !== 'function') return false;
      if (!this._cdpTabs.has(tabId)) {
        // ER-010B §3A.4(a)：创建统一走 entry 工厂（arm:true → 发布后启动唯一一次补装）。
        // 工厂返回 null 时（同一活 wc 已有保留 entry / 监听器回滚未证实），若那是本 wc
        // 的 arm:false entry，则按工厂契约在位晋升，绝不另立第二条 entry/监听器。
        const created = this._newCdpEntry(tabId, wc, { arm: true });
        if (!created) {
          const existing = this._cdpEntriesByWc.get(wc);
          if (existing && existing.wc === wc && existing.armRequested === false) {
            this._promoteEntryArming(tabId, existing);
          }
        }
      }
      const p = wc.debugger.sendCommand('Network.setUserAgentOverride', this._identityOverrideParams());
      if (p && typeof p.catch === 'function') {
        p.catch((e) => recordError('identity_override_failed', {
          tab: tabId,
          message: String((e && e.message) || e).slice(0, 300),
          note: 'UA-CH 元数据未生效，页面读到的 navigator.userAgentData 会与 UA 不一致',
        }));
      }
      // 主帧 override 不会传播到 cross-origin iframe（OOPIF）。那里是独立进程、
      // 独立的 JS 环境；不补这一层，hCaptcha 等在子帧里看到的是内核默认的
      // Electron UA + Chromium-only brands，而顶层拿到的是 config identity，
      // 两处对不上，风控拿到的是一份自相矛盾的身份（实测 2026-12-27）。
      const entry = this._cdpTabs.get(tabId);
      if (entry && entry.wc === wc) {
        if (entry.identityAttachRequested !== true) {
          entry.identityAttachRequested = true;
          this._requestIdentitySubframes(tabId, entry, '');
        }
      } else {
        recordError('identity_subframe_unavailable', {
          tab: tabId,
          note: 'CDP entry 未创建，子帧身份覆盖（Target.setAutoAttach）无法安装',
        });
      }
      this._identityApplied.add(tabId);
      return true;
    } catch (e) {
      recordError('identity_override_failed', {
        tab: tabId,
        message: String((e && e.message) || e).slice(0, 300),
        note: 'CDP 会话没建起来，身份只落到 webContents.setUserAgent 那一层',
      });
      return false;
    }
  }

  /**
   * `Network.setUserAgentOverride` 的唯一参数表：主帧与每个子帧共用同一份。
   *
   * 不覆盖 acceptLanguage：CDP 的 acceptLanguage 只改当前 document（及经同一条
   * override 覆盖的 iframe），dedicated Worker 的 navigator.languages 仍由浏览器
   * 默认值决定。2026-12-27 实测 macOS zh-CN 下覆盖成 `zh-CN,zh` 后，页面/iframe
   * languages 变成 ["zh-CN","zh"]，Worker 却是 ["zh-CN","zh-Hans-CN"]；Turnstile
   * 卡在 loading 后报 600010。去掉覆盖、页面回到与 Worker 相同的默认值后，
   * Turnstile 通过并弹出 Import Date。因此身份层只覆盖 UA 与 UA-CH，语言保持内核默认。
   */
  _identityOverrideParams() {
    return {
      userAgent: config.identity.userAgent,
      userAgentMetadata: config.identity.metadata,
    };
  }

  /**
   * 让主帧的 UA/UA-CH 覆盖跟随所有（含嵌套）cross-origin iframe（OOPIF）。
   *
   * 为什么是 `Target.setAutoAttach` 而不是 `setUserAgent`/session.setUserAgent：
   * 实测 Electron 45 只有前者能改到 OOPIF 的 `navigator.userAgentData` 与 JS UA
   * （webContents UA 只改网络请求头；session.setUserAgent 在 window 建立前设也
   * 不作用于 OOPIF）。`waitForDebuggerOnStart` 使子帧在脚本执行前暂停，等我们
   * 把 override 装好再放行。
   *
   * 不能加 `filter: [{ type: 'iframe' }]`：实测 Electron 45 即使 filter 排除了
   * worker，新建 Web Worker 仍会被 `waitForDebuggerOnStart` 暂停，而且不会发
   * `Target.attachedToTarget`；客户端收不到会话就无从放行，页面所有 Worker 永久
   * 挂起（Turnstile 的 challenge worker 因此无法运行）。所以这里不设 filter，
   * 由 `_onIdentityTargetAttached` 立即放行所有非 iframe 目标——暂停谁就必须
   * 负责放行谁。
   *
   * `sessionId` 为空串/undefined = 主目标会话；子会话用来递归处理「iframe 里的
   * 再一层 OOPIF」。发送失败只落账，不影响页面（子帧仍会用内核默认身份）。
   */
  _requestIdentitySubframes(tabId, entry, sessionId) {
    if (!entry || !entry.wc || entry.retired === true || entry.disposing === true) return;
    const params = {
      autoAttach: true,
      waitForDebuggerOnStart: true,
      flatten: true,
    };
    let p;
    try {
      p = sessionId
        ? entry.wc.debugger.sendCommand('Target.setAutoAttach', params, sessionId)
        : entry.wc.debugger.sendCommand('Target.setAutoAttach', params);
    } catch (e) {
      recordError('identity_subframe_attach_failed', {
        tab: tabId, session: sessionId || 'main',
        message: String((e && e.message) || e).slice(0, 300),
        note: '子帧身份覆盖未安装，OOPIF 仍会暴露内核默认 UA',
      });
      return;
    }
    if (p && typeof p.catch === 'function') {
      p.catch((e) => recordError('identity_subframe_attach_failed', {
        tab: tabId, session: sessionId || 'main',
        message: String((e && e.message) || e).slice(0, 300),
        note: '子帧身份覆盖未安装，OOPIF 仍会暴露内核默认 UA',
      }));
    }
  }

  _onIdentityTargetAttached(tabId, entry, params) {
    if (!entry || entry.identityAttachRequested !== true) return;
    const sessionId = params && params.sessionId;
    if (typeof sessionId !== 'string' || sessionId === '') return;
    const targetInfo = (params && params.targetInfo) || {};
    if (targetInfo.type !== 'iframe') {
      // 没设 filter：worker 等新建目标也会被附上并在 waiting 时暂停。它们不需要
      // 身份 override，但必须立即放行，否则页面 Worker 会永久挂起。
      if (params.waitingForDebugger === true) this._resumeIdentityTarget(tabId, entry, sessionId);
      return;
    }
    if (!entry.identitySessions) entry.identitySessions = new Set();
    entry.identitySessions.add(sessionId);
    this._applyIdentityToSubframe(tabId, entry, sessionId, params.waitingForDebugger === true)
      .catch((e) => recordError('identity_subframe_setup_failed', {
        tab: tabId, session: sessionId,
        message: String((e && e.message) || e).slice(0, 300),
      }));
  }

  _onIdentityTargetDetached(entry, params) {
    const sessionId = params && params.sessionId;
    if (entry && entry.identitySessions && sessionId) entry.identitySessions.delete(sessionId);
  }

  /** 给一个 OOPIF 会话装 UA/UA-CH，递归装它的子 iframe，最后才放行被暂停的帧。 */
  async _applyIdentityToSubframe(tabId, entry, sessionId, waiting) {
    try {
      try {
        await entry.wc.debugger.sendCommand(
          'Network.setUserAgentOverride', this._identityOverrideParams(), sessionId,
        );
      } catch (e) {
        recordError('identity_subframe_override_failed', {
          tab: tabId, session: sessionId,
          message: String((e && e.message) || e).slice(0, 300),
          note: 'OOPIF 的 navigator.userAgentData 未覆盖，仍会与主帧不一致',
        });
      }
      if (this._cdpTabs.get(tabId) === entry && entry.retired !== true && entry.disposing !== true) {
        // 子会话也可以再 autoAttach：iframe 里的 cross-origin iframe 是另一层目标。
        this._requestIdentitySubframes(tabId, entry, sessionId);
      }
    } finally {
      // override 失败/entry 退休也必须放行，否则被 waitForDebuggerOnStart 暂停的 iframe 会永久卡住。
      if (waiting) this._resumeIdentityTarget(tabId, entry, sessionId);
    }
  }

  _resumeIdentityTarget(tabId, entry, sessionId) {
    try {
      const p = entry.wc.debugger.sendCommand('Runtime.runIfWaitingForDebugger', {}, sessionId);
      if (p && typeof p.catch === 'function') {
        p.catch((e) => recordError('identity_subframe_resume_failed', {
          tab: tabId, session: sessionId,
          message: String((e && e.message) || e).slice(0, 300),
          note: '被 waitForDebuggerOnStart 暂停的 iframe 可能保持冻结',
        }));
      }
    } catch (e) {
      recordError('identity_subframe_resume_failed', {
        tab: tabId, session: sessionId,
        message: String((e && e.message) || e).slice(0, 300),
        note: '被 waitForDebuggerOnStart 暂停的 iframe 可能保持冻结',
      });
    }
  }

  /**
   * 当前身份 + 已下发到内核的 tab 列表。ui.server_info 用它回答
   * "这一版到底有没有把 UA-CH 送进去"，而不是让人去猜 UA 与 hints 是否同源。
   */
  identityInfo() {
    const md = config.identity.metadata;
    return {
      user_agent: config.identity.userAgent,
      // 身份层是否真的挂上了（AI_BROWSER_IDENTITY=0 时是 false，内核用自己的那份）。
      // 二分定位时必须先看这一行，否则"关掉身份再试"会被读成"身份没生效"。
      identity_override: config.identityEnabled === true,
      chrome_version: config.identity.chromeVersion,
      // 声称版本与真实内核版本**分开报**：二分实验（AI_BROWSER_CHROME_VERSION）
      // 改了前者，诊断口必须让人一眼看出这一发是"声称 156、内核还是 130"。
      claimed_version: config.identity.claimedVersion,
      // 'chromium' = 只报 Chromium（线上默认）；'chrome' = 冒名 Google Chrome（只用于对照实验，
      // 这个形状下 Google 登录必被拒，见 identityInfo 上面那段与 shared/browser_identity.cjs）。
      brands_mode: config.identity.brands_mode,
      // UA 里的产品 token。空串意味着这条 UA 是一条"纯 Chrome"——Google 登录会按
      // Chrome 的自证标准判（rrk=46）。这一行让"UA 被自定义掉了 token"一眼可查。
      product_token: config.identity.product || '',
      platform: md.platform,
      platform_version: md.platformVersion,
      // brands 可能是 undefined（内核大版本不在 GREASE 表里就不下发），诊断口不许因此抛错。
      brands: (md.brands || []).map((b) => `${b.brand};v="${b.version}"`),
      override_applied_tabs: Array.from(this._identityApplied),
      // 导航请求的 sec-ch-ua* 由 webRequest 出口补（内核不发，见 uaClientHintsOf
      // 注释）。这两条让"补没补上、补了多少次"可查，不靠猜。
      navigation_hints_bridge: this._clientHintBridge === true,
      navigation_hints_added: this._clientHintAdded || 0,
      // 高熵头按授权发：这一条报"哪些 origin 被服务端授权过"，配合
      // tools/_oneoff/wire_product.cjs（读服务器收到的头）能直接看出补没补上。
      accept_ch_origins: (this._acceptChGrants && this._acceptChGrants.keys()) || [],
    };
  }

  // 抓包用的 Network 域：默认在 tab 创建后、首个导航前启用。
  // Network.enable 必须显式带 maxPostDataSize，否则 Chromium 可能不内联
  // request.postData（POST 请求体就拿不到，只能靠 getRequestPostData 补）。
  // 实验参数（durable messages / buffer size）在部分 Chromium 上不支持，
  // 逐个降级，最后一档是裸 Network.enable。
  _ensureNetworkCapture(tabId, view) {
    const cfg = this.networkMonitor.tabConfig(tabId);
    if (!cfg.enabled) { this._releaseCaptureGate(view && view.webContents); return; }
    let entry = null;
    let state = null;
    try {
      const wc = view.webContents;
      // ER-010B §3A.4(a)：创建统一走 entry 工厂，且**必须 arm:false** ——
      // 抓包路径不装对话框盯梢（legacy 行为保留）。工厂返回 null（同一活 wc 已有
      // 保留 entry / close 冻结 / wc 死亡）就整段放弃启用，绝不 attach 第二次。
      if (!this._cdpTabs.has(tabId) || this._cdpTabs.get(tabId).wc !== wc) {
        const cur = this._cdpTabs.get(tabId);
        if (cur && cur.wc !== wc) this._retireCdpEntry(tabId, cur, 'view-replaced');
        const created = this._newCdpEntry(tabId, wc, { arm: false });
        if (!created) return;
      }
      entry = this._cdpTabs.get(tabId);
      if (!entry || entry.wc !== wc) return;
      // 已经在启用或已生效（entry.network 是 Network 域的唯一状态账本）。
      if (entry.network) {
        const prev = entry.network;
        if (prev.stopPromise) {
          // 关闭在途时又被启用：必须等 disable 落定后再重新 enable，不能在这里
          // 提前发 Network.enable —— 迟到的 disable 会把它关掉，账本却说还开着。
          prev.stopPromise.then((stopped) => {
            if (!stopped || !this.networkMonitor.tabConfig(tabId).enabled) return;
            if (this._cdpTabs.get(tabId) !== entry) return;
            const cur = this.tabs.get(tabId);
            if (cur && cur.webContents === wc) this._ensureNetworkCapture(tabId, cur);
          }).catch(() => {});
        }
        this._releaseCaptureGate(wc);
        return;
      }
      const attempts = [
        {
          maxPostDataSize: MAX_POST_DATA_SIZE,
          maxTotalBufferSize: 32 * 1024 * 1024,
          maxResourceBufferSize: 8 * 1024 * 1024,
          enableDurableMessages: true,
        },
        { maxPostDataSize: MAX_POST_DATA_SIZE },
        {},
      ];
      state = {
        params: null, requests: 0, bytes: 0, resetting: false, nextRotateAt: 0, rotateBackoff: 0,
        // 关抓包的状态：disableRequested 让轮换停在 disable 之后；stopPromise
        // 让 networkConfigure 能等到物理域真的关闭（或确认 retry 仍在途）。
        disableRequested: false, stopPromise: null, stopResolve: null, stopRetryTimer: null,
      };
      entry.network = state;
      this.networkMonitor.setBodyFetcher(tabId, async (requestId, kind) => {
        if (!wc.debugger || typeof wc.debugger.isAttached !== 'function' || !wc.debugger.isAttached()) return null;
        if (kind === 'request') {
          const r = await wc.debugger.sendCommand('Network.getRequestPostData', { requestId });
          if (!r || r.postData == null) return null;
          // multipart 的文件字节 CDP 不保证给出 —— 如实标 incomplete。
          return { data: r.postData, complete: true };
        }
        const r = await wc.debugger.sendCommand('Network.getResponseBody', { requestId });
        if (!r) return null;
        return { data: r.body || '', base64Encoded: !!r.base64Encoded, complete: true };
      });
      const tryEnable = (i) => {
        if (i >= attempts.length) {
          if (entry.network === state) entry.network = null;
          this._resolveNetworkStop(state, true);
          this._releaseCaptureGate(wc);
          return;
        }
        Promise.resolve(wc.debugger.sendCommand('Network.enable', attempts[i]))
          .then(() => {
            // enable 在途期间 entry 可能已退役/替换：迟到结果不许写入任何账本。
            if (entry.network !== state || entry.retired || entry.disposing) return;
            state.params = attempts[i];
            entry.domains.add('Network');
            // 抓包域确认生效：放行该 tab 在首个文档解析期被 gate 暂扣的子资源。
            this._releaseCaptureGate(wc);
            if (state.disableRequested || !this.networkMonitor.tabConfig(tabId).enabled) {
              this._stopNetworkCapture(tabId).catch(() => {});
            }
          })
          .catch(() => tryEnable(i + 1));
      };
      tryEnable(0);
    } catch (e) {
      if (entry && state && entry.network === state) entry.network = null;
      this._resolveNetworkStop(state, true);
      /* mid-navigation / already attached; skip */
    }
  }

  _resolveNetworkStop(state, ok) {
    const resolve = state && state.stopResolve;
    if (typeof resolve !== 'function') return;
    state.stopResolve = null;
    resolve(ok);
  }

  // entry 被销毁/退休时统一清偿等待方并摘掉重试定时器；调用方不能再依赖这个
  // entry 证明 Network 域还开着。
  _settleNetworkStop(entry, ok) {
    const state = entry && entry.network;
    if (!state) return;
    if (state.stopRetryTimer) {
      clearTimeout(state.stopRetryTimer);
      state.stopRetryTimer = null;
    }
    this._resolveNetworkStop(state, ok);
  }

  // ui.network_configure{enabled:false} 不只是清 monitor 的记录：Network 域的
  // 资源表由 CDP 拥有，只有 Network.disable 才能释放，否则域还开着、内部缓冲
  // 继续增长。复用轮换的 disable 事务，并用 disableRequested 让它停在 disable
  // 之后。resolve true 只代表物理域已确认关闭（或 entry 已不在了）。
  _stopNetworkCapture(tabId) {
    const entry = this._cdpTabs.get(tabId);
    const state = entry && entry.network;
    if (!entry || !state) return Promise.resolve(true);
    state.disableRequested = true;
    if (!state.stopPromise) {
      state.stopPromise = new Promise((resolve) => { state.stopResolve = resolve; });
    }
    if (state.resetting) return state.stopPromise;
    if (!state.params) return state.stopPromise; // enable 在途；tryEnable 成功后走轮换
    this._rotateNetworkCapture(tabId, entry, state).catch(() => {});
    return state.stopPromise;
  }

  // 用户在关闭重试退避期间又打开了抓包：撤销关闭意图，停止后台计时器，让
  // 仍开着的域继续按原状态工作；若恰有 disable 在途，轮换会正常再 enable。
  _cancelNetworkStop(tabId) {
    const entry = this._cdpTabs.get(tabId);
    const state = entry && entry.network;
    if (!state || !state.disableRequested) return;
    if (state.stopRetryTimer) {
      clearTimeout(state.stopRetryTimer);
      state.stopRetryTimer = null;
    }
    state.disableRequested = false;
    state.rotateBackoff = 0;
    state.nextRotateAt = 0;
    this._resolveNetworkStop(state, false);
  }

  // Network.disable 失败时域还开着。配置已经关了，不会再有新事件来触发热重试，
  // 所以用一个有界退避定时器重试；重试前若用户已重新打开抓包，就取消这次关闭。
  _scheduleNetworkStopRetry(tabId, entry, state, delay) {
    if (!state || state.stopRetryTimer || !state.disableRequested) return;
    state.stopRetryTimer = setTimeout(() => {
      state.stopRetryTimer = null;
      if (this._cdpTabs.get(tabId) !== entry || entry.retired || entry.disposing
          || entry.network !== state) {
        this._resolveNetworkStop(state, false);
        return;
      }
      if (this.networkMonitor.tabConfig(tabId).enabled) {
        state.disableRequested = false;
        state.rotateBackoff = 0;
        state.nextRotateAt = 0;
        this._resolveNetworkStop(state, false);
        return;
      }
      this._rotateNetworkCapture(tabId, entry, state).catch(() => {});
    }, delay);
    if (state.stopRetryTimer && typeof state.stopRetryTimer.unref === 'function') {
      state.stopRetryTimer.unref();
    }
  }

  // CDP Network 资源表的体积只由"启用以来见过多少请求"决定，无法靠
  // Network.enable 的 buffer 参数封顶。周期性地 disable→enable：旧资源表
  // 在 disable 后销毁，monitor 里旧代次的 body 同时失效，随后用原成功参数
  // 重建。全程不 detach（不影响页面的其它调试域）。disable 失败时域还开着，
  // 必须保留状态并退避重试；enable 失败时域已关，清掉状态、停抓并留痕。
  async _rotateNetworkCapture(tabId, entry, state) {
    if (!state || entry.network !== state || state.resetting || !state.params) return;
    if (this._cdpTabs.get(tabId) !== entry || entry.retired || entry.disposing) return;
    state.resetting = true;
    let disabled = false;
    let disableFailed = false;
    try {
      await entry.wc.debugger.sendCommand('Network.disable');
      disabled = true;
      if (this._cdpTabs.get(tabId) !== entry || entry.retired || entry.disposing || entry.network !== state) return;
      const stopping = state.disableRequested || !this.networkMonitor.tabConfig(tabId).enabled;
      this.networkMonitor.onCdpReset(tabId, stopping ? 'capture disabled by ui.network_configure' : NETWORK_CAPTURE_RESET_REASON);
      // 旧代次的 requestId 不会再收到 loadingFinished；若留在回退索引里，
      // 这些“永远在途”的条目会让按 finished 淘汰的 500 上限失效。
      this._networkRequestMap.delete(tabId);
      if (stopping) {
        // 关闭抓包：disable 之后不再 enable。entry 仍是其它 CDP 域（Page / DOM /
        // Runtime）的唯一账本，只摘掉 Network 这一项。
        entry.network = null;
        entry.domains.delete('Network');
        return;
      }
      await entry.wc.debugger.sendCommand('Network.enable', state.params);
      if (this._cdpTabs.get(tabId) !== entry || entry.retired || entry.disposing || entry.network !== state) return;
      state.requests = 0;
      state.bytes = 0;
      state.nextRotateAt = 0;
      state.rotateBackoff = 0;
    } catch (e) {
      recordError('network_capture_rotate_failed', {
        tab: tabId,
        disabled,
        message: String((e && e.message) || e).replace(/\n/g, ' ').slice(0, 200),
      });
      if (!disabled) {
        disableFailed = true;
        // disable 失败 = Network 域连同资源表还在 renderer 里。此时不能把
        // entry.network 撤掉假装不再抓包：事件仍会来、资源仍会涨。保留状态，
        // 退避后在下一次请求到来时重试，既不放任无界增长也不逐请求热循环。
        const backoff = Math.min((state.rotateBackoff || 500) * 2, 30000);
        state.rotateBackoff = backoff;
        state.nextRotateAt = Date.now() + backoff;
        if (state.disableRequested) {
          // 调用方不能为一个注定迟到的 disable 无限等待；如实返回 pending，
          // 后台按退避重试，成功后才真正把 status 变成 disabled。
          this._resolveNetworkStop(state, false);
          this._scheduleNetworkStopRetry(tabId, entry, state, backoff);
        }
      } else if (entry.network === state) {
        // disable 已成功：域已关、旧资源表已释放。enable 失败只会让抓包停下，
        // 不会继续积内存，因此清掉状态，等下一次显式 ensure 再重建。
        entry.network = null;
        entry.domains.delete('Network');
      }
    } finally {
      state.resetting = false;
      if (state.disableRequested) {
        const live = this._cdpTabs.get(tabId) === entry && !entry.retired && !entry.disposing
          && entry.network === state;
        if (!live) {
          // disable 成功并已摘掉 Network（或 entry 已退役）：域确实关了。
          this._resolveNetworkStop(state, true);
        } else if (!disableFailed && !state.stopRetryTimer) {
          // 关闭请求是在本轮 enable 在途时来的：enable 刚落地，立刻补一轮
          // disable。不能让这轮 enable 把刚关上的域留在打开状态。
          Promise.resolve().then(() => this._rotateNetworkCapture(tabId, entry, state)).catch(() => {});
        }
      } else if (state.stopResolve) {
        this._resolveNetworkStop(state, false);
      }
    }
  }

  _teardownCdpIfIdle() {
    // 抓包默认开启时 debugger 是常驻资源，不能因为最后一个订阅者离开就 detach，
    // 否则后续 ui.network_list 拿不到任何东西。
    if (NETWORK_CAPTURE_DEFAULT) return;
    if (this._networkSubscribers.size > 0 || this._runtimeSubscribers.size > 0) return;
    // ER-010B §3A.8：退役统一走唯一退休事务（快照遍历，**绝不 clear()**）。
    // 带 pending Page attempt 的 entry 是"退休并保留所有权"，不是 detach 假装取消；
    // 它留在 _cdpEntriesByWc 里，同一活 wc 在 attempt 结清前拿不到第二个 entry，
    // 因此不可能对同一个 wc 发出第二条 Page.enable（T-ATT-28）。
    for (const [tabId, entry] of Array.from(this._cdpTabs.entries())) {
      this._retireCdpEntry(tabId, entry, 'idle-teardown');
    }
  }

  async _startNetworkMonitor(sessionId) {
    if (this._networkSubscribers.has(sessionId)) return;
    this._networkSubscribers.add(sessionId);
    for (const [tabId, view] of this.tabs) this._ensureNetworkCapture(tabId, view);
  }

  async _startRuntimeMonitor(sessionId) {
    if (this._runtimeSubscribers.has(sessionId)) return;
    this._runtimeSubscribers.add(sessionId);
    for (const [tabId, view] of this.tabs) this._ensureCdp(tabId, view, 'Runtime');
  }

  _onCdpMessage(tabId, method, params, entry, sessionId = '') {
    // Target 域的自动附加事件只在 identityEnabled 时由 _requestIdentitySubframes 打开。
    // 带 sessionId 的是子会话事件：它只用于继续下钻 Target 事件，绝不喂给主帧的
    // Network/Runtime/对话框处理（否则 OOPIF 的请求会污染主帧抓包与错误上报）。
    if (method === 'Target.attachedToTarget') {
      this._onIdentityTargetAttached(tabId, entry, params);
      return;
    }
    if (method === 'Target.detachedFromTarget') {
      this._onIdentityTargetDetached(entry, params);
      return;
    }
    if (sessionId) return;
    // 浏览器级对话框：**必须在最前面处理**，且不能受任何订阅条件限制 ——
    // 它决定这条 tab 会不会被永久冻结（见 _armDialogWatch 注释）。
    if (method === 'Page.javascriptDialogOpening') {
      this._handleDialogOpening(tabId, params, entry).catch(() => {});
      return;
    }
    if (method === 'Page.javascriptDialogClosed') {
      // F-4：按捕获 entry 身份再复核一次，陈旧 entry 绝不改新 tab 的状态。
      if (entry && this._cdpTabs.get(tabId) !== entry) return;
      this._openDialogs.delete(tabId);
      return;
    }
    // 抓包：请求侧（method / headers / POST body / initiator）与响应侧都落进
    // network_monitor；旧的网络事件推送行为保持不变。
    if (typeof method === 'string' && method.indexOf('Network.') === 0) {
      this._onNetworkCdpMessage(tabId, method, params, entry);
      return;
    }
    if (method === 'Runtime.bindingCalled') {
      // canvas hook 的上报通道。binding 名每 tab 随机，据此把载荷归到正确的 tab。
      const owner = this._canvasBindings.get(params && params.name);
      if (owner !== undefined && params && typeof params.payload === 'string') {
        try {
          this.canvasMonitor.ingest(owner, JSON.parse(params.payload));
        } catch (e) { /* 坏载荷不该影响页面，也不该冒到上层 */ }
      }
      return;
    }
    if (method === 'Runtime.exceptionThrown') {
      // CDP captures page main-world exceptions that preload window.onerror
      // (an isolated world) can never see under contextIsolation.
      const d = params.exceptionDetails || {};
      const ex = d.exception || {};
      this._broadcast('js_error', {
        text: d.text || '',
        message: (ex.description || ex.value) || d.text || '',
        url: d.url || '',
        lineNumber: d.lineNumber,
        columnNumber: d.columnNumber,
        tabId,
      });
    }
  }

  // CDP Network 资源表里真正会长期留存的是请求/响应元数据与解码数据；其它
  // 事件（WebSocket 帧、loading 状态通知等）不进入资源表，不拿来计费。估算
  // JS 对象占用：JSON 字符数 ×2（UTF-16）；dataReceived 的 dataLength 是解码
  // 后字节数，直接计。不可字符串化的参数按 0 处理，不能因为记账本身抛错。
  _networkCaptureEventBytes(method, params) {
    if (!params || typeof params !== 'object') return 0;
    if (method === 'Network.dataReceived') {
      const n = Number(params.dataLength);
      return Number.isFinite(n) && n > 0 ? n : 0;
    }
    if (method !== 'Network.requestWillBeSent'
        && method !== 'Network.responseReceived'
        && method !== 'Network.requestWillBeSentExtraInfo'
        && method !== 'Network.responseReceivedExtraInfo') return 0;
    try {
      const json = JSON.stringify(params);
      return json ? json.length * 2 : 0;
    } catch (_) {
      return 0;
    }
  }

  _onNetworkCdpMessage(tabId, method, params, entry) {
    // F-4：陈旧 entry 的网络事件绝不写入当前 tab 的抓包索引/广播。
    if (entry && this._cdpTabs.get(tabId) !== entry) return;
    // 配置关闭后，Network.disable 可能还在途（失败还会退避重试）。这期间的
    // 事件只允许驱动关闭事务，绝不能再写日志、广播或计费。
    if (!this.networkMonitor.tabConfig(tabId).enabled) return;
    const state = entry && entry.network;
    const charged = state && !state.resetting ? this._networkCaptureEventBytes(method, params) : 0;
    this._dispatchNetworkCdpMessage(tabId, method, params);
    if (!state || !entry || entry.network !== state || state.resetting) return;
    // 预算统计的是本代次 Network 域见过的事件。先在 dispatch 后统一入账，再判
    // 触发：条数（只算 requestWillBeSent）与字节任一达到就轮换；触发另外要求
    // params（域确认生效）与退避时间已到。
    if (method === 'Network.requestWillBeSent') state.requests += 1;
    if (charged > 0) state.bytes += charged;
    if (!state.params || Date.now() < (state.nextRotateAt || 0)) return;
    const tooManyRequests = this._networkCaptureBudget > 0 && state.requests >= this._networkCaptureBudget;
    const tooManyBytes = this._networkCaptureByteBudget > 0 && state.bytes >= this._networkCaptureByteBudget;
    if (tooManyRequests || tooManyBytes) {
      this._rotateNetworkCapture(tabId, entry, state).catch(() => {
        // 辅助函数已经记录失败并处理状态；这里只防未处理拒绝。
      });
    }
  }

  _dispatchNetworkCdpMessage(tabId, method, params) {
    const m = this.networkMonitor;
    switch (method) {
      case 'Network.requestWillBeSent': {
        const rec = m.onRequestWillBeSent(tabId, params);
        // 旧 getNetworkBody 的回退索引（按 tab 分表、有上限，见 _indexNetworkRequest）。
        this._indexNetworkRequest(tabId, params.requestId, rec ? rec.url : (params.request && params.request.url) || '');
        return;
      }
      case 'Network.requestWillBeSentExtraInfo':
        m.onRequestWillBeSentExtraInfo(tabId, params);
        return;
      case 'Network.responseReceivedExtraInfo':
        m.onResponseReceivedExtraInfo(tabId, params);
        return;
      case 'Network.dataReceived':
        m.onDataReceived(tabId, params);
        return;
      case 'Network.responseReceived': {
        m.onResponseReceived(tabId, params);
        const r = params.response || {};
        const table = this._networkRequestMap.get(tabId);
        const entry = table && table.get(params.requestId);
        if (entry) entry.url = r.url;
        else this._indexNetworkRequest(tabId, params.requestId, r.url);
        this._broadcast('network_response', { url: r.url, status: r.status, statusText: r.statusText, mimeType: r.mimeType, tabId });
        return;
      }
      case 'Network.loadingFinished': {
        m.onLoadingFinished(tabId, params);
        const table = this._networkRequestMap.get(tabId);
        const entry = table && table.get(params.requestId);
        if (entry) entry.finished = true;
        return;
      }
      case 'Network.loadingFailed': {
        m.onLoadingFailed(tabId, params);
        const requestId = params.requestId || '';
        const table = this._networkRequestMap.get(tabId);
        const entry = table && table.get(requestId);
        const url = entry ? entry.url : requestId;
        // 失败请求没有 body 可取，索引里留着只会占内存。
        if (table) table.delete(requestId);
        this._broadcast('network_response', { url, status: 0, statusText: 'Failed', errorText: params.errorText || '', tabId });
        return;
      }
      default:
        return;
    }
  }


  async _stopNetworkMonitor(sessionId) {
    if (!this._networkSubscribers.has(sessionId)) return;
    this._networkSubscribers.delete(sessionId);
    this._teardownCdpIfIdle();
  }

  async _stopRuntimeMonitor(sessionId) {
    if (!this._runtimeSubscribers.has(sessionId)) return;
    this._runtimeSubscribers.delete(sessionId);
    this._teardownCdpIfIdle();
  }

}

export const cdpLifecycleMethods = Object.fromEntries(
  Object.entries(Object.getOwnPropertyDescriptors(CdpLifecycleMethods.prototype))
    .filter(([name]) => name !== 'constructor')
    .map(([name, desc]) => [name, desc.value])
);
