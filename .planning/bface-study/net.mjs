import WebSocket from 'ws';
const ws = new WebSocket('ws://127.0.0.1:9223');
let nextId = 1; const pending = new Map();
function rpc(method, params={}) { const id=nextId++; return new Promise((res,rej)=>{ pending.set(id,{res,rej}); ws.send(JSON.stringify({jsonrpc:'2.0',id,method,params})); }); }
ws.on('message', d => { const m=JSON.parse(d.toString()); if(m.id && pending.has(m.id)){ const p=pending.get(m.id); pending.delete(m.id); m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result); }});
await new Promise((res,rej)=>{ws.on('open',res); ws.on('error',rej);});
const {tabs}=await rpc('ui.list_tabs');
const info=await rpc('ui.server_info');
console.log('server', JSON.stringify({pid:info.pid,version:info.version,started_at:info.started_at,window:info.window,render_path:info.render_path}));
for (const t of tabs) {
  try {
    const r = await rpc('ui.network_list', {tab:t.id, limit:1000});
    const rs = r.requests || [];
    const sum = f => rs.reduce((a,x)=>a+(x[f]||0),0);
    const types = {};
    for (const x of rs) { const k=x.resource_type||'?'; types[k]=types[k]||{n:0,enc:0,dec:0}; types[k].n++; types[k].enc+=x.encoded_data_length||0; types[k].dec+=x.decoded_data_length||0; }
    const top = rs.slice().sort((a,b)=>(b.encoded_data_length||0)-(a.encoded_data_length||0)).slice(0,5).map(x=>({n:x.network_id,u:(x.url||'').slice(0,140),enc:x.encoded_data_length,dec:x.decoded_data_length,st:x.state,type:x.resource_type,mime:x.mime_type,body:x.response_body_state}));
    console.log(JSON.stringify({tab:t.id, muted:t.muted, active:t.active, group:t.group, count:rs.length, enc:sum('encoded_data_length'), dec:sum('decoded_data_length'), more:r.pagination?.has_more, retention:r.retention, capture:r.capture, types, top}));
  } catch(e) { console.log('ERR', t.id, e.message); }
}
ws.close();
