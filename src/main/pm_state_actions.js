// pm_state_actions.js — 状态类动作（slider.setValue / blur），PageManager 方法协作者。
//
// 为什么独立：它们操作的是"元素状态"（值/焦点），不是按键或指针的通用派发；
// 与 pm_cdp_input 的输入原语分开，避免输入文件继续膨胀。两者共用同一套
// ref→帧解析（this._owningFrameFor）与受信按键（this._cdpKey）。
import findRefUtil from '../shared/find_ref.cjs';

const findRefExpr = findRefUtil.findRefExpr;

function sliderReadBody(aiId) {
  return `var el=${findRefExpr(JSON.stringify(aiId))};if(!el)return {ok:false,reason:'target_not_found'};` +
    `var role=String((el.getAttribute&&el.getAttribute('role'))||'').toLowerCase();` +
    `var isRange=el.tagName==='INPUT'&&String(el.type||'').toLowerCase()==='range';` +
    `if(!isRange&&role!=='slider')return {ok:false,reason:'not_a_slider'};` +
    `if(!isRange&&(!el.hasAttribute('aria-valuemin')||!el.hasAttribute('aria-valuemax')))return {ok:false,reason:'slider_bounds_unavailable'};` +
    `var num=function(v){if(v===null||v===undefined||v==='')return null;var n=Number(v);return Number.isFinite(n)?n:null;};` +
    `var min=num(el.getAttribute&&el.getAttribute('aria-valuemin'));if(min===null)min=num(el.min);if(min===null)min=0;` +
    `var max=num(el.getAttribute&&el.getAttribute('aria-valuemax'));if(max===null)max=num(el.max);if(max===null)max=100;` +
    `var step=num(el.getAttribute&&el.getAttribute('aria-valuestep'));if(step===null)step=num(el.step);if(step===null||step<=0)step=1;` +
    `var cur=num(el.getAttribute&&el.getAttribute('aria-valuenow'));if(cur===null)cur=num(el.value);` +
    `el.focus();` +
    `var a=document.activeElement;var took=(a===el)||!!(el.contains&&el.contains(a)&&a!==document.body&&a!==document.documentElement);` +
    `var hostFocused=true;try{var fe=window.frameElement;if(fe&&fe.ownerDocument){var ha=fe.ownerDocument.activeElement;hostFocused=(ha===fe)||!!(fe.contains&&fe.contains(ha));}}catch(e){}` +
    `return {ok:true,isRange:isRange,min:min,max:max,step:step,value:cur,focused:!!(took&&hostFocused)};`;
}

export const stateActionMethods = {
  // slider 设值：先聚焦（必要时受信指针点击），Home 到 min 再按步长 ArrowRight
  // 步进到目标，最后读回校验（容差一个 step）。无范围信息/不可数值 → 明确失败。
  async _cdpSetValue(view, aiId, params, tabId) {
    if (!this._canCdp(view)) return null;
    const raw = params ? params.value : undefined;
    if (raw === undefined || raw === null || String(raw).trim() === '') {
      return { success: false, error: 'setValue requires params.value', method: 'cdp-slider' };
    }
    const requested = Number(raw);
    if (!Number.isFinite(requested)) {
      return { success: false, error: 'setValue value must be a finite number', method: 'cdp-slider' };
    }
    const owning = await this._owningFrameFor(view, aiId, tabId);
    const inFrame = !!owning;
    const run = async (body) => {
      const fn = `(function(){${body}})()`;
      return inFrame ? owning.executeJavaScript(fn) : this.evaluate(fn, tabId);
    };
    try { if (this._focusWindow) this._focusWindow(view); } catch (e) { /* best effort */ }
    const readInfo = () => run(sliderReadBody(aiId));
    let info = await readInfo();
    if (!info || !info.ok) {
      return { success: false, error: 'setValue failed: ' + ((info && info.reason) || 'target_unreadable'), method: 'cdp-slider' };
    }
    // 先聚焦（readInfo 内部已 focus）。没拿到焦点时尝试一次受信指针点击。
    if (!info.focused && typeof this._cdpPointerTarget === 'function') {
      try { await this._cdpPointerTarget(view, 'click', aiId, tabId); } catch (e) { /* fall through */ }
      await new Promise((r) => setTimeout(r, 80));
      info = await readInfo();
      if (!info || !info.ok) {
        return { success: false, error: 'setValue failed: ' + ((info && info.reason) || 'target_unreadable'), method: 'cdp-slider' };
      }
    }
    if (!info.focused) {
      return { success: false, error: 'setValue failed: slider did not take focus', method: 'cdp-slider', effect_state: 'none' };
    }
    const min = Number(info.min), max = Number(info.max), step = Number(info.step) || 1;
    if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) {
      return { success: false, error: 'setValue failed: invalid slider bounds', method: 'cdp-slider' };
    }
    if (requested < min - 1e-9 || requested > max + 1e-9) {
      return { success: false, error: `setValue out of range: ${requested} not in [${min}, ${max}]`, method: 'cdp-slider' };
    }
    const steps = Math.max(0, Math.round((requested - min) / step));
    if (steps > 400) {
      return { success: false, error: `setValue step count too large (${steps}); slider range ${min}..${max} step ${step}`, method: 'cdp-slider' };
    }
    const send = (m, p) => view.webContents.debugger.sendCommand(m, p);
    if (steps > 0) {
      await this._cdpKey(send, { key: 'Home', code: 'Home', vk: 36, mod: 0 });
      for (let i = 0; i < steps; i++) {
        await this._cdpKey(send, { key: 'ArrowRight', code: 'ArrowRight', vk: 39, mod: 0 });
        if (i % 10 === 9) await new Promise((r) => setTimeout(r, 1));
      }
    }
    await new Promise((r) => setTimeout(r, 40));
    const readBack = await run(
      `var el=${findRefExpr(JSON.stringify(aiId))};if(!el)return {ok:false,reason:'target_missing_after'};` +
      `var role=String((el.getAttribute&&el.getAttribute('role'))||'').toLowerCase();` +
      `var isRange=el.tagName==='INPUT'&&String(el.type||'').toLowerCase()==='range';` +
      `var raw=isRange?el.value:(el.getAttribute&&el.getAttribute('aria-valuenow'));` +
      `var actual=(raw===null||raw===undefined||raw==='')?NaN:Number(raw);` +
      `var a=document.activeElement;var focused=(a===el)||!!(el.contains&&el.contains(a)&&a!==document.body);` +
      `return {ok:true,isRange:isRange,role:role,actual:actual,focused:!!focused};`
    );
    if (!readBack || !readBack.ok) {
      return { success: false, error: 'setValue failed: ' + ((readBack && readBack.reason) || 'readback_unavailable'), method: 'cdp-slider' };
    }
    const actual = Number(readBack.actual);
    if (!Number.isFinite(actual) || Math.abs(actual - requested) > step + 1e-9) {
      return {
        success: false,
        error: 'slider_set_value_not_verified',
        method: 'cdp-slider',
        requested, actual: Number.isFinite(actual) ? actual : null,
        min, max, step, key_steps: steps,
      };
    }
    return {
      success: true,
      method: 'cdp-slider',
      value: actual,
      requested,
      min, max, step,
      key_steps: steps,
      focused_after: !!readBack.focused,
    };
  },

  // 显式失焦：对目标（或当前焦点元素，当 aiId 为空）执行真实 el.blur()。
  // 不再由 type/setContent/clear 隐式调用——是否提交表单由调用方决定。
  async _cdpBlur(view, aiId, tabId) {
    const owning = aiId ? await this._owningFrameFor(view, aiId, tabId) : null;
    const run = async (body) => {
      const fn = `(function(){${body}})()`;
      return owning ? owning.executeJavaScript(fn) : this.evaluate(fn, tabId);
    };
    try { if (this._focusWindow) this._focusWindow(view); } catch (e) { /* best effort */ }
    const body = aiId
      ? `var el=${findRefExpr(JSON.stringify(aiId))};if(!el)return {ok:false,reason:'target_not_found'};` +
        `var a=document.activeElement;var was=(a===el)||!!(el.contains&&el.contains(a));` +
        `if(was&&typeof el.blur==='function')el.blur();` +
        `var a2=document.activeElement;` +
        `return {ok:true,blurred:!!(was&&a2!==el&&!(el.contains&&el.contains(a2))),focused_after:!!(a2===el||(el.contains&&el.contains(a2)&&a2!==document.body))};`
      : `var a=document.activeElement;var was=!!(a&&a!==document.body&&a!==document.documentElement);` +
        `if(was&&typeof a.blur==='function')a.blur();` +
        `var a2=document.activeElement;` +
        `return {ok:true,blurred:was,focused_after:!!(a2&&a2!==document.body&&a2!==document.documentElement)};`;
    let r;
    try { r = await run(body); } catch (e) {
      return { success: false, error: 'blur failed: ' + String((e && e.message) || e).slice(0, 160), method: 'dom-blur' };
    }
    if (!r || !r.ok) {
      return { success: false, error: 'blur failed: ' + ((r && r.reason) || 'unavailable'), method: 'dom-blur' };
    }
    return { success: true, method: 'dom-blur', blurred: !!r.blurred, focused_after: !!r.focused_after };
  },
};
