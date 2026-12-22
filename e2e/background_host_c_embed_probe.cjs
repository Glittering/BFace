'use strict';
const {app,BrowserWindow,WebContentsView}=require('electron');
async function main(){let a,b;try{await app.whenReady();a=new BrowserWindow({show:true});b=new BrowserWindow({show:false});let result={webContentsViewAvailable:typeof WebContentsView==='function'};try{const v=new WebContentsView({webContents:b.webContents});a.contentView.addChildView(v);result.embed='success';result.view=v;}catch(e){result.embed='failed';result.error=e.message;}console.log('C_EMBED_RESULT '+JSON.stringify({webContentsViewAvailable:result.webContentsViewAvailable,embed:result.embed,error:result.error}));}finally{if(b&&!b.isDestroyed())b.destroy();if(a&&!a.isDestroyed())a.destroy();app.quit();}}
app.whenReady().then(main).catch(e=>{console.error(e.stack||e);app.quit()});
