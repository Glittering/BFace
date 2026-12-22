'use strict';
// C candidate: visible foreground BrowserWindow + one independent hidden BrowserWindow per background page.
// Standalone Electron harness only; does not modify or exercise production PageManager integration.
const { app, BrowserWindow, session } = require('electron');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const WebSocket = require('ws');

const DURATION = Number(process.env.C_HOST_DURATION_MS) || 120000;
const PORT = Number(process.env.C_HOST_PORT) || 0;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const failures = [];
function check(name, ok, detail) {
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail === undefined ? '' : ' | ' + String(detail).slice(0, 240)));
  if (ok) pass++; else { fail++; failures.push({ name, detail }); }
}
const pages = {
  media: `<!doctype html><meta charset=utf-8><button id=unmute>unmute</button><video id=v autoplay muted loop playsinline src="/media.mp4"></video><script>window.__ticks=0;window.__played=0;window.__errors=[];let __last=0;const v=document.querySelector('#v');setInterval(()=>{window.__ticks++;const t=v.currentTime,d=v.duration||8;window.__played+=t>=__last?t-__last:(d-__last)+t;__last=t},50);v.addEventListener('error',()=>window.__errors.push('media:'+v.error?.code));window.__unmuteClicks=0;unmute.onclick=async()=>{window.__unmuteClicks++;try{v.muted=false;await v.play()}catch(e){window.__errors.push('unmute:'+e.name)}}</script>`,
  upload: `<!doctype html><input id=f type=file><button id=send>upload</button><pre id=out>waiting</pre><script>window.__ack='waiting';document.querySelector('#send').onclick=async()=>{const f=document.querySelector('#f').files[0];if(!f)return;window.__ack=await (await fetch('/upload',{method:'POST',headers:{'x-name':f.name},body:f})).text();out.textContent=window.__ack}</script>`,
  download: `<!doctype html><a id=d href="/download.bin">download</a><script>window.__clicked=0;d.onclick=()=>window.__clicked++</script>`,
  js: `<!doctype html><script>window.__ticks=0;window.__fetch=0;window.__ws=0;window.__errors=[];setInterval(()=>window.__ticks++,50);setInterval(()=>fetch('/ping').then(r=>{if(r.ok)window.__fetch++}).catch(e=>__errors.push(String(e))),250);const w=new WebSocket('ws://'+location.host+'/ws');w.onmessage=()=>window.__ws++;w.onerror=()=>__errors.push('ws');</script>`,
  canvas: `<!doctype html><canvas id=c width=640 height=360></canvas><canvas id=g width=64 height=64></canvas><script>window.__frames=0;window.__webgl=!!g.getContext('webgl');const x=c.getContext('2d');function f(t){__frames++;x.fillStyle='hsl('+(__frames%360)+',60%,40%)';x.fillRect(0,0,640,360);requestAnimationFrame(f)}requestAnimationFrame(f)</script>`,
  game: `<!doctype html><canvas id=c width=640 height=360></canvas><button id=b>action</button><script>window.__frames=0;window.__moves=0;window.__clicks=0;window.__keys=0;const x=c.getContext('2d');b.onclick=()=>__clicks++;window.addEventListener('keydown',()=>__keys++);function f(){__frames++;__moves++;x.fillStyle='#123';x.fillRect(0,0,640,360);x.fillStyle='#4e9';x.fillRect(__frames%600,100,20,20);requestAnimationFrame(f)}requestAnimationFrame(f)</script>`
};
function startServer(tmp, uploadBytes, downloadBytes, mediaFile) {
  const server = http.createServer((req,res) => {
    const u = new URL(req.url, 'http://localhost');
    if (u.pathname === '/ping') { res.writeHead(204); return res.end(); }
    if (u.pathname === '/media.mp4') { const n=fs.statSync(mediaFile).size;res.writeHead(200,{'content-type':'video/mp4','content-length':n,'cache-control':'no-store'});return fs.createReadStream(mediaFile).pipe(res); }
    if (u.pathname === '/upload' && req.method === 'POST') { const a=[];req.on('data',c=>a.push(c));req.on('end',()=>{const b=Buffer.concat(a);fs.writeFileSync(path.join(tmp,'uploaded.bin'),b);res.end((req.headers['x-name']||'')+':'+b.length+':'+b.equals(uploadBytes));});return; }
    if (u.pathname === '/download.bin') { res.writeHead(200,{'content-type':'application/octet-stream','content-disposition':'attachment; filename="c-host-download.bin"','content-length':downloadBytes.length});return res.end(downloadBytes); }
    const key = u.pathname.slice(1), body = pages[key];
    res.writeHead(body?200:404,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});res.end(body||'not found');
  });
  const wss = new WebSocket.Server({noServer:true});
  server.on('upgrade',(req,socket,head)=>wss.handleUpgrade(req,socket,head,ws=>{wss.emit('connection',ws);let n=0;const t=setInterval(()=>{if(ws.readyState===WebSocket.OPEN)ws.send(String(++n));},250);ws.on('close',()=>clearInterval(t));}));
  return new Promise(resolve=>server.listen(PORT,'127.0.0.1',()=>resolve({server,wss,port:server.address().port})));
}
function procSample() {
  let rows=[];try{rows=execFileSync('ps',['-axo','pid=,pgid=,%cpu=,rss=,command='],{encoding:'utf8'}).trim().split('\n').map(s=>{const m=s.trim().match(/^(\d+)\s+(\d+)\s+([\d.]+)\s+(\d+)\s+(.+)$/);return m?{pgid:+m[2],cpu:+m[3],rss:+m[4],cmd:m[5]}:null;}).filter(x=>x);}catch{}
  const pgid=Number(execFileSync('ps',['-o','pgid=','-p',String(process.pid)],{encoding:'utf8'}).trim());rows=rows.filter(x=>x.pgid===pgid);return {pgid,count:rows.length,cpu:rows.reduce((s,x)=>s+x.cpu,0),rssMB:rows.reduce((s,x)=>s+x.rss,0)/1024,renderers:rows.filter(x=>/--type=renderer/.test(x.cmd)).length,gpu:rows.filter(x=>/--type=gpu-process/.test(x.cmd)).length};
}
async function main() {
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'bface-c-full-'));
  const downloadDir=path.join(tmp,'downloads');fs.mkdirSync(downloadDir);
  const uploadBytes=Buffer.from('C candidate upload\n'.repeat(4096));
  const downloadBytes=Buffer.alloc(256*1024);for(let i=0;i<downloadBytes.length;i++)downloadBytes[i]=(i*29+7)&255;
  const mediaFile=path.join(tmp,'fixture.mp4');
  try { execFileSync('/opt/homebrew/bin/ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=size=320x240:rate=24','-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-t','8','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-movflags','+faststart','-y',mediaFile]); }
  catch(e) { throw new Error('ffmpeg fixture generation failed: '+e.message); }
  const fixture=await startServer(tmp,uploadBytes,downloadBytes,mediaFile);
  const report={startedAt:new Date().toISOString(),durationMs:DURATION,pages:{},samples:[],events:[],tmp};
  const wins={}, urls={};
  let fg;
  try {
    await app.whenReady();
    const ses=session.defaultSession;
    ses.on('will-download',(event,item)=>{const dest=path.join(downloadDir,item.getFilename());item.setSavePath(dest);item.once('done',(_e,state)=>{report.download={state,path:dest,bytes:fs.existsSync(dest)?fs.statSync(dest).size:0};console.log('DOWNLOAD '+JSON.stringify(report.download));});});
    ses.setPermissionRequestHandler((_wc,permission,callback)=>{report.permissionRequests=(report.permissionRequests||[]).concat(permission);callback(true);});
    ses.setPermissionCheckHandler((_wc,permission)=>{report.permissionChecks=(report.permissionChecks||[]).concat(permission);return true;});
    fg=new BrowserWindow({width:1200,height:800,show:true,webPreferences:{backgroundThrottling:false}});
    fg.webContents.setBackgroundThrottling(false);
    const originPort=fixture.port;
    const names=['media','upload','download','js','canvas','game'];
    for(const name of names) urls[name]='http://'+name+'.localhost:'+originPort+'/'+name;
    await fg.loadURL('data:text/html,<title>C foreground</title><h1>Foreground host</h1><p>Static foreground</p>');
    for(const name of names) {
      const w=new BrowserWindow({width:640,height:420,show:false,webPreferences:{backgroundThrottling:false}});
      w.webContents.setBackgroundThrottling(false);wins[name]=w;
      await w.loadURL(urls[name]);
      await sleep(150);
    }
    await sleep(1200);
    check('前台主窗口可见',fg.isVisible(),JSON.stringify({visible:fg.isVisible(),focused:fg.isFocused()}));
    check('六个后台窗口均独立隐藏且页面加载完成',names.every(n=>!wins[n].isVisible()&&wins[n].webContents.getURL()===urls[n]&&!wins[n].webContents.isDestroyed()),names.map(n=>n+':'+wins[n].isVisible()).join(','));
    for(const name of names) {
      try { const img=await wins[name].webContents.capturePage();report.pages[name]={capture:!img.isEmpty(),size:img.getSize()}; }
      catch(e){report.pages[name]={capture:false,error:e.message};}
      check(name+' 隐藏窗口 capturePage 非空',report.pages[name].capture,JSON.stringify(report.pages[name]));
    }
    // Hidden media page receives an input gesture; enable unmuted playback.
    const mediaButton=await wins.media.webContents.executeJavaScript('(()=>{const r=document.querySelector("#unmute").getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()');
    wins.media.webContents.sendInputEvent({type:'mouseDown',x:mediaButton.x,y:mediaButton.y,button:'left',clickCount:1});
    wins.media.webContents.sendInputEvent({type:'mouseUp',x:mediaButton.x,y:mediaButton.y,button:'left',clickCount:1});
    await sleep(300);
    report.mediaGesture=await wins.media.webContents.executeJavaScript('({muted:v.muted,paused:v.paused,played:window.__played,clicks:window.__unmuteClicks})');
    check('后台媒体页输入手势可解除静音并继续播放',report.mediaGesture.muted===false&&!report.mediaGesture.paused,JSON.stringify(report.mediaGesture));
    // Upload: use the real Chromium file input path through CDP.
    try {
      const wc=wins.upload.webContents;fs.writeFileSync(path.join(tmp,'upload.bin'),uploadBytes);wc.debugger.attach('1.3');
      const doc=await wc.debugger.sendCommand('DOM.getDocument');
      const q=await wc.debugger.sendCommand('DOM.querySelector',{nodeId:doc.root.nodeId,selector:'#f'});
      await wc.debugger.sendCommand('DOM.setFileInputFiles',{nodeId:q.nodeId,files:[path.join(tmp,'upload.bin')]});
      await wc.debugger.detach();
      await wins.upload.webContents.executeJavaScript("document.querySelector('#send').click()");
      const end=Date.now()+10000;while(Date.now()<end){const ack=await wins.upload.webContents.executeJavaScript('window.__ack');if(ack!=='waiting')break;await sleep(100);}
      report.uploadAck=await wins.upload.webContents.executeJavaScript('window.__ack');
      check('后台文件上传服务端收到完整内容',report.uploadAck==='upload.bin:'+uploadBytes.length+':true',report.uploadAck);
    } catch(e) { check('后台文件上传服务端收到完整内容',false,e.stack||e); }
    // Download from a hidden page.
    await wins.download.webContents.executeJavaScript("document.querySelector('#d').click()");
    const dlEnd=Date.now()+15000;while(Date.now()<dlEnd&&!report.download)await sleep(100);
    check('后台下载触发 will-download 并完整落盘',!!report.download&&report.download.state==='completed'&&report.download.bytes===downloadBytes.length,JSON.stringify(report.download));
    // Mouse/keyboard input to hidden WebContents, with page-side event counters.
    try { wins.game.webContents.sendInputEvent({type:'mouseDown',x:30,y:380,button:'left',clickCount:1});wins.game.webContents.sendInputEvent({type:'mouseUp',x:30,y:380,button:'left',clickCount:1});wins.game.webContents.sendInputEvent({type:'keyDown',keyCode:'A'});wins.game.webContents.sendInputEvent({type:'keyUp',keyCode:'A'});await sleep(200);const got=await wins.game.webContents.executeJavaScript('({clicks:window.__clicks,keys:window.__keys})');report.hiddenInput=got;check('隐藏窗口原生输入事件可送达页面',got.clicks>0&&got.keys>0,JSON.stringify(got)); }
    catch(e){check('隐藏窗口原生输入事件可送达页面',false,e.message);}
    // Popup handling: prove the hidden page can request a popup; keep it isolated and hidden.
    let popupRequested=false,popupWindow=null;
    wins.js.webContents.on('did-create-window',(w,details)=>{popupWindow=w;report.popupUrl=details&&details.url||w.webContents.getURL();});
    wins.js.webContents.setWindowOpenHandler(({url})=>{popupRequested=true;report.popupUrl=url;return {action:'allow',overrideBrowserWindowOptions:{show:false,width:640,height:420,webPreferences:{backgroundThrottling:false}}};});
    await wins.js.webContents.executeJavaScript("void window.open('http://popup.localhost:"+originPort+"/static','_blank'); 'requested'");
    const popupEnd=Date.now()+5000;while(Date.now()<popupEnd&&!popupWindow)await sleep(50);
    if(popupWindow&&!popupWindow.isDestroyed()){await sleep(200);report.popupHidden=!popupWindow.isVisible();popupWindow.destroy();}
    check('后台页面可创建独立隐藏弹窗窗口',popupRequested&&!!popupWindow&&report.popupHidden===true,JSON.stringify({popupRequested,popupUrl:report.popupUrl,popupHidden:report.popupHidden}));
    // Permission callback path (request may be platform-specific; classify as not-tested if API absent).
    try { report.permissionResult=await wins.js.webContents.executeJavaScript("navigator.permissions.query({name:'geolocation'}).then(x=>x.state).catch(e=>'ERR:'+e.name)"); }
    catch(e){report.permissionResult='ERR:'+e.message;}
    console.log('PERMISSION_PROBE '+JSON.stringify({result:report.permissionResult,requests:report.permissionRequests||[],checks:report.permissionChecks||[]}));
    // 30s foreground static then 30s foreground animation, with all hidden canvases running.
    async function fpsPhase(name,duration,foregroundCanvas) {
      if(foregroundCanvas) await fg.loadURL(urls.canvas); else await fg.loadURL('data:text/html,<title>Static</title><h1>Static foreground</h1>');
      fg.show();fg.focus();await sleep(250);
      const start=Date.now(),first={};for(const n of ['js','canvas','game'])first[n]=await wins[n].webContents.executeJavaScript(n==='js'?'({ticks:__ticks,fetch:__fetch,ws:__ws})':'({frames:__frames,moves:window.__moves||0})');
      await sleep(duration);
      const last={};for(const n of ['js','canvas','game'])last[n]=await wins[n].webContents.executeJavaScript(n==='js'?'({ticks:__ticks,fetch:__fetch,ws:__ws})':'({frames:__frames,moves:window.__moves||0})');
      const secs=duration/1000,rate={canvas:(last.canvas.frames-first.canvas.frames)/secs,game:(last.game.frames-first.game.frames)/secs,timer:(last.js.ticks-first.js.ticks)/secs,fetch:(last.js.fetch-first.js.fetch)/secs,ws:(last.js.ws-first.js.ws)/secs};
      report.phases=report.phases||{};report.phases[name]={first,last,rate};console.log('PHASE '+name+' '+JSON.stringify(report.phases[name]));
      check(name+' 后台 Canvas/Game 帧率达到 55 FPS',rate.canvas>=55&&rate.game>=55,JSON.stringify(rate));
      check(name+' 后台 timer/Fetch/WebSocket 持续推进',rate.timer>=15&&rate.fetch>=2&&rate.ws>=2,JSON.stringify(rate));
    }
    await fpsPhase('static-foreground',30000,false);
    await fpsPhase('canvas-foreground',30000,true);
    // Window hide/show lifecycle: hide/show the visible host; hidden workers must continue.
    const before=await wins.game.webContents.executeJavaScript('__frames');
    fg.hide();await sleep(1500);fg.show();fg.focus();await sleep(500);
    const after=await wins.game.webContents.executeJavaScript('__frames');
    check('主窗口隐藏再恢复后，后台游戏状态持续推进',after>before,JSON.stringify({before,after}));
    // Close/recreate one background window. Other windows must remain alive and continue.
    const otherBefore=await wins.canvas.webContents.executeJavaScript('__frames');
    wins.download.destroy();
    wins.download=new BrowserWindow({width:640,height:420,show:false,webPreferences:{backgroundThrottling:false}});
    wins.download.webContents.setBackgroundThrottling(false);await wins.download.loadURL(urls.download);
    await sleep(500);
    const otherAfter=await wins.canvas.webContents.executeJavaScript('__frames');
    check('单个后台窗口关闭重建不影响其他页面',!wins.download.isVisible()&&otherAfter>otherBefore&&wins.js.webContents.getURL()===urls.js,JSON.stringify({otherBefore,otherAfter,recreated:!wins.download.isVisible()}));
    // Deliberately crash one isolated background renderer and verify host recovery.
    let crashDetails=null;
    const crashedWc=wins.js.webContents;
    const gone=new Promise(resolve=>crashedWc.once('render-process-gone',(_event,details)=>{crashDetails=details;resolve(details);}));
    if(typeof crashedWc.forcefullyCrashRenderer==='function'){
      crashedWc.forcefullyCrashRenderer();
      await Promise.race([gone,sleep(6000)]);
      check('单个后台 Renderer 崩溃可被宿主观察',!!crashDetails,JSON.stringify(crashDetails));
      wins.js.destroy();
      wins.js=new BrowserWindow({width:640,height:420,show:false,webPreferences:{backgroundThrottling:false}});
      wins.js.webContents.setBackgroundThrottling(false);
      await wins.js.loadURL(urls.js);await sleep(1000);
      const recovered=await wins.js.webContents.executeJavaScript('({url:location.href,ticks:window.__ticks,fetch:window.__fetch,ws:window.__ws})');
      const survivor=await wins.game.webContents.executeJavaScript('__frames');
      check('后台 Renderer 崩溃后单页重建恢复，其他后台页未受影响',recovered.url===urls.js&&recovered.ticks>5&&recovered.fetch>0&&survivor>otherAfter,JSON.stringify({recovered,survivor,otherAfter}));
    } else check('单个后台 Renderer 崩溃可被宿主观察',false,'forcefullyCrashRenderer unavailable');
    // Long-running mixed load.
    const start=Date.now();let next=start;report.mediaPlayedAtStart=await wins.media.webContents.executeJavaScript('window.__played');
    while(Date.now()-start<DURATION) {
      if(Date.now()>=next) {
        const sample={atMs:Date.now()-start,fgVisible:fg.isVisible(),fgFocused:fg.isFocused(),proc:procSample(process.pid),pages:{}};
        for(const n of names) { try { sample.pages[n]=await wins[n].webContents.executeJavaScript(n==='media'?'({time:v.currentTime,paused:v.paused,ticks:__ticks})':n==='js'?'({ticks:__ticks,fetch:__fetch,ws:__ws,errors:__errors.length})':n==='canvas'?'({frames:__frames,webgl:__webgl})':n==='game'?'({frames:__frames,moves:__moves})':'({visibility:document.visibilityState})'); } catch(e){sample.pages[n]={error:e.message};} }
        report.samples.push(sample);console.log('SAMPLE '+JSON.stringify(sample));next=Date.now()+10000;
      }
      await sleep(200);
    }
    const media=await wins.media.webContents.executeJavaScript('({time:v.currentTime,paused:v.paused,muted:v.muted,errors:__errors})');
    const js=await wins.js.webContents.executeJavaScript('({ticks:__ticks,fetch:__fetch,ws:__ws,errors:__errors})');
    const canv=await wins.canvas.webContents.executeJavaScript('({frames:__frames,webgl:__webgl})');
    const game=await wins.game.webContents.executeJavaScript('({frames:__frames,moves:__moves})');
    report.final={media,js,canvas:canv,game};
    const mediaPlayedDelta=(await wins.media.webContents.executeJavaScript('window.__played'))-report.mediaPlayedAtStart;report.final.mediaPlayedDelta=mediaPlayedDelta;check('120 秒阶段后台视频累计播放时间持续推进',mediaPlayedDelta>DURATION/1000*.75&&!media.paused,JSON.stringify({...media,playedDelta:mediaPlayedDelta}));
    check('120 秒阶段后台 JS/网络无页面错误且持续推进',js.ticks>1000&&js.fetch>100&&js.ws>100&&js.errors.length===0,JSON.stringify(js));
    check('120 秒阶段后台 Canvas 2D/WebGL 持续工作',canv.frames>1000&&canv.webgl===true,JSON.stringify(canv));
    check('120 秒阶段后台游戏循环持续工作',game.frames>1000&&game.moves>1000,JSON.stringify(game));
    check('前台窗口持续可见，后台窗口不夺取焦点',report.samples.length>=10&&report.samples.every(x=>x.fgVisible)&&names.every(n=>!wins[n].isFocused()),JSON.stringify({samples:report.samples.length,focusedSamples:report.samples.filter(x=>x.fgFocused).length,hiddenFocused:names.filter(n=>wins[n].isFocused())}));
    check('后台六个页面始终存活（关闭重建的 download 除外）',names.filter(n=>n!=='download').every(n=>!wins[n].isDestroyed()&&!wins[n].webContents.isDestroyed()),'checked');
    report.completedAt=new Date().toISOString();report.summary={pass,fail,avgCpu:report.samples.reduce((s,x)=>s+x.proc.cpu,0)/Math.max(1,report.samples.length),peakCpu:Math.max(0,...report.samples.map(x=>x.proc.cpu)),avgRssMB:report.samples.reduce((s,x)=>s+x.proc.rssMB,0)/Math.max(1,report.samples.length),peakRssMB:Math.max(0,...report.samples.map(x=>x.proc.rssMB)),avgRenderers:report.samples.reduce((s,x)=>s+x.proc.renderers,0)/Math.max(1,report.samples.length)};
    const reportPath=path.join(tmp,'report.json');fs.writeFileSync(reportPath,JSON.stringify(report,null,2));
    console.log('REPORT_PATH '+reportPath);console.log('SUMMARY '+JSON.stringify(report.summary));console.log('FAILURES '+JSON.stringify(failures));
    process.exitCode=fail?1:0;
  } finally {
    for(const w of Object.values(wins))if(w&&!w.isDestroyed())try{w.destroy()}catch{}
    if(fg&&!fg.isDestroyed())try{fg.destroy()}catch{}
    try{fixture.wss.close()}catch{}try{fixture.server.close()}catch{}
    app.quit();
  }
}
app.whenReady().then(main).catch(e=>{console.error('FATAL '+(e.stack||e));app.quit();});
