'use strict';
const {windowEnv}=require('./_window_mode.cjs');
const harness=require('./_harness.cjs');
const guard=require('./_spawn_guard.cjs');
const {Browser}=require('../tools/browser.cjs');
const http=require('node:http'),os=require('node:os'),fs=require('node:fs'),path=require('node:path');
const {spawn,execFileSync}=require('node:child_process');
const PORT=Number(process.env.AI_BROWSER_PORT)||9466,PHASE=Number(process.env.A_RAF_PHASE_MS)||30000;
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),unwrap=r=>r&&r.result!==undefined?r.result:r;
const STATIC="<!doctype html><title>Static foreground</title><div>static foreground, timer only</div><script>window.__ticks=0;setInterval(()=>window.__ticks++,50)</script>";
const CANVAS="<!doctype html><title>Canvas foreground</title><canvas id=c width=640 height=360></canvas><script>window.__frames=0;const c=document.querySelector('canvas'),x=c.getContext('2d');function f(t){window.__frames++;x.fillStyle='#15202b';x.fillRect(0,0,640,360);for(let i=0;i<80;i++){x.fillStyle='hsl('+((i*17+window.__frames)%360)+',70%,55%)';x.fillRect((i*47+window.__frames)%640,(i*31+Math.sin(t/200+i)*100+120)%360,12,12)}requestAnimationFrame(f)}requestAnimationFrame(f)</script>";
const GAME="<!doctype html><title>Background game</title><canvas id=g width=640 height=360></canvas><script>window.__frames=0;window.__moves=0;const c=document.querySelector('canvas'),x=c.getContext('2d');let px=20,dx=2;function f(t){window.__frames++;px+=dx;if(px<0||px>620)dx=-dx;x.fillStyle='#101820';x.fillRect(0,0,640,360);x.fillStyle='#4ce0a3';x.fillRect(px,160,20,20);window.__moves++;requestAnimationFrame(f)}requestAnimationFrame(f)</script>";
function startServer(){
 const pages={'/static':STATIC,'/canvas':CANVAS,'/game':GAME};
 const server=http.createServer((req,res)=>{const p=new URL(req.url,'http://127.0.0.1').pathname,b=pages[p];res.writeHead(b?200:404,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});res.end(b||'not found')});
 return new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve(server)));
}
function focusWindow(pid){
 execFileSync('/usr/bin/osascript',['-e','tell application "System Events" to set frontmost of (first process whose unix id is '+pid+') to true','-e','delay 0.2','-e','tell application "System Events" to tell (first process whose unix id is '+pid+') to perform action "AXRaise" of window 1'],{stdio:'pipe'});
}
async function main(){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'bface-a-raf-phase-'));let server,child,b;
 const report={startedAt:new Date().toISOString(),phaseMs:PHASE,samples:[],phases:{}};
 try{
  server=await startServer();if(!(await harness.waitPortFree(PORT,15000)))throw Error('WS port busy '+PORT);
  const env={...process.env,...windowEnv('focus'),AI_BROWSER_PORT:String(PORT),AI_BROWSER_WATCHDOG:'0',AI_BROWSER_USER_DATA:path.join(tmp,'profile'),AI_BROWSER_START_HIDDEN:'0',AI_BROWSER_LAUNCHED_BY_AGENT:'1'};
  delete env.ELECTRON_RUN_AS_NODE;delete env.NODE_OPTIONS;
  child=spawn(require('electron'),['.'],{cwd:path.resolve(__dirname,'..'),stdio:'ignore',detached:true,env});guard.track(child);
  await harness.waitPortOpen(PORT,30000);b=new Browser(PORT);await b.ready();
  const tabs={};const port=server.address().port,urls={static:'http://static.localhost:'+port+'/static',canvas:'http://canvas.localhost:'+port+'/canvas',game:'http://game.localhost:'+port+'/game'};
  async function ev(tab,js){const r=await b.call('ui.evaluate',{tab,js},15000);if(r.error)throw Error(r.error.message);return r.result&&r.result.value;}
  async function newTab(name,url,show){const r=unwrap(await b.call('ui.new_tab',{url,show:!!show}));if(!r||!r.tab)throw Error('new tab failed '+name);tabs[name]=r.tab;const until=Date.now()+20000;let ok=false;while(Date.now()<until){try{const x=await ev(r.tab,'({ready:document.readyState,href:location.href})');if(x.ready==='complete'&&x.href===url){ok=true;break}}catch{}await sleep(100)}if(!ok)throw Error('load timeout '+name);return r.tab;}
  await b.call('ui.window',{visible:true,focus:true});await newTab('static',urls.static,true);await newTab('canvas',urls.canvas,false);await newTab('game',urls.game,false);
  for(const n of ['static','canvas','game'])unwrap(await b.call('ui.screenshot',{tab:tabs[n]}));
  focusWindow(child.pid);await sleep(300);
  const win=unwrap(await b.call('ui.window',{}));report.window=win;
  async function measure(name,duration){
    const start=Date.now(),first={static:await ev(tabs.static,'window.__ticks'),canvas:await ev(tabs.canvas,'window.__frames'),game:await ev(tabs.game,'window.__frames')};
    const rows=[];let next=start;
    while(Date.now()-start<duration){
      if(Date.now()>=next){let w=unwrap(await b.call('ui.window',{}));if(!w.focused){focusWindow(child.pid);await sleep(150);w=unwrap(await b.call('ui.window',{}));}
        const row={atMs:Date.now()-start,windowFocused:w.focused,staticTicks:await ev(tabs.static,'window.__ticks'),canvasFrames:await ev(tabs.canvas,'window.__frames'),gameFrames:await ev(tabs.game,'window.__frames')};rows.push(row);console.log('SAMPLE '+name+' '+JSON.stringify(row));next=Date.now()+5000;}
      await sleep(100);
    }
    const last={static:await ev(tabs.static,'window.__ticks'),canvas:await ev(tabs.canvas,'window.__frames'),game:await ev(tabs.game,'window.__frames')};
    const delta={static:last.static-first.static,canvas:last.canvas-first.canvas,game:last.game-first.game};
    report.phases[name]={first,last,delta,fps:{canvas:delta.canvas/(duration/1000),game:delta.game/(duration/1000),timerHz:delta.static/(duration/1000)},rows};
    console.log('PHASE '+name+' '+JSON.stringify(report.phases[name]));
  }
  let r=unwrap(await b.call('ui.set_active_tab',{tab:tabs.static}));focusWindow(child.pid);report.staticSwitchOk=!!(r&&r.ok);
  await measure('static-foreground',PHASE);
  r=unwrap(await b.call('ui.set_active_tab',{tab:tabs.canvas}));focusWindow(child.pid);report.canvasSwitchOk=!!(r&&r.ok);
  await measure('canvas-foreground',PHASE);
  report.completedAt=new Date().toISOString();
  const out=path.join(tmp,'report.json');fs.writeFileSync(out,JSON.stringify(report,null,2));console.log('REPORT_PATH '+out);console.log('SUMMARY '+JSON.stringify({window:report.window,staticSwitchOk:report.staticSwitchOk,canvasSwitchOk:report.canvasSwitchOk,staticFps:report.phases['static-foreground'].fps,canvasFps:report.phases['canvas-foreground'].fps}));
 }finally{if(b)try{b.close()}catch{}if(child)guard.killChild(child);if(server)try{server.close()}catch{}}
}
main().catch(e=>{console.error('FATAL '+(e.stack||e));process.exitCode=1;});
