'use strict';
// Standalone Electron host probe for D: one visible BrowserWindow + independent hidden Offscreen BrowserWindows.
const {app,BrowserWindow}=require('electron');
const http=require('node:http'),os=require('node:os'),fs=require('node:fs'),path=require('node:path');
const PHASE=Number(process.env.D_RAF_PHASE_MS)||30000;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const STATIC="<!doctype html><title>Static foreground</title><div>static foreground, timer only</div><script>window.__ticks=0;setInterval(()=>window.__ticks++,50)</script>";
const CANVAS="<!doctype html><title>Canvas foreground</title><canvas id=c width=640 height=360></canvas><script>window.__frames=0;const c=document.querySelector('canvas'),x=c.getContext('2d');function f(t){window.__frames++;x.fillStyle='#15202b';x.fillRect(0,0,640,360);for(let i=0;i<80;i++){x.fillStyle='hsl('+((i*17+window.__frames)%360)+',70%,55%)';x.fillRect((i*47+window.__frames)%640,(i*31+Math.sin(t/200+i)*100+120)%360,12,12)}requestAnimationFrame(f)}requestAnimationFrame(f)</script>";
const GAME="<!doctype html><title>Background game</title><canvas id=g width=640 height=360></canvas><script>window.__frames=0;window.__moves=0;const c=document.querySelector('canvas'),x=c.getContext('2d');let px=20,dx=2;function f(t){window.__frames++;px+=dx;if(px<0||px>620)dx=-dx;x.fillStyle='#101820';x.fillRect(0,0,640,360);x.fillStyle='#4ce0a3';x.fillRect(px,160,20,20);window.__moves++;requestAnimationFrame(f)}requestAnimationFrame(f)</script>";
function startServer(){const pages={'/static':STATIC,'/canvas':CANVAS,'/game':GAME};const s=http.createServer((req,res)=>{const p=new URL(req.url,'http://127.0.0.1').pathname,b=pages[p];res.writeHead(b?200:404,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});res.end(b||'not found')});return new Promise(resolve=>s.listen(0,'127.0.0.1',()=>resolve(s)));}
function focusWindow(win){app.focus({steal:true});win.focus();}
async function main(){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'bface-d-raf-phase-'));let server,fg,hiddenCanvas,hiddenGame;
 const report={startedAt:new Date().toISOString(),phaseMs:PHASE,phases:{},paint:{}};
 try{
  server=await startServer();const port=server.address().port;
  const urls={static:'http://static.localhost:'+port+'/static',canvas:'http://canvas.localhost:'+port+'/canvas',game:'http://game.localhost:'+port+'/game'};
  await app.whenReady();
  fg=new BrowserWindow({width:1280,height:800,show:true,webPreferences:{backgroundThrottling:false}});
  hiddenCanvas=new BrowserWindow({width:640,height:360,show:false,webPreferences:{offscreen:{useSharedTexture:false},backgroundThrottling:false}});
  hiddenGame=new BrowserWindow({width:640,height:360,show:false,webPreferences:{offscreen:{useSharedTexture:false},backgroundThrottling:false}});
  const paint={canvas:0,game:0};
  hiddenCanvas.webContents.on('paint',()=>paint.canvas++);
  hiddenGame.webContents.on('paint',()=>paint.game++);
  for(const w of [fg,hiddenCanvas,hiddenGame])w.webContents.setBackgroundThrottling(false);
  hiddenCanvas.webContents.setFrameRate(30);hiddenGame.webContents.setFrameRate(30);
  await Promise.all([fg.loadURL(urls.static),hiddenCanvas.loadURL(urls.canvas),hiddenGame.loadURL(urls.game)]);
  await sleep(1000);
  const captures={};for(const [name,w] of [['canvas',hiddenCanvas],['game',hiddenGame]]){try{const img=await w.webContents.capturePage();captures[name]={ok:!img.isEmpty(),size:img.getSize()};}catch(e){captures[name]={error:String(e.message||e)};}}
  fg.show();focusWindow(fg);await sleep(300);
  report.captures=captures;report.window={visible:fg.isVisible(),focused:fg.isFocused()};
  async function read(w,js){return w.webContents.executeJavaScript(js,true);}
  async function measure(name,duration){
   const first={fgTicks:await read(fg,'window.__ticks||0'),canvasFrames:await read(hiddenCanvas,'window.__frames||0'),gameFrames:await read(hiddenGame,'window.__frames||0'),canvasPaint:paint.canvas,gamePaint:paint.game};
   const rows=[],start=Date.now();let next=start;
   while(Date.now()-start<duration){if(Date.now()>=next){if(!fg.isFocused()){focusWindow(fg);await sleep(150);}const row={atMs:Date.now()-start,windowFocused:fg.isFocused(),fgTicks:await read(fg,'window.__ticks||0'),canvasFrames:await read(hiddenCanvas,'window.__frames||0'),gameFrames:await read(hiddenGame,'window.__frames||0'),canvasPaint:paint.canvas,gamePaint:paint.game,canvasVisibility:await read(hiddenCanvas,'document.visibilityState'),gameVisibility:await read(hiddenGame,'document.visibilityState')};rows.push(row);console.log('SAMPLE '+name+' '+JSON.stringify(row));next=Date.now()+5000;}await sleep(100);}
   const last={fgTicks:await read(fg,'window.__ticks||0'),canvasFrames:await read(hiddenCanvas,'window.__frames||0'),gameFrames:await read(hiddenGame,'window.__frames||0'),canvasPaint:paint.canvas,gamePaint:paint.game};
   const delta={fgTicks:last.fgTicks-first.fgTicks,canvasFrames:last.canvasFrames-first.canvasFrames,gameFrames:last.gameFrames-first.gameFrames,canvasPaint:last.canvasPaint-first.canvasPaint,gamePaint:last.gamePaint-first.gamePaint};
   report.phases[name]={first,last,delta,fps:{canvas:delta.canvasFrames/(duration/1000),game:delta.gameFrames/(duration/1000),canvasPaint:delta.canvasPaint/(duration/1000),gamePaint:delta.gamePaint/(duration/1000),timerHz:delta.fgTicks/(duration/1000)},rows};
   console.log('PHASE '+name+' '+JSON.stringify(report.phases[name]));
  }
  await measure('static-foreground',PHASE);
  await fg.loadURL(urls.canvas);await sleep(500);focusWindow(fg);await measure('canvas-foreground',PHASE);
  report.completedAt=new Date().toISOString();report.paint=paint;const out=path.join(tmp,'report.json');fs.writeFileSync(out,JSON.stringify(report,null,2));
  console.log('REPORT_PATH '+out);console.log('SUMMARY '+JSON.stringify({captures,paint,staticFps:report.phases['static-foreground'].fps,canvasFps:report.phases['canvas-foreground'].fps}));
 }finally{
  for(const w of [hiddenCanvas,hiddenGame,fg])if(w&&!w.isDestroyed())try{w.destroy()}catch{}
  if(server)try{server.close()}catch{}
  app.quit();
 }
}
app.whenReady().then(main).catch(e=>{console.error('FATAL '+(e.stack||e));app.quit();});
