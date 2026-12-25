// 独立复现实例：与用户 profile 彻底隔离（/tmp/bf-repro/profile，9351 端口）。
const {spawn}=require('child_process');const path=require('path'),fs=require('fs');
const ROOT=path.resolve(__dirname,'../..');
const env={...process.env,AI_BROWSER_PORT:'9351',AI_BROWSER_USER_DATA:'/tmp/bf-repro/profile',
  AI_BROWSER_START_HIDDEN:'0',AI_BROWSER_LAUNCHED_BY_AGENT:'1',AI_BROWSER_WATCHDOG:'0'};
delete env.ELECTRON_RUN_AS_NODE;
const out=fs.openSync('/tmp/bf-repro/app.log','a');
const child=spawn(require(path.join(ROOT,'node_modules/electron')),['.'],{cwd:ROOT,env,detached:true,stdio:['ignore',out,out]});
fs.writeFileSync('/tmp/bf-repro/app.pid',String(child.pid));
console.log('spawned',child.pid);
