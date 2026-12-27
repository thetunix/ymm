'use strict';
// Browser UX exercises the actual track menu and My Tracks export controls.
// The OS bridge is stubbed here; on-disk atomic writes are independently tested in Rust.
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const {launchChromium}=require('./helpers/browser.cjs'),{unzip}=require('../src/zip');
(async()=>{
 const browser=await launchChromium(),page=await browser.newPage({viewport:{width:1250,height:850}}),blocked=[];
 const pub=path.resolve(__dirname,'../public'),official={id:'123',title:'Тест',artist:'Автор',album:'Альбом',albumId:'45',durationMs:1000,artistId:'59'},other={...official,id:'997'};
 try{
  await page.addInitScript(()=>{
    window.jobs={id:0,opened:0,canceled:0,begun:[],sizes:[],chunks:[],mode:'ok',saved:null};
    const j=window.jobs;
    window.ymmDesktop={isTauri:true,beginExport:async(kind,stem,ext)=>{j.begun.push({kind,stem,ext});j.sizes=[];j.chunks=[];if(j.mode==='dismiss')return null;return {id:++j.id};},
      writeExport:async(id,offset,b)=>{if(j.mode==='slow')await new Promise(r=>setTimeout(r,150));if(j.mode==='fail')throw Error('Нет места');if(j.mode==='badAck')return 1234567;
        if(b.byteLength>256*1024||offset!==j.sizes.reduce((a,b)=>a+b,0))throw Error('Bad chunks');j.sizes.push(b.byteLength);j.chunks.push(new Uint8Array(b));return offset+b.byteLength;},
      finishExport:async(id,size)=>{const saved=new Blob(j.chunks);if(saved.size!==size)throw Error('Bad size');j.saved=Array.from(new Uint8Array(await saved.arrayBuffer()));return{path:'C:\\Fixture\\Saved.'+j.begun.at(-1).ext};},
      cancelExport:async()=>{j.canceled++;},revealExport:async()=>{j.opened++;}};
  });
  await page.route('**/*',async r=>{
    const u=new URL(r.request().url());if(r.request().resourceType()==='media'||/^\/api\/(?:download|stream)(?:\/|$)/.test(u.pathname)){blocked.push(u.pathname);return r.abort();}
    if(u.hostname!=='ymm.test')return r.abort();
    if(u.pathname==='/api/me')return r.fulfill({json:{ok:true,me:{uid:'123',login:'test',name:'test',admin:true}}});
    if(u.pathname==='/api/local-export/997')return r.fulfill({status:404});
    if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:true,items:[],ids:[],blocks:[]}});
    const f=path.join(pub,u.pathname==='/'?'app.html':u.pathname);try{await fs.access(f);return r.fulfill({path:f});}catch{return r.fulfill({status:404});}
  });
  await page.goto('https://ymm.test/',{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.ymmLocalExport&&window.ymmTrackMenu&&typeof me!=='undefined'&&me?.uid==='123');
  await page.evaluate(async()=>{await window.ymmLocalAudio.init('123');const b=new Uint8Array(745000);for(let i=0;i<b.length;i++)b[i]=i%197;await window.ymmLocalAudio.put('123',new File([b],'fixture.wav',{type:'audio/wav'}));});
  async function menu(t){await page.evaluate(t=>{document.getElementById('content').innerHTML='<div id="qaRows" style="padding-top:90px"></div>';renderTracks(document.getElementById('qaRows'),[t]);},t);
    await page.locator('.tr[data-id="'+t.id+'"] .mbtn').evaluate(e=>e.click());await page.locator('#sheet [onclick="act_download()"]').first().click();await page.locator('.local-export-dialog[open]').waitFor();}
  const find=name=>page.getByRole('button',{name,exact:true});
  await menu(official);assert.match(await page.getByRole('link',{name:/Открыть оригинал/}).getAttribute('href'),/music\.yandex\.ru\/album\/45\/track\/123$/);
  await find('Сохранить мою замену').click();await find('Открыть папку').waitFor();
  assert.equal(await page.locator('.le-path').textContent(),'C:\\Fixture\\Saved.wav');
  const result=await page.evaluate(()=>({stem:jobs.begun[0].stem,sizes:jobs.sizes,ok:jobs.saved.length===745000&&jobs.saved.every((v,i)=>v===i%197),opened:jobs.opened}));
  assert.equal(result.stem,'Автор - Тест');assert.equal(result.ok,true);assert.ok(result.sizes.length>=3);assert.equal(result.opened,0);await find('Открыть папку').click();assert.equal(await page.evaluate(()=>jobs.opened),1);await find('Готово').click();
  for(const mode of ['dismiss','fail','badAck','slow']){
    await page.evaluate(m=>{jobs.mode=m;jobs.saved=null;},mode);await menu(official);await find('Сохранить мою замену').click();
    if(mode==='dismiss'){await page.locator('.local-export-dialog').waitFor({state:'detached'});}
    else if(mode==='slow'){await page.waitForFunction(()=>jobs.sizes.length>0);await find('Отмена').click();}
    else {await page.locator('[role="alert"].le-status').waitFor();await find('Закрыть').click();}
    assert.equal(await page.evaluate(()=>jobs.saved),null);
  }
  await page.evaluate(()=>jobs.mode='ok');await menu(other);await page.waitForFunction(()=>document.querySelector('.le-status')?.textContent.includes('нет своего файла'));assert.equal(await find('Сохранить мою замену').isDisabled(),true);await find('Закрыть').click();
  await page.evaluate(t=>{window._alb=[t,{...t,id:'998'}];window._albumPageMeta={id:'45',title:'Fixture album'};downloadCurrentAlbum();},other);
  await page.locator('.local-export-dialog[open]').waitFor();assert.equal(await find('Бэкап моих файлов…').count(),1);assert.equal(await page.getByRole('link',{name:/Открыть альбом/}).getAttribute('href'),'https://music.yandex.ru/album/45');await find('Закрыть').click();
  await page.evaluate(t=>{const original=cur_track;try{cur_track=()=>t;fmobDownload();}finally{cur_track=original;}},official);
  await page.locator('.local-export-dialog[open]').waitFor();assert.equal(await find('Сохранить мою замену').isDisabled(),false);await find('Закрыть').click();
  await page.evaluate(()=>{showMyTracks();});await page.locator('[onclick="exportMyBackup()"]').first().click();await find('Файлы и правки на устройстве').click();await find('Открыть папку').waitFor();
  const saved=Buffer.from(await page.evaluate(()=>jobs.saved));const entries=unzip(saved);assert.equal(entries.get('audio/123.wav').length,745000);const m=JSON.parse(entries.get('manifest.json'));assert.equal(m.type,'ymm-backup');
  await find('Готово').click();assert.deepEqual(blocked,[]);console.log('Real track-menu/backup actions: local bytes, chosen name/location, bounded progress, cancel/picker/error, explicit folder action, official link, absence, ZIP and zero external audio PASS.');
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
