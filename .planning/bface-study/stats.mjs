import WebSocket from 'ws';
const ws = new WebSocket('ws://127.0.0.1:9223');
let nextId = 1; const pending = new Map();
function rpc(method, params={}) { const id=nextId++; return new Promise((res,rej)=>{ pending.set(id,{res,rej}); ws.send(JSON.stringify({jsonrpc:'2.0',id,method,params})); }); }
ws.on('message', d => { const m=JSON.parse(d.toString()); if(m.id && pending.has(m.id)){ const p=pending.get(m.id); pending.delete(m.id); m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result); }});
await new Promise((res,rej)=>{ws.on('open',res); ws.on('error',rej);});
const {tabs}=await rpc('ui.list_tabs');
const js = `(() => {
  const m = performance.memory || {};
  const vids = Array.from(document.querySelectorAll('video'));
  return { href: location.href.slice(0,180), ready: document.readyState,
    used: m.usedJSHeapSize, total: m.totalJSHeapSize, limit: m.jsHeapSizeLimit,
    nodes: document.getElementsByTagName('*').length, html: document.documentElement ? document.documentElement.outerHTML.length : 0,
    videos: vids.map(v => ({t:+v.currentTime.toFixed(1), d:+v.duration.toFixed(1), paused:v.paused, muted:v.muted, vol:v.volume, rs:v.readyState, w:v.videoWidth, h:v.videoHeight, src:(v.currentSrc||v.src||'').slice(0,120)})),
    audios: document.querySelectorAll('audio').length,
    canvases: document.querySelectorAll('canvas').length,
    iframes: document.querySelectorAll('iframe').length,
    perf: performance.getEntriesByType('resource').length
  };
})()`;
for (const t of tabs) {
  try { const r = await rpc('ui.evaluate', {tab:t.id, js}); console.log(JSON.stringify({id:t.id, active:t.active, url:t.url.slice(0,100), title:t.title.slice(0,50), muted:t.muted, group:t.group, stats:r.value})); }
  catch(e){ console.log('ERR', t.id, e.message); }
}
ws.close();
