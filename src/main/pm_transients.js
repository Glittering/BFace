// pm_transients.js — 页面借走的窗口级临时 UI（原生下拉、日期/颜色选择器……）的归还。
//
// 原生控件（<select> 的 NSMenu 等）由浏览器进程弹在 BFace 窗口之上，它不随
// WebContentsView.setVisible(false) 消失，而且接管整个应用的键盘。页面从人
// 眼前消失时（切 tab / 关 tab）必须主动让它结束——否则用户切到别的页面继续
// 打字，字会进一个已经看不见的菜单（2026-12-25 实测：PyPI 下拉框开着切到笔记，
// 键入全被菜单吃掉）。
//
// 这不是站点特例：任何页面都可能弹原生控件，所以判据只挂在"页面还能不能
// 对用户说话"这个状态转换上，不认页面内容。

/**
 * 对当前焦点元素走一遍 失焦→回焦。
 *
 * blur() 让 Chromium 关掉原生弹出层（窗口/焦点失去时它本来就会关），紧接着
 * 的 focus() 把 activeElement 还回去——用户切回来输入焦点还在原处，与真实
 * 浏览器切 tab 的行为一致；不 focus 的话回来还得重新点一下输入框。
 * 只碰焦点，不碰页面其它状态；焦点本来不在可聚焦元素上时什么都不做。
 */
export const RELEASE_FOCUS_SCRIPT = '(function(){' +
  'var a=document.activeElement;' +
  'if(!a||a===document.body||a===document.documentElement)return false;' +
  'if(typeof a.blur==="function")a.blur();' +
  'if(typeof a.focus==="function"){try{a.focus({preventScroll:true});}catch(e){try{a.focus();}catch(_){}}}' +
  'return true;' +
'})()';

/**
 * 让一个视图的所有帧交还它们正持有的原生临时 UI。
 *
 * 不走 await：调用点在切页/关页的同步路径上，页面若卡死不能把切页拖住。
 * 每个帧独立出手（跨进程 iframe 里的下拉框多不能漏），失败静默。
 *
 * @returns {number} 实际发出脚本的帧数（0 = 视图已销毁 / 没有可执行帧）
 */
export function releasePageTransients(view) {
  const wc = view && view.webContents;
  if (!wc || (typeof wc.isDestroyed === 'function' && wc.isDestroyed())) return 0;
  let frames = [];
  try {
    const root = wc.mainFrame;
    const all = root && root.framesInSubtree;
    if (all && typeof all.length === 'number') {
      frames = Array.from(all).filter((f) => f && typeof f.executeJavaScript === 'function');
    }
  } catch (_) { /* 取帧表失败：退回 webContents 自己 */ }
  // 老内核 / 单测的假 webContents 没有 mainFrame：让它自己执行脚本。
  if (!frames.length) frames = [wc];
  let fired = 0;
  for (const target of frames) {
    try {
      const p = target.executeJavaScript(RELEASE_FOCUS_SCRIPT, false);
      if (p && typeof p.catch === 'function') p.catch(() => {});
      fired++;
    } catch (_) { /* 帧正在销毁 */ }
  }
  return fired;
}
