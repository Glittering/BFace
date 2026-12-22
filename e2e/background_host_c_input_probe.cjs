'use strict';
const {app,BrowserWindow}=require('electron');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function main(){
 let fg,bg;
 try{
  await app.whenReady();
  fg=new BrowserWindow({show:true,width:800,height:600});
  bg=new BrowserWindow({show:false,width:640,height:420,webPreferences:{backgroundThrottling:false}});
  bg.webContents.setBackgroundThrottling(false);
  const html='<!doctype html><canvas width="640" height="360"></canvas><button id="b" style="width:120px;height:40px">CLICK</button><script>window.c=0;window.m=0;window.k=0;document.querySelector("#b").onclick=()=>window.c++;addEventListener("mousedown",()=>window.m++);addEventListener("keydown",()=>window.k++);</script>';
  await Promise.all([fg.loadURL('data:text/html,'+encodeURIComponent('<h1>foreground</h1>')),bg.loadURL('data:text/html,'+encodeURIComponent(html))]);
  await sleep(300);
  const before=await bg.webContents.executeJavaScript('({w:innerWidth,h:innerHeight,rect:(()=>{let r=document.querySelector("#b").getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height}})(),el:document.elementFromPoint(30,380)?.tagName})');
  for(const y of [370,380]){bg.webContents.sendInputEvent({type:'mouseDown',x:30,y,button:'left',clickCount:1});bg.webContents.sendInputEvent({type:'mouseUp',x:30,y,button:'left',clickCount:1});await sleep(50);}
  bg.webContents.sendInputEvent({type:'keyDown',keyCode:'A'});bg.webContents.sendInputEvent({type:'keyUp',keyCode:'A'});
  await sleep(100);
  const native=await bg.webContents.executeJavaScript('({c:window.c,m:window.m,k:window.k})');
  let cdp=null;
  try{bg.webContents.debugger.attach('1.3');await bg.webContents.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mouseMoved',x:30,y:380});await bg.webContents.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mousePressed',x:30,y:380,button:'left',clickCount:1});await bg.webContents.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mouseReleased',x:30,y:380,button:'left',clickCount:1});await bg.webContents.debugger.detach();await sleep(100);cdp=await bg.webContents.executeJavaScript('({c:window.c,m:window.m,k:window.k})')}catch(e){cdp={error:e.message};}
  console.log('INPUT_RESULT '+JSON.stringify({before,native,cdp,focused:bg.isFocused(),visible:bg.isVisible()}));
 }finally{for(const w of [bg,fg])if(w&&!w.isDestroyed())w.destroy();app.quit();}
}
app.whenReady().then(main).catch(e=>{console.error(e.stack||e);app.quit()});
