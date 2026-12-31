// pm_frame_resolver.js — 唯一的 ref → 所属帧解析器（PageManager 方法协作者）。
//
// 为什么独立成模块：read（get_value）、type、click、upload 等路径都要回答同一个问题
// "这个 data-ai-id 属于哪个文档/帧"，过去各自实现（_owningFrameFor 顶层探测 +
// _owningFrame 子帧枚举 + _getValue 的 ^axf- 特判），导致同源 iframe 普通 id 只在
// 部分动作里可用、坐标与焦点归属错位。这里只保留一个实现，其它路径全部调它。
//
// 局部性约束：帧内查找必须用 findRefExpr（document + shadow，不跨帧）。世界解析器
// findRefWorldExpr 会把子帧元素当成本帧结果，只有页面内读取/preload 兜底才用。
import frameProbe from '../shared/frame_probe.cjs';
import findRefUtil from '../shared/find_ref.cjs';

const findRefExpr = findRefUtil.findRefExpr;

export const frameResolverMethods = {
  // 主帧优先（省掉枚举子帧），然后按 framesInSubtree 顺序逐帧用局部 findRefExpr 找。
  // `frame-N` 是合并门节点，页面里没有元素，直接按 pickSubframe 映射。
  async _resolveRefFrame(view, aiId, tabId) {
    const root = view && view.webContents && view.webContents.mainFrame;
    if (!aiId || !root) return { frame: null, inTop: false };
    const frames = root.framesInSubtree || [root];
    const subs = frames.filter((f) => f !== root);
    const gateIdx = frameProbe.gateFrameIndex(aiId);
    if (gateIdx != null) {
      return { frame: frameProbe.pickSubframe(subs, aiId) || null, inTop: false };
    }
    const localExpr = `!!${findRefExpr(JSON.stringify(aiId))}`;
    if (!/^axf-/.test(aiId)) {
      try {
        if (await this.evaluate(localExpr, tabId)) return { frame: root, inTop: true };
      } catch (e) { /* 顶层查不到就继续找子帧 */ }
    }
    for (const frame of subs) {
      try {
        if (await frame.executeJavaScript(localExpr)) return { frame, inTop: false };
      } catch (e) { /* skip */ }
    }
    return { frame: null, inTop: false };
  },

  // 只在子帧里找（主帧已试过 miss 时的补充路径）。
  async _findSubframeForRef(view, aiId) {
    const root = view && view.webContents && view.webContents.mainFrame;
    if (!aiId || !root) return null;
    const subs = (root.framesInSubtree || [root]).filter((f) => f !== root);
    const gateFrame = frameProbe.pickSubframe(subs, aiId);
    if (gateFrame || frameProbe.gateFrameIndex(aiId) != null) return gateFrame || null;
    const localExpr = `!!${findRefExpr(JSON.stringify(aiId))}`;
    for (const frame of subs) {
      try {
        if (await frame.executeJavaScript(localExpr)) return frame;
      } catch (e) { /* skip */ }
    }
    return null;
  },

  // 返回 null 表示就在主帧里（调用方沿用顶层 evaluate 路径）。
  async _owningFrameFor(view, aiId, tabId) {
    const r = await this._resolveRefFrame(view, aiId, tabId);
    return r.frame && r.frame !== view.webContents.mainFrame ? r.frame : null;
  },

  // 只找主子帧（axf 句柄与 frame-N 门节点）；返回 WebFrameMain 或 null。
  async _owningFrame(view, aiId) {
    const root = view && view.webContents && view.webContents.mainFrame;
    if (!root) return null;
    const r = await this._resolveRefFrame(view, aiId);
    return r.frame && r.frame !== root ? r.frame : null;
  },
};
