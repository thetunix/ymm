'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),http=require('node:http');
const {launchChromium}=require('./helpers/browser.cjs');
const server=http.createServer((req,res)=>{
  const name={'/backup.js':'device-backup.js','/local.js':'local-audio.js'}[req.url];
  res.setHeader('content-type',name?'text/javascript':'text/html');
  res.end(name?fs.readFileSync(path.join(__dirname,'../public/js',name)):'<script src="/backup.js"></script><script src="/local.js"></script>');
});
(async()=>{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
  try{
    browser=await launchChromium();const page=await browser.newPage();await page.goto('http://127.0.0.1:'+server.address().port);
    const result=await page.evaluate(async()=>{
      const local=window.ymmLocalAudio, zip=window.ymmDeviceBackup;
      async function archive(rows){
        const tracks=[],covers=[],entries=[];
        for(const [trackId,version] of rows){
          tracks.push({trackId,archivePath:'audio/'+trackId+'.wav'});
          covers.push({trackId,archivePath:'covers/'+trackId+'.png'});
          entries.push({name:tracks.at(-1).archivePath,blob:new Blob([version])},{name:covers.at(-1).archivePath,blob:new Blob([version+'-cover'])});
        }
        return zip.write([{name:'manifest.json',blob:new Blob([JSON.stringify({type:'ymm-backup',tracks,covers})])},...entries]);
      }
      function keys(){
        return new Promise((resolve,reject)=>{
          const open=indexedDB.open('ymm-device-audio');open.onerror=()=>reject(open.error);
          open.onsuccess=()=>{const db=open.result,req=db.transaction('backupFiles').objectStore('backupFiles').getAllKeys();req.onsuccess=()=>{db.close();resolve(req.result);};req.onerror=()=>reject(req.error);};
        });
      }
      const second=await archive([['42','UPDATED']]);
      await local.init('other');await local.importBackup(second);
      await local.init('test');await local.importBackup(await archive([['42','old'],['43','untouched']]));
      // Save an unrelated change *after* the snapshot/UI progress starts but before committing replacement metadata.
      const orig=zip.open;let resume,entered;
      const gate=new Promise(r=>resume=r),waiting=new Promise(r=>entered=r);
      const old=window.ymmDeviceBackup;
      window.ymmDeviceBackup={...old,open:async file=>{
        const opened=await orig(file);
        return {...opened,read:async(...args)=>{entered();await gate;return opened.read(...args);}};
      }};
      const run=local.importBackup(second);await waiting;
      await local.setRename('77','Keep this edit');resume();await run;window.ymmDeviceBackup=old;
      await local.importBackup(second);
      const after=await keys();
      const names=await Promise.all(['42','43'].map(async id=>[await(await fetch(await local.resolve(id))).text(),await(await fetch(local.decorate({id,durationMs:1}).cover)).text()]));
      return {files:after.filter(k=>k.startsWith('test:')).length,foreign:after.filter(k=>k.startsWith('other:')).length,names,title:local.decorate({id:'77',durationMs:1}).title};
    });
    console.log(JSON.stringify(result));
    assert.deepEqual(result,{files:4,foreign:2,names:[['UPDATED','UPDATED-cover'],['untouched','untouched-cover']],title:'Keep this edit'});
    // Actual app controls: «Замены» → «Импорт бэкапа» → select a ZIP twice.
    const app=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
    const root=path.join(__dirname,'../public'),origin='http://127.0.0.1:19042';
    await app.addInitScript(()=>{window.ymmIOS={};});
    await app.route('**/*',async r=>{
      const u=new URL(r.request().url()),p=u.pathname;
      if(u.origin!==origin||r.request().resourceType()==='media')return r.abort();
      if(p.startsWith('/api/'))return r.fulfill({json:{ok:true,...(p==='/api/me'?{me:{uid:'owner-fixture',name:'Fixture'},stats:{}}:{items:[],ids:[],blocks:[],counts:{}})}});
      const f=path.join(root,p==='/'?'app.html':p);
      return r.fulfill(fs.existsSync(f)&&fs.statSync(f).isFile()?{path:f}:{status:404});
    });
    const {zipWrite}=require('../src/zip');
    await app.goto(origin);await app.locator('.startup-splash').waitFor({state:'detached'});
    await app.locator('#nav [data-v="mytracks"]').click();
    for(const text of ['ONE','TWO']){
      const manifest={type:'ymm-backup',renames:{42:'Import '+text},tracks:[{trackId:'42',archivePath:'audio/42.wav'}]};
      const packed=zipWrite([{name:'manifest.json',data:JSON.stringify(manifest)},{name:'audio/42.wav',data:text}]);
      const picker=app.waitForEvent('filechooser');await app.locator('.mtbtn').filter({hasText:'Импорт бэкапа'}).click();
      await (await picker).setFiles({name:'sample.zip',mimeType:'application/zip',buffer:packed});
      await app.waitForFunction(t=>document.querySelector('#fileImp').value===''&&window.ymmLocalAudio?.list().some(row=>row.title==='Import '+t),text);
    }
    const imported=await app.evaluate(async()=>await(await fetch(await window.ymmLocalAudio.resolve('42'))).text());
    assert.equal(imported,'TWO');console.log('Real replacements screen: selected two ZIP files via the import button and verified the final bytes');
  }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
})().catch(err=>{console.error(err);process.exitCode=1;});
