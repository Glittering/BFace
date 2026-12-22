'use strict';
const { app, BrowserWindow, WebContentsView } = require('electron');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const MODE = process.env.AGENT_RENDER_MODE || 'hidden';
const SIZE = process.env.AGENT_RENDER_SIZE || 'full';
const CONTENT = process.env.AGENT_RENDER_CONTENT || '640';
const contentDims = CONTENT === '320' ? {width:320,height:180} : {width:640,height:360};
const DURATION = Number(process.env.AGENT_RENDER_DURATION_MS || 15000);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = (type, data={}) => console.log('AGENT_RENDER ' + type + ' ' + JSON.stringify(data));
const dims = SIZE === '320' ? {width:320,height:180} : SIZE === '640' ? {width:640,height:360} : {width:1000,height:760};
let server, win, views=[], previousFrontmostPid=null, profile, mediaFile;

function frontmostPid() {
  try { return Number(execFileSync('osascript',['-e','tell application "System Events" to get unix id of first process whose frontmost is true'],{encoding:'utf8'}).trim()) || null; } catch { return null; }
}
function restoreFrontmost() {
  if (!previousFrontmostPid) return;
  try { execFileSync('osascript',['-e','tell application "System Events" to set frontmost of (first process whose unix id is '+previousFrontmostPid+') to true'],{stdio:'ignore'}); } catch {}
}
function processSample() {
  let rows=[];
  try {
    rows=execFileSync('ps',['-axo','pid=, %cpu=, rss=, command='],{encoding:'utf8'}).trim().split('\n').map(s=>{
      const m=s.trim().match(/^(\d+)\s+([\d.]+)\s+(\d+)\s+(.+)$/);
      return m?{pid:+m[1],cpu:+m[2],rss:+m[3],cmd:m[4]}:null;
    }).filter(x=>x&&x.cmd.includes(profile));
  } catch {}
  return {processCount:rows.length,rendererCount:rows.filter(x=>/--type=renderer/.test(x.cmd)).length,gpuCount:rows.filter(x=>/--type=gpu-process/.test(x.cmd)).length,cpu:+rows.reduce((s,x)=>s+x.cpu,0).toFixed(1),rssMB:+(rows.reduce((s,x)=>s+x.rss,0)/1024).toFixed(1)};
}
function makeMedia() {
  mediaFile=path.join(os.tmpdir(),'bface-agent-render-'+process.pid+'.mp4');
  execFileSync('/opt/homebrew/bin/ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=size='+contentDims.width+'x'+contentDims.height+':rate=30','-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-t','12','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-movflags','+faststart','-y',mediaFile],{stdio:'pipe'});
}
async function startServer() {
  server=http.createServer((req,res)=>{
    const u=new URL(req.url,'http://127.0.0.1');
    if(u.pathname==='/media.mp4'){
      const size=fs.statSync(mediaFile).size, range=req.headers.range;
      if(range){const m=/bytes=(\d+)-(\d*)/.exec(range),start=Number(m?.[1]||0),end=Math.min(Number(m?.[2]||size-1),size-1);res.writeHead(206,{'content-type':'video/mp4','accept-ranges':'bytes','content-range':'bytes '+start+'-'+end+'/'+size,'content-length':end-start+1});return fs.createReadStream(mediaFile,{start,end}).pipe(res);}
      res.writeHead(200,{'content-type':'video/mp4','accept-ranges':'bytes','content-length':size});return fs.createReadStream(mediaFile).pipe(res);
    }
    let body='not found';
    if(u.pathname==='/static') body='<div style="font:32px sans-serif;color:#123">USER FOREGROUND PAGE</div>';
    if(u.pathname==='/canvas') body='<canvas id="c" width="'+contentDims.width+'" height="'+contentDims.height+'"></canvas><script>window.m={raf:0};const c=document.querySelector("canvas"),x=c.getContext("2d"),w=c.width,h=c.height;function f(t){m.raf++;x.fillStyle="#17283d";x.fillRect(0,0,w,h);x.fillStyle="hsl("+Math.floor(t/8%360)+",90%,60%)";x.fillRect(t%Math.max(1,w-40),Math.floor(h/2),40,40);requestAnimationFrame(f)}requestAnimationFrame(f)</script>';
    if(u.pathname==='/video') body='<video id="v" autoplay muted loop playsinline width="'+contentDims.width+'" height="'+contentDims.height+'" src="/media.mp4"></video><script>window.m={frames:0};const v=document.querySelector("video");function cb(){m.frames++;v.requestVideoFrameCallback(cb)}v.requestVideoFrameCallback(cb);v.play().catch(e=>m.error=String(e))</script>';
    res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});res.end('<!doctype html><meta charset="utf-8"><style>html,body{margin:0;width:100%;height:100%;background:#fff}</style>'+body);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
}
async function pageState(v) {
  return v.webContents.executeJavaScript('({visibility:document.visibilityState,ready:document.readyState,raf:window.m?.raf??null,videoFrames:window.m?.frames??null,videoTime:document.querySelector("video")?.currentTime??null,videoPaused:document.querySelector("video")?.paused??null,videoWidth:document.querySelector("video")?.videoWidth??null,videoHeight:document.querySelector("video")?.videoHeight??null,viewport:[innerWidth,innerHeight,devicePixelRatio,visualViewport?.width,visualViewport?.height],canvasSize:[document.querySelector("canvas")?.width??null,document.querySelector("canvas")?.height??null]})');
}
function applyLayout(activeIndex=0) {
  const active=views[activeIndex];
  for(let i=0;i<views.length;i++){
    const v=views[i];
    if(i===activeIndex){v.view.setVisible(true);v.view.setBounds({x:0,y:0,width:1000,height:760});}
    else if(MODE==='hidden'){v.view.setVisible(false);v.view.setBounds({x:0,y:0,width:dims.width,height:dims.height});}
    else if(MODE==='offscreen'){v.view.setVisible(true);v.view.setBounds({x:-1200,y:-900,width:dims.width,height:dims.height});}
    else {v.view.setVisible(true);v.view.setBounds({x:0,y:0,width:dims.width,height:dims.height});}
  }
  for(const v of views)if(v!==active)win.contentView.addChildView(v.view);
  win.contentView.addChildView(active.view);
}
async function shot(v) {
  try { const image=await v.webContents.capturePage(), png=image.toPNG(); return {bytes:png.length,size:image.getSize(),hash:crypto.createHash('sha256').update(png).digest('hex').slice(0,16)}; }
  catch(e) { return {error:String(e.message||e)}; }
}
async function main() {
  profile=fs.mkdtempSync(path.join(os.tmpdir(),'bface-agent-render-profile-'));
  app.setPath('userData',profile);app.setPath('sessionData',path.join(profile,'sessionData'));fs.mkdirSync(path.join(profile,'sessionData','Shared Dictionary','cache'),{recursive:true});fs.mkdirSync(path.join(profile,'sessionData','Cache','Cache_Data'),{recursive:true});app.commandLine.appendSwitch('user-data-dir',profile);
  previousFrontmostPid=frontmostPid();
  makeMedia();await startServer();
  const port=server.address().port;
  win=new BrowserWindow({width:1000,height:760,show:false,webPreferences:{backgroundThrottling:false}});
  win.show();win.focus();
  const routes=['/static','/canvas','/video'];
  for(let i=0;i<routes.length;i++){
    const view=new WebContentsView({webPreferences:{backgroundThrottling:false,contextIsolation:true,nodeIntegration:false}});
    view.setBounds({x:0,y:0,width:1000,height:760});win.contentView.addChildView(view);
    await view.webContents.loadURL('http://127.0.0.1:'+port+routes[i]);
    views.push({id:['foreground','canvas','video'][i],view});
  }
  try{execFileSync('osascript',['-e','tell application "System Events" to set frontmost of (first process whose unix id is '+process.pid+') to true'],{stdio:'ignore'});}catch{}
  applyLayout(0);await sleep(1500);
  const beforeFocus=win.isFocused(),fgBefore=await shot(views[0].view);
  const canvasBefore=await pageState(views[1].view),videoBefore=await pageState(views[2].view);
  const samples=[];let previousShotHash=null,shotChanges=0,shotCount=0;
  const start=Date.now();
  while(Date.now()-start<DURATION){
    await sleep(2500);
    const canvas=await pageState(views[1].view),video=await pageState(views[2].view);
    const cs=await shot(views[1].view),vs=await shot(views[2].view);
    if(vs.hash!==previousShotHash)shotChanges++;previousShotHash=vs.hash;shotCount++;
    const sample={elapsedMs:Date.now()-start,canvasRaf:canvas.raf,videoFrames:video.videoFrames,videoTime:video.videoTime,videoPaused:video.videoPaused,videoSize:[video.videoWidth,video.videoHeight],canvasShot:cs,videoShot:vs,focus:win.isFocused(),...processSample()};
    samples.push(sample);log('SAMPLE',sample);
  }
  const canvasAfter=await pageState(views[1].view),videoAfter=await pageState(views[2].view);
  const canvasShot=await shot(views[1].view),videoShot=await shot(views[2].view);
  await views[1].view.webContents.executeJavaScript('document.body.insertAdjacentHTML("beforeend","<input id=agent-input>");document.querySelector("#agent-input").focus()');
  views[1].view.webContents.debugger.attach('1.3');await views[1].view.webContents.debugger.sendCommand('Input.insertText',{text:'z'});
  const inputValue=await views[1].view.webContents.executeJavaScript('document.querySelector("#agent-input").value');
  const fgAfter=await shot(views[0].view),focusAfter=win.isFocused();
  const cpu=samples.map(x=>x.cpu),rss=samples.map(x=>x.rssMB);
  const result={mode:MODE,size:SIZE,content:CONTENT,contentDims,bounds:dims,durationMs:DURATION,
    before:{focus:beforeFocus,foregroundShot:fgBefore,canvas:canvasBefore,video:videoBefore},
    after:{focus:focusAfter,foregroundShot:fgAfter,canvas:canvasAfter,video:videoAfter,canvasShot,videoShot,inputOk:inputValue==='z',inputValue},
    videoFrameCallbackDelta:(videoAfter.videoFrames||0)-(videoBefore.videoFrames||0),
    videoTimeDelta:+((videoAfter.videoTime||0)-(videoBefore.videoTime||0)).toFixed(3),
    canvasRafDelta:(canvasAfter.raf||0)-(canvasBefore.raf||0),
    videoScreenshotHashChanges:shotChanges,videoScreenshotCount:shotCount,
    samples,resources:{cpuAvg:+(cpu.reduce((a,b)=>a+b,0)/Math.max(1,cpu.length)).toFixed(1),cpuMax:Math.max(0,...cpu),rssAvgMB:+(rss.reduce((a,b)=>a+b,0)/Math.max(1,rss.length)).toFixed(1)},
    foregroundUnchanged:fgBefore.hash===fgAfter.hash,focusUnchanged:beforeFocus===focusAfter};
  log('RESULT',result);
  const outDir=path.resolve(__dirname,'../.planning/2026-12-22-background-page-host-evaluation/evidence/A-agent-visual');
  fs.mkdirSync(outDir,{recursive:true});
  const file=path.join(outDir,MODE+'-'+SIZE+'-'+Date.now()+'.json');fs.writeFileSync(file,JSON.stringify(result,null,2));log('REPORT_PATH',{file});
  const failures=[];if(inputValue!=='z')failures.push('target input not delivered');if(!fgBefore.bytes||!fgAfter.bytes)failures.push('foreground screenshot empty');if(!canvasShot.bytes)failures.push('target canvas screenshot unavailable');if(beforeFocus!==focusAfter)failures.push('test window focus changed');
  log('CHECKS',{pass:failures.length===0,failures});
  for(const v of views)try{v.view.webContents.close()}catch{}win.destroy();server.close();restoreFrontmost();try{fs.unlinkSync(mediaFile)}catch{}app.quit();if(failures.length)process.exitCode=1;
}
app.whenReady().then(()=>main()).catch(e=>{log('FATAL',{error:e.stack||String(e)});try{server?.close()}catch{}try{win?.destroy()}catch{}restoreFrontmost();app.exit(1)});
