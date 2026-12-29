// pm_embedded_scripts.js — PageManager 的页面内脚本与 AX/多帧读取辅助（S5 从 page_manager.js 拆出）
//
// 方法以 this = PageManager 实例调用（挂在同一个原型上，见 page_manager.js 末尾）。
// 职责：帧上下文/门控提示组装、认证态读取，以及 AX 树与 OOPIF 帧的脚本采集。
import axExtractor from './axExtractor.js';
import { mergeFrameTrees, diffLite, compactTree } from '../shared/tree_observation_ops.js';
import { withDeadline } from '../shared/deadline.js';
import frameProbe from '../shared/frame_probe.cjs';
import contextSources from '../shared/context_sources.cjs';
import docCoverage from '../shared/doc_coverage.js';
import testFaults from '../shared/test_faults.cjs';
import valueContract from '../shared/value_contract.cjs';
import { buildFrameReadSource, classifyFrameDto } from '../shared/frame_read_source.js';

const FRAME_STAGE_BUDGET_MS = 15000;
const DOM_STATS_FIELDS = contextSources.DOM_STATS_FIELDS;
const MERGE_FILL_KEYS = contextSources.MERGE_FILL_KEYS;
const COVERAGE_INPUT_KEYS = ['text_chars', 'same_origin_chars', 'shadow_chars', 'canvases'];
const isFiniteNumber = (v) => typeof v === 'number' && Number.isFinite(v);
const UNMEASURABLE_HINTS = {
  tree_unavailable: 'Tree observation is unavailable; page coverage cannot be measured.',
  dom_context_unavailable: 'DOM context observation is unavailable; page coverage cannot be measured.',
  coverage_stats_missing: 'One or more required coverage inputs were not observed.',
};
export const AX_SOURCE_STATUSES = { COMPLETE: 'complete', FAILED: 'failed', TIMED_OUT: 'timed_out', NOT_REQUESTED: 'not_requested' };
const { expandValueFetchTree } = valueContract;


class EmbeddedScriptMethods {
  /**
   * frame_hints 的组装：legacy auto_ax 投影 + ER-007 增量聚合字段。
   *
   * 两把尺各管各的：describeAutoAx 只回答 legacy 的三值问题（merged /
   * no-new-content / failed），aggregateFrameStage 从 ledger 回答"每个帧到底
   * 怎么样了"。read_status 永远不从 auto_ax 反推 —— 两条口径混在一把尺上，
   * 调用方就没法核对。
   */
  _frameHints(result, frames) {
    const legacy = frameProbe.describeAutoAx({
      merged: !!(frames && frames.length),
      framesRead: (frames || []).length,
      // 测量值：光说 merged 等于只说"我试过了"。见 frame_probe.summarizeFrameRead。
      summary: frameProbe.summarizeFrameRead(frames || []),
    });
    return { ...legacy, ...frameProbe.aggregateFrameStage(result) };
  }

  /**
   * ER-008：把桥的内部采集结局换算成唯一的公开 context.sources（DOM 读法）。
   *
   * fields/stats_fields 是**来源观察集**：complete 时精确列出全部 12 字段/9
   * 统计（包括成功观察到 null/[] 的字段），失败/超时/未请求时空。merged_*
   * 只属于 AX 补全，DOM 读法恒为空数组。read_ok/read_error 是 legacy DOM-only
   * 兼容投影：true 仅当树与 DOM 上下文都 complete；桥声明的失败投影成有界的
   * 固定字符串（'tree-read-failed' 优先于 'context-read-failed'），异常原文
   * 一个字都不进公开载荷。请求级超时/IPC 错误没有响应对象，走不到这里。
   */
  _materializeDomSources(ctx, treeOutcome, domContextOutcome) {
    const domSources = contextSources.materializeDomTreeSources(treeOutcome, domContextOutcome);
    ctx.sources = domSources.sources;
    ctx.read_ok = domSources.read_ok;
    if (!ctx.read_ok) {
      // 桥声明的 DOM 失败 → 有界固定字符串；两个采集器都失败时 tree 优先。
      ctx.read_error = domSources.read_error;
    }
  }

  /**
   * 「这棵树读到了多少页面文字」写进 context.page_coverage。
   *
   * 分子 = 树里所有正文 label 的字符数；分母 = 主文档 innerText 长度 +
   * 每个跨进程帧里可见文字的字符数（帧那边在 frame_read_source 里已经算过）。
   *
   * 为什么必须分成"主文档 + 帧"两半：innerText 不跨 iframe，把两者混在一个
   * 数里，任何一侧读漏都会被另一侧的平均值盖住 —— 某教学平台那次就是这样，
   * 主文档读得很好（外壳 100%），正文一个字没有，而没有任何数字表达这件事。
   *
   * ER-008：不再用"读失败就静默缺席"的旧策略。只要存在 context 对象，就必须
   * 给出明确的 page_coverage —— 度量不了的（树不可用 / DOM 分母不可用 / 输入
   * 缺失或帧贡献未知）写 ratio:null、percent:null 加封闭的 unmeasurable 原因
   * 与固定字面量 hint。唯一 no-op：根本没有 context 对象（AX diff 包络）。
   * 优先级：树不可用 > DOM 上下文不可用 > 输入缺失。
   */
  _annotateCoverage(res, frames, opts) {
    if (!res || !res.context) return;
    try {
      const sources = res.context.sources || null;
      const treeStatus = sources && sources.tree ? sources.tree.status
        : (res.tree ? AX_SOURCE_STATUSES.COMPLETE : AX_SOURCE_STATUSES.FAILED);
      // 树不可用：来源失败，或返回的树为 null（包括"成功的空 AX 观察" ——
      // 来源 complete 但没有分子，同样量不了；它不是 failed 来源）。
      if (!res.tree || treeStatus !== AX_SOURCE_STATUSES.COMPLETE) {
        res.context.page_coverage = {
          ratio: null, percent: null,
          unmeasurable: 'tree_unavailable',
          hint: UNMEASURABLE_HINTS.tree_unavailable,
        };
        return;
      }
      // DOM 分母不可用：DOM 上下文来源 failed/timed_out（AX 读法上补全失败
      // 不丢树，但覆盖率没有分母）。有可用树时才轮到这条。
      const domStatus = sources && sources.dom_context
        ? sources.dom_context.status
        : (res.context.read_ok === false ? AX_SOURCE_STATUSES.FAILED : AX_SOURCE_STATUSES.COMPLETE);
      if (domStatus !== AX_SOURCE_STATUSES.COMPLETE) {
        res.context.page_coverage = {
          ratio: null, percent: null,
          unmeasurable: 'dom_context_unavailable',
          hint: UNMEASURABLE_HINTS.dom_context_unavailable,
        };
        return;
      }
      const stats = res.context.stats || {};
      const missing = [];
      for (const k of COVERAGE_INPUT_KEYS) {
        // P2-2：严格数值判定 —— Number(null)/Number('')/Number([]) 都是 0，
        // 不能把未观察到的输入当成"观察到零"。
        if (!isFiniteNumber(stats[k])) missing.push(k);
      }
      // 帧贡献：只认显式带来的聚合（opts.frameCoverage）。不从合并记录数组或
      // 公开 frame_hints 反推 —— frames=[] 本身不是"零帧"的证据。
      const fc = opts && opts.frameCoverage;
      if (!fc || fc.known !== true || !isFiniteNumber(fc.text_chars)) missing.push('frame_chars');
      if (missing.length) {
        res.context.page_coverage = {
          ratio: null, percent: null,
          unmeasurable: 'coverage_stats_missing',
          missing_fields: missing,
          hint: UNMEASURABLE_HINTS.coverage_stats_missing,
        };
        return;
      }
      const frameChars = fc.text_chars;
      const summed = docCoverage.sumLabelChars(res.tree);
      res.context.page_coverage = docCoverage.pageCoverage({
        treeChars: summed.chars,
        mainChars: Number(stats.text_chars),
        sameOriginChars: Number(stats.same_origin_chars),
        shadowChars: Number(stats.shadow_chars),
        frameChars,
        canvases: Number(stats.canvases),
        // AX 树算的是**可访问名**，天生比 innerText 多（aria-label / alt / title）。
        ax: !!(opts && opts.ax),
      });
    } catch (_) { /* 度量失败绝不影响读树 */ }
  }

  // 登录态 / 登录墙自查。长任务里每个关键步骤前都可以问一次，成本只是走一次
  // extractPageContext（不建树）。
  //
  // 为什么单独开一个原语而不是让调用方自己去 getTree().context 里翻：CSDN 那次
  // 事故里，登录态信息其实一直在 context 里，但它是个不显眼的小字段，且当时的
  // 判定还是错的（csrfToken 子串命中 "token" → 谎报已登录）。显式暴露成
  // "问一句就答一句"的原语，才能让"先验登录态"变成低成本的第一步。
  // 一次性 DOM 侧上下文（不建树）。authState 与 AX 读法共用：AX 自身的
  // context 只有 modals/session/stats，登录墙、校验错误、必填提示全都来自
  // 这条 DOM 扫描 —— 两条读法给出不一致的 context 只会让调用方怀疑读数。
  async _readContext(view) {
    // 归属 tab 由 view 反查（本方法只收 view）。回执要认领 pending，就必须知道
    // 这条请求属于哪个 tab —— 见 shared/ipc_guard.cjs。
    const tid = this._tabIdForContents(view && view.webContents);
    let res;
    try {
      res = await new Promise((resolve, reject) => {
        const id = ++this._requestId;
        this._pendingRequests.set(id, { resolve, reject, tabId: tid, kind: 'tree' });
        view.webContents.send('ai:context', { id });
        setTimeout(() => {
          if (this._pendingRequests.has(id)) {
            this._pendingRequests.delete(id);
            // ER-008：请求级超时带稳定理由码 deadline_exceeded。调用方（authState
            // / AX 补全）把它翻译成各自的不可用形状 —— 没有响应载荷，不撒谎说
            // "读到了空上下文"。
            const err = new Error('context read timeout');
            err.reason_code = 'deadline_exceeded';
            reject(err);
          }
        }, 5000);
      });
    } catch (e) {
      // 非截止的拒绝 = IPC 层失败 → 统一映射 ipc_error。异常原文不上公开载荷，
      // 只以理由码走封闭词表。
      if (!(e && e.reason_code)) e.reason_code = 'ipc_error';
      throw e;
    }
    // ER-008：剥内部 DTO，按采集结局给出状态。缺 DTO 的旧形状载荷按"有
    // context 即 complete"兼容推导。
    const obs = (res && res.__read_observation) || null;
    const dc = obs ? obs.dom_context : {
      status: (res && res.context) ? AX_SOURCE_STATUSES.COMPLETE : AX_SOURCE_STATUSES.FAILED,
      reason_code: (res && res.context) ? null : 'bridge_read_error',
    };
    const context = (res && res.context) || {};
    // legacy 兼容投影：context-only 读法的 read_ok 只看 DOM 上下文结局。
    context.read_ok = dc.status === AX_SOURCE_STATUSES.COMPLETE;
    if (!context.read_ok && dc.reason_code === 'bridge_read_error') {
      context.read_error = 'context-read-failed';
    }
    // ER-008-CORRECTION-01 P2-1：context-only 读法也材料化冻结的公开
    // context.sources —— PageManager 仍是唯一写入者；形状由 shared 构造器统一。
    context.sources = contextSources.materializeDomContextOnlySources(dc);
    return {
      context,
      status: dc.status || AX_SOURCE_STATUSES.NOT_REQUESTED,
      reason_code: (dc && dc.reason_code) || null,
    };
  }

  async authState(tabId) {
    const tid = tabId !== undefined ? tabId : this.activeTab;
    const view = this._getView(tid);
    if (!view) return { ok: false, error: 'no-such-tab', tab: tid };
    // ER-008：读失败 ≠ 未登录。三种失败类（桥声明 / IPC / 超时）都返回同一个
    // 精确失败对象 —— ok:false、logged_in:null、有界 read_status/reason_code、
    // 固定 error 文案；url/auth_wall/evidence/verdict 一律缺席。no-such-tab
    // 仍然是独立的 tab 解析错误，不属于读失败。
    let sup;
    try {
      sup = await this._readContext(view);
    } catch (e) {
      const code = (e && e.reason_code) || 'ipc_error';
      return {
        ok: false,
        tab: tid,
        logged_in: null,
        read_status: code === 'deadline_exceeded' ? 'timed_out' : 'failed',
        reason_code: code,
        error: 'Authentication state unavailable',
      };
    }
    if (sup.status !== AX_SOURCE_STATUSES.COMPLETE) {
      const code = sup.reason_code || 'bridge_read_error';
      return {
        ok: false,
        tab: tid,
        logged_in: null,
        read_status: code === 'deadline_exceeded' ? 'timed_out' : 'failed',
        reason_code: code,
        error: 'Authentication state unavailable',
      };
    }
    const ctx = sup.context || {};
    const wall = ctx.auth_wall || null;
    return {
      ok: true,
      tab: tid,
      url: ctx.url || null,
      auth_wall: wall,
      auth_surface: ctx.auth_surface || null,
      // 兼容旧形状：session.logged_in 仍从 context 取，但语义已收紧（见
      // shared/auth_wall.cjs）。确认的 auth_wall 是硬否决；credential surface
      // 单独暴露，不会因存在密码框就推翻 cookie/avatar 启发式。
      logged_in: ctx.session ? !!ctx.session.logged_in : null,
      evidence: (ctx.session && ctx.session.evidence) || [],
      // 一句话结论，方便直接读：调用方不必自己组合字段。
      verdict: wall && wall.detected
        ? 'AUTH_WALL — this tab is on a login page, not the site you meant to operate'
        : (ctx.auth_surface && ctx.auth_surface.present && ctx.auth_surface.kind === 'unknown'
          ? 'CREDENTIAL_SURFACE — password input is visible, but login context is not confirmed'
          : (ctx.session && ctx.session.logged_in
            ? 'looks-logged-in (heuristic)'
            : 'not-logged-in (heuristic) — verify before continuing')),
    };
  }

  // AX probe read layer (P0). Additive — the default getTree path is untouched.
  // Reuses the per-tab shared debugger: enables the Accessibility + DOM domains
  // into the same reference-counted _cdpTabs entry as Network/Runtime, so teardown
  // and multi-client reference counting are unchanged.
  async getTreeViaAx(tabId, opts = {}) {
    const tid = tabId !== undefined ? tabId : this.activeTab;
    const view = this._getView(tid);
    if (!view) return { tree: null, context: null };
    const observationState = this._observationState(tid, view, true);
    if (observationState && observationState.watcherReady) await this._flushObservationWatcher(tid);
    try {
      this._ensureCdp(tid, view, 'Accessibility');
      this._ensureCdp(tid, view, 'DOM');
    } catch (e) {
      return { tree: null, context: null, error: 'cdp-unavailable' };
    }
    // 与 ui.act 同一类风险：这些全是 await CDP 命令（Accessibility.getFullAXTree /
    // DOM.getDocument / DOM.resolveNode），渲染进程主线程被占住时它们不返回。
    // getTree 的 preload 路径有 5s 超时，这条 AX 路径此前没有 —— 补上。
    try {
      const main = await withDeadline(
        axExtractor.extractFromDebugger(view.webContents.debugger),
        15000, 'get_tree(ax)'
      );
      // #1: decorate link/button nodes with their absolute target URL (read-only).
      // Generic — agent sees "where clicking takes me" instead of guessing labels.
      if (main && main.tree && view.webContents.debugger) {
        main.tree = await withDeadline(
          axExtractor.attachHrefs(view.webContents.debugger, main.tree),
          15000, 'get_tree(ax).attachHrefs'
        );
      }
      const out = await this._finishAxTree(main, view, tid, opts);
      // AX 树的 context 只有 modals/session/stats —— 登录墙、校验错误、必填提示
      // 都在 DOM 扫描里。此前 ax:true 的调用方拿到的是一份"更薄"的上下文：
      // 同一个页面，默认读法说"这是登录页"，ax 读法什么都不说。这里把 DOM 侧
      // 缺的字段补齐（不覆盖 AX 已有的），两条读法的 context 才可比。
      //
      // ER-008：补全是 fill-only（八个键、九个数值统计），DOM 侧只在
      // status=complete 时参与；非空 AX 值（含 []）永远赢，null DOM 值不拷。
      // merged_fields / merged_stats_fields 精确记录**实际拷贝**了什么；
      // fields/stats_fields 仍描述 DOM 来源的完整观察集。补全失败/超时只影响
      // dom_context 来源状态 —— 到手的 AX 树原样保留。
      if (out && out.context) {
        let sup;
        try {
          sup = await this._readContext(view);
        } catch (e) {
          sup = {
            context: {},
            status: (e && e.reason_code) === 'deadline_exceeded' ? AX_SOURCE_STATUSES.TIMED_OUT : AX_SOURCE_STATUSES.FAILED,
            reason_code: (e && e.reason_code) || 'ipc_error',
          };
        }
        const domCtx = sup.context || {};
        const mergedFields = [];
        const mergedStatsFields = [];
        if (sup.status === AX_SOURCE_STATUSES.COMPLETE) {
          for (const k of MERGE_FILL_KEYS) {
            if (out.context[k] == null && domCtx[k] != null) {
              out.context[k] = domCtx[k];
              mergedFields.push(k);
            }
          }
          // session 优先级：非空 AX session 保留；AX 缺失/空对象且 DOM complete
          // 时才拷 DOM session；DOM 侧不可用就保留 AX 空 session，绝不伪造
          // logged_in:false。
          if ((!out.context.session || !Object.keys(out.context.session).length)
            && domCtx.session && Object.keys(domCtx.session).length) {
            out.context.session = domCtx.session;
          }
          if (!out.context.stats || typeof out.context.stats !== 'object') out.context.stats = { layer: 'ax' };
          for (const k of DOM_STATS_FIELDS) {
            const v = domCtx.stats ? domCtx.stats[k] : undefined;
            // P2-2：严格数值判定后才拷入并记 provenance。null/''/[]/NaN 不拷、
            // 不进 merged_stats_fields；真实数字 0（含 undefined 之外的一切
            // 有限数字）照常拷。
            if (out.context.stats[k] == null && isFiniteNumber(v)) {
              out.context.stats[k] = v;
              mergedStatsFields.push(k);
            }
          }
        }
        // PageManager 独家材料化 context.sources。AX 读法不带 legacy read_ok /
        // read_error（那是 DOM 桥的传输字段）；sources 才是权威。
        out.context.sources = contextSources.materializeAxSources(sup, mergedFields, mergedStatsFields);
      }
      // 分母（text_chars）补完了，这时候才算覆盖率。frames 与帧贡献聚合由
      // _finishAxTree 的临时交接带过来 —— 剥掉内部标记再返回。
      if (out) {
        const framesForCoverage = out.__frames || [];
        const frameCoverage = out.__frame_coverage || { known: false, text_chars: null };
        delete out.__frames;
        delete out.__frame_coverage;
        this._annotateCoverage(out, framesForCoverage, { ax: true, frameCoverage });
      }
      this._attachObservation(out, tid, view, { projection: 'ax:full' });
      if (out && out.tree && opts && opts.compact === true) out.tree = compactTree(out.tree);
      return out;
    } catch (e) {
      if (e && e.__deadline) {
        return { tree: null, context: null, error: e.message + ' — the page main thread is likely blocked' };
      }
      throw e;
    }
  }

  async _finishAxTree(main, view, tid, opts) {
    // P0 down-drill: splice OOPIF sub-frame editors into the main AX tree so
    // editors rendered in cross-process iframes (B站 write-article: york/read-draft)
    // become visible to `ui.get_tree {ax:true}`. Each sub-frame is read by
    // executeJavaScript in its own context (top-frame AX + querySelector can't
    // reach OOPIF content), then merged purely by mergeFrameTrees.
    //
    // ER-007 / P3：主 AX 树在进入这里之前已经到手 —— 从这里起，帧富集（树合并 /
    // 上下文合并 / hints）全是**可选增强**。任何一步失败只降级自己那一步：
    // 丢了主树去报 read 失败，比少一份帧富集糟糕得多。
    let result = null;
    let stageFailure = null;
    // ER-008：帧贡献聚合。致命异常（没有 typed result）或未登记的注入 mock
    // → 未知；绝不从 frames=[] 或合并记录反推。
    let frameCoverage = { known: false, text_chars: null };
    try {
      result = await this._readOopifFrames(view, tid);
    } catch (_) {
      // 只保留"哪一步失败了"这个有界事实；异常原文不进公开载荷。
      stageFailure = 'frame-read-failed';
    }
    // ==== P3 canonical normalization —— 唯一一次调用点 ====
    // 合并（树/上下文）、hints、coverage 全部只认这一份归一化结果。从这里
    // 往后**不再读**原始 result.frames：一条被 aggregateFrameStage 判为
    // invalid 的记录，绝不能还留在真正返回的树里。
    let stageResult = null;
    let frames = [];
    if (result) {
      const normalized = frameProbe.normalizeFrameStageRecords(result);
      stageResult = normalized.result;
      frames = normalized.frames;
      // 生产者 sidecar 只有 record/ledger 自洽时才可信：一旦有枚举范围内的
      // 记录被拒绝，帧贡献就是未知 —— 绝不用被拒记录的文字量给缩水的树凑分母。
      frameCoverage = normalized.coherent
        ? (this._frameCoverageByResult.get(result) || { known: false, text_chars: null })
        : { known: false, text_chars: null };
    }
    let treeMergeFailed = false;
    let contextMergeFailed = false;
    if (frames.length && main && main.tree) {
      // mergeFrameTrees 是纯操作：先算候选，**成功才赋值**。失败时 main.tree
      // 保持合并前的确切状态（同一个对象、同样内容），不做任何"尽力而为"的拼接。
      let candidate = null;
      try {
        candidate = mergeFrameTrees(main.tree, frames);
      } catch (_) {
        treeMergeFailed = true;
      }
      if (!treeMergeFailed) {
        main.tree = candidate;
        // 上下文合并独立成界：它失败**不能**回滚已经成功的树合并。
        if (main.context) {
          try {
            const mergedCtx = frameProbe.mergeFrameContext(main.context, frames);
            if (mergedCtx) Object.assign(main.context, mergedCtx);
          } catch (_) {
            contextMergeFailed = true;
          }
        }
      }
    }
    if (treeMergeFailed) {
      // 树没合进去，这些帧记录也不能进 coverage 分母 —— 否则分母照加、分子
      // 不动，覆盖率被伪装成"读到了"。整批丢弃，帧贡献标未知。
      frames = [];
      frameCoverage = { known: false, text_chars: null };
    }
    // ER-007：主树到手 + 帧阶段已调起 ⇒ frame_hints 必然出现 —— 即使一条
    // 合并记录都没有（no_frames / 全空 / 全失败 / 超时 / 枚举失败，零记录
    // 保留 legacy auto_ax='no-new-content'）。主 AX 在帧阶段**之前**失败时
    // 不产生 hints，那份主读失败契约不变。
    // 每一条降级都是**固定字面量**：不拼异常消息、不透任意抛出对象。
    if (main && main.context) {
      let hints = null;
      if (stageFailure) {
        hints = { auto_ax: 'failed', reason: stageFailure, frame_stage: 'failed' };
      } else if (treeMergeFailed) {
        hints = { auto_ax: 'failed', reason: 'frame-tree-merge-failed', tree_merge: 'failed' };
      } else {
        try {
          hints = this._frameHints(stageResult, frames);
        } catch (_) {
          hints = null;
        }
        if (!hints || typeof hints !== 'object') {
          // 兜底纯字面量：它自身没有可失败的地方，hints 失败不会二次逃逸。
          hints = { auto_ax: 'failed', reason: 'frame-hints-assembly-failed', frame_stage: 'failed' };
        }
        if (contextMergeFailed) hints = { ...hints, frame_context_merge: 'failed' };
      }
      main.context.frame_hints = hints;
    }
    // 覆盖率在两条读法上是同一个口径（同一个函数），否则"ax:true 覆盖率 60%、
    // 默认读法 40%"只会让调用方怀疑读数本身。
    // 这里只把 frames 和帧贡献聚合挂给调用方，**不能在这里算**：AX 的
    // context.stats 还要等 getTreeViaAx 补完 DOM 侧字段（含 text_chars）才有
    // 分母。__frames / __frame_coverage 都是临时内部交接，getTreeViaAx 在
    // 返回前剥掉 —— 公开回执里一个都不出现。
    if (main) {
      main.__frames = frames || [];
      main.__frame_coverage = frameCoverage;
    }
    // #4: incremental diff — return only newly appeared / hidden interactive
    // nodes since the last ax read on this tab (feeds: small payload per scroll).
    if (opts.mode === 'diff') {
      const lite = this._liteFromTree(main.tree);
      const prev = this._axDiffCache.get(tid) || null;
      if (prev && prev.size) {
        this._axDiffCache.set(tid, lite);
        return { tree: null, context: null, diff: diffLite(prev, lite) };
      }
      this._axDiffCache.set(tid, lite);
    }
    // #4: interactive subset — prune layout-only branches to cut token cost.
    if (opts.subset === 'interactive' && main.tree) {
      main.tree = axExtractor.filterInteractive(main.tree);
    }
    // 同 getTree：把 value_fetch_ref 展开成带实际 tab 的 value_fetch。
    if (main && main.tree) expandValueFetchTree(main.tree, tid);
    return main;
  }

  // Lite interactive snapshot derived from an already-built tree (no second CDP
  // read). Keyed by backendDOMNodeId for cheap diff across reads.
  _liteFromTree(tree) {
    const out = new Map();
    (function w(t) {
      if (!t) return;
      if (t.backendDOMNodeId != null && ((t.actions || []).length > 0 || t.editor_type)) {
        out.set(t.backendDOMNodeId, { id: t.id, role: t.role, label: t.label || '' });
      }
      for (const c of t.children || []) w(c);
    })(tree);
    return out;
  }

  // 子帧侧的上下文探测（在子帧自己的 JS 上下文里执行）。只做两件读操作：
  // 收集"请输入/必填"类占位符，以及 aria-invalid 字段对应的错误文案。
  // 规则与顶层 extractor 的 scanRequiredHints / validation_errors 同源 ——
  // 两边给出不同口径的提示，等于让调用方自己判断信谁。
  _frameCtxJs() {
    return `(function(){
      var hints=[], ves=[];
      try{
        var els=document.querySelectorAll('input[placeholder],textarea[placeholder],[contenteditable][data-placeholder]');
        for(var i=0;i<els.length&&hints.length<10;i++){
          var p=els[i].getAttribute('placeholder')||els[i].getAttribute('data-placeholder');
          if(p&&/请\\s*(输入|填写|选择)|必填|必选|不能为空/.test(p)&&hints.indexOf(p)<0)hints.push(p.slice(0,50));
        }
      }catch(e){}
      try{
        var inv=document.querySelectorAll('[aria-invalid="true"]');
        for(var j=0;j<inv.length&&ves.length<10;j++){
          var el=inv[j],t='';
          var ids=(el.getAttribute('aria-describedby')||'').split(/\\s+/);
          for(var k=0;k<ids.length;k++){var d=ids[k]&&document.getElementById(ids[k]);if(d){t=(d.textContent||'').trim();if(t)break;}}
          if(!t){var par=el.parentElement;if(par){var e=par.querySelector('[class*=error],[class*=err],[role=alert]');if(e)t=(e.textContent||'').trim();}}
          ves.push({text:t.slice(0,120),near:el.id||el.name||el.getAttribute('aria-label')||el.getAttribute('placeholder')||''});
        }
      }catch(e){}
      return JSON.stringify({required_hints:hints,validation_errors:ves});
    })()`;
  }

  // Read the **content** of each out-of-process sub-frame via
  // Frame.executeJavaScript (runs in that frame's own context).
  //
  // ER-007 冻结的私有返回契约：
  //   { frames: [...legacy 成功合并记录...],           — 继续 feed mergeFrameTrees /
  //                                                      mergeFrameContext / summarizeFrameRead / _annotateCoverage
  //     ledger: [...每个被枚举的帧恰好一条终态...],     — 只 feed aggregateFrameStage
  //     enumeration_status: 'enumerated'|'no_frames'|'enumeration_failed',
  //     frames_enumerated: number|null }               — null 仅枚举失败
  //
  // 每帧 primary 结局互斥：read | empty | failed | timed_out | invalid_result
  // | not_attempted。理由码封闭：execution_failed / collector_error(+sub_reason)
  // / deadline_exceeded / null_result / malformed_result / budget_exhausted。
  //
  // # 预算（唯一持有者）
  //
  // 整个帧阶段共享一个 15,000ms 顺序预算，没有 per-frame 上限（冻结的取舍：
  // 第一个挂死的帧可能吃光 15s，后续帧如实报 not_attempted，不冒充 empty）。
  //   - 先枚举并把所有非主帧的序号占满，**再**起表（deadlineAt 在第一次
  //     primary 尝试之前取，不是 getTree 入口）；
  //   - 每个 content / context 调用各自 withDeadline(剩余预算) —— 绝不把整个
  //     循环包在一层外超时里（那会丢掉已完成的帧结果），也绝不 withDeadline(0)
  //     （deadline.js 把 falsy 0 顶成默认 15s，所以 remaining<=0 时先查再调）；
  //   - 超时**不取消**渲染进程里的 executeJavaScript：迟到的结果不再被 await、
  //     永不合并，但也不谎称"已取消"。
  //
  // # 序号与 ledger
  //
  // frameSeq 在任何尝试之前预留：某个帧读不到时序号不回填，否则树里的
  // `frame-N` 会指向另一个帧（agents 会照着 ref 去操作，指错比没有更坏）。
  // ledger 恰好在序号预留处建 —— 每个被枚举的帧一条、恰好一个终态；缺省即
  // not_attempted/budget_exhausted，被预算饿死的帧不必逐个补写。
  //
  // 采集规则在 shared/frame_read_source.js；DTO 分类用 classifyFrameDto
  // （映射精确：裸 null -> null_result，形状坏 -> malformed_result，tagged
  // empty -> empty，collector_error -> failed + sub_reason）。
  async _readOopifFrames(view, _tabId) {
    // —— 枚举：先占满所有序号。getter/迭代抛错 -> enumeration_failed，不伪造
    // per-frame 结局（ledger 空、计数全零、frames_enumerated=null）。
    let subs = null;
    try {
      // ER-013 测试故障：只让**枚举**这一步失败，并走真实的 catch → typed
      // result 通路（enumeration_status='enumeration_failed'、frames_enumerated
      // =null、frames_read=0、ledger 空、按未知登记帧覆盖）。绝不绕过
      // getTreeViaAx / _finishAxTree / aggregateFrameStage —— E2E 必须测到
      // 真正的公开路径。三重 env 门没全开时这一行完全不执行。
      if (testFaults.isTestFaultEnabled('AI_BROWSER_TEST_FAIL_AX_FRAME_ENUMERATION')) {
        throw new Error(testFaults.TEST_FAULT_MESSAGES.AI_BROWSER_TEST_FAIL_AX_FRAME_ENUMERATION);
      }
      const root = view.webContents.mainFrame;
      if (root && root.framesInSubtree) {
        subs = [];
        for (const frame of root.framesInSubtree) {
          if (frame === root) continue; // main frame handled by AX path
          subs.push(frame);
        }
      }
    } catch (_) { subs = null; }
    if (!subs) {
      const result = { frames: [], ledger: [], enumeration_status: 'enumeration_failed', frames_enumerated: null };
      // ER-008：枚举失败 → 帧贡献未知。typed result 也要登记 sidecar。
      this._frameCoverageByResult.set(result, { known: false, text_chars: null });
      return result;
    }
    const enumeration_status = subs.length ? 'enumerated' : 'no_frames';

    // ledger 在序号预留处建：缺省 not_attempted/budget_exhausted。
    const ledger = subs.map((_frame, i) => ({
      ref: 'frame-' + (i + 1),
      status: 'not_attempted',
      reason_code: 'budget_exhausted',
      elapsed_ms: 0,
      timeout_ms: 0,
    }));

    // —— 预算起表：所有序号预留完之后、第一次 primary 尝试之前（冻结设计
    // 的顺序）。ledger/枚举簿记不消耗帧阶段预算。
    const deadlineAt = Date.now() + FRAME_STAGE_BUDGET_MS;

    const out = [];

    // ER-008：帧贡献聚合（page_coverage 的帧分母）。只在 primary 结局上累计：
    //   no_frames → 已知零；enumerated → 所有帧 read/empty 且每个 read 都有
    //   校验过的数值 text_chars 才已知；read 计入其数值（哪怕 text_only 低于
    //   20 字门槛、不出合并记录 —— 累计点在 gate 之前）；empty 计零；任何
    //   failed/timed_out/invalid_result/not_attempted → 未知。primary 之后的
    //   context 富集失败/跳过不影响已到手的 primary 文字数。
    let coverageKnown = true;
    let coverageChars = 0;

    for (let i = 0; i < subs.length; i++) {
      const frame = subs[i];
      const seq = i + 1;
      const key = 'frame-' + seq;
      const prefix = 'axf-' + seq + '-';
      const entry = ledger[i];

      let remaining = deadlineAt - Date.now();
      if (remaining <= 0) {
        // 这一帧及其后所有帧的 primary 都没开始 —— entry 缺省即 not_attempted。
        break;
      }

      // —— primary 内容读取（per-call deadline；同步 throw 也算 failed）——
      const t0 = Date.now();
      let dto = null;
      try {
        dto = await withDeadline(
          frame.executeJavaScript(buildFrameReadSource(prefix)),
          remaining,
          'oopif-frame-content(' + key + ')'
        );
      } catch (e) {
        entry.elapsed_ms = Date.now() - t0;
        entry.timeout_ms = remaining;
        if (e && e.__deadline) {
          entry.status = 'timed_out';
          entry.reason_code = 'deadline_exceeded';
          // 这一帧把剩余预算吃光：之后的帧全部保持 not_attempted 缺省。
          coverageKnown = false;
          break;
        }
        entry.status = 'failed';
        entry.reason_code = 'execution_failed';
        coverageKnown = false;
        continue; // 快速失败不烧预算 —— 预算还有就继续下一帧
      }
      entry.elapsed_ms = Date.now() - t0;
      entry.timeout_ms = remaining;

      const cls = classifyFrameDto(dto);
      if (cls.status === 'invalid_result') {
        entry.status = 'invalid_result';
        entry.reason_code = cls.reason_code; // null_result | malformed_result
        coverageKnown = false;
        continue;
      }
      if (cls.status === 'failed') {
        entry.status = 'failed';
        entry.reason_code = 'collector_error';
        entry.sub_reason = cls.sub_reason; // no_document_body | selector_error
        coverageKnown = false;
        continue;
      }
      if (cls.status === 'empty') {
        entry.status = 'empty';
        // 缺省的 budget_exhausted 只属于 not_attempted；终态一旦落地就换上
        // 它自己的理由（empty/read 本身不带任何 reason/sub_reason）。
        delete entry.reason_code;
        delete entry.sub_reason;
        continue; // 聚合：tagged empty 计零，不改变 known
      }

      // —— primary read。成功的读永远不被下面的 gate/context 步骤降级。
      entry.status = 'read';
      delete entry.reason_code;
      delete entry.sub_reason;
      entry.representation = cls.representation; // 'nodes' | 'text_only'
      const nodes = Array.isArray(dto.nodes) ? dto.nodes : [];
      const chars = (dto.stats && Number(dto.stats.text_chars)) || 0;
      // 聚合：read 计入**校验过的**数值 text_chars。缺统计 = 未观察到 → 未知，
      // 绝不按 0 处理（那会把"没量到"伪装成"量到了零"）。
      const readChars = dto && dto.stats ? Number(dto.stats.text_chars) : NaN;
      if (Number.isFinite(readChars)) coverageChars += readChars;
      else coverageKnown = false;
      // text_only 1–19 字：读成功、低于 20 字门槛 —— 不出 gate、不做 context
      // （保持现有 skip-before-context 位置），它消耗了一次 primary 尝试、
      // 计入 frames_collected，但 frames_unrepresented 也会如实 +1。
      if (cls.representation === 'text_only' && chars < 20) {
        entry.gate_emitted = false;
        entry.context_status = 'skipped';
        entry.context_reason_code = 'gate_threshold';
        continue;
      }
      entry.gate_emitted = true;

      // —— gate/tree 记录（nodes 正常门节点；text_only ≥20 字合成门节点，
      // 带**绝对** src —— 树里出现的东西调用方就应该能直接用）。
      const tree = {
        id: key,
        role: 'generic',
        label: frame.name || ('frame-' + seq),
        states: [],
        actions: [],
        ...(dto.url ? { src: dto.url } : {}),
        bounds: { x: 0, y: 0, width: 0, height: 0 },
        children: nodes.map((n) => ({
          id: n.id,
          role: n.role,
          label: n.label || '',
          ...(n.url ? { url: n.url } : {}),
          states: n.states || (n.editor_type ? ['editable=' + n.editor_type, 'focusable'] : ['focusable']),
          ...(n.editor_type ? { editor_type: n.editor_type } : {}), // first-class, mirrors main AX path
          // 只读内容块没有动作。此前一律给 ['click','focus','type','setContent','clear']，
          // 于是每个段落都被报成"可以往里打字" —— agent 照着做，然后拿到一串
          // 莫名其妙的失败。
          actions: (n.states || []).indexOf('readonly') >= 0
            ? []
            : (n.role === 'button'
              ? ['click', 'focus']
              : ['click', 'focus', 'type', 'setContent', 'clear']),
          bounds: n.bounds,
        })),
      };
      const record = {
        key,
        label: frame.name || ('frame-' + seq),
        // frame.url 是 WebFrameMain 的绝对地址；dto.url 是页内 location.href。
        // 两个都试，拿到的第一个能用的就写进 hints（走新标签打开时要用绝对地址）。
        src: dto.url || frame.url || null,
        tree,
        context: null,
        stats: dto.stats || null,
      };

      // —— 可选 context 富集（只属于 primary read；失败/超时绝不降级主读）。
      remaining = deadlineAt - Date.now();
      if (remaining <= 0) {
        // primary 已入账，context 没预算了 —— 明确记 skipped，不静默；
        // 之后的帧全部 not_attempted。
        entry.context_status = 'skipped';
        entry.context_reason_code = 'budget_exhausted';
        out.push(record);
        break;
      }
      try {
        const rawCtx = await withDeadline(
          frame.executeJavaScript(this._frameCtxJs()),
          remaining,
          'oopif-frame-context(' + key + ')'
        );
        record.context = typeof rawCtx === 'string' ? JSON.parse(rawCtx) : rawCtx;
        entry.context_status = 'read';
      } catch (e) {
        if (e && e.__deadline) {
          // context 超时 = 剩余预算被等光：主读与已完成的记录都保住，
          // 之后的帧全部 not_attempted。
          entry.context_status = 'failed';
          entry.context_reason_code = 'deadline_exceeded';
          out.push(record);
          break;
        }
        // 快速 context 失败不烧预算：树照常返回，循环继续。
        entry.context_status = 'failed';
        entry.context_reason_code = 'execution_failed';
      }
      out.push(record);
    }

    // ER-008：冻结返回对象（frames/ledger/enumeration_status/frames_enumerated
    // 四键不变）在创建后立刻按对象身份登记帧贡献聚合 —— 不加第五个键，不进
    // ledger，不进 frame_hints。任何 not_attempted 残留（预算饿死/超时截断）
    // 都说明帧阶段没跑完整 → 未知。
    const frameCoverage = (!coverageKnown || ledger.some((e) => e.status === 'not_attempted'))
      ? { known: false, text_chars: null }
      : { known: true, text_chars: coverageChars };
    const result = { frames: out, ledger, enumeration_status, frames_enumerated: subs.length };
    this._frameCoverageByResult.set(result, frameCoverage);
    return result;
  }

  // C (plan §9.5): materialize data-ai-id for interactive elements at the act/peek
  // boundary only. Reading (getTreeViaAx/axRead) never touches the DOM. Idempotent:
  // existing handles (default extractor's `e:...`) are preserved, never overwritten.
  async _ensureAxHandles(view, tabId) {
    if (!view || !view.webContents || !view.webContents.debugger) return;
    try {
      this._ensureCdp(tabId, view, 'Accessibility');
      this._ensureCdp(tabId, view, 'DOM');
      await axExtractor.ensureHandles(view.webContents.debugger);
    } catch (e) { /* no CDP: fall through to the preload path */ }
  }

}

export const embeddedScriptMethods = Object.fromEntries(
  Object.entries(Object.getOwnPropertyDescriptors(EmbeddedScriptMethods.prototype))
    .filter(([name]) => name !== 'constructor')
    .map(([name, desc]) => [name, desc.value])
);
