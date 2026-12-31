'use strict';
// Regression: actual desktop/mobile track sheet; synthetic catalog metadata,
// no real account, no music and no external network requests.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {launchChromium}=require('./helpers/browser.cjs');
const root=path.resolve(__dirname,'../public');
const makeTrack=id=>({id,title:'Проверка '+id,artist:'Тестовый исполнитель',durationMs:120000,cover:'/img/heart.png',available:true});
const ids=['101','102','103','104','105','106'];
const catalog={tracks:{101:{enabled:true},103:{enabled:true}},renames:{101:'Тестовая замена названия'}};
const screenshots=process.env.YMM_SCREENSHOTS;
const baseline=!!process.env.YMM_EXPECT_BROKEN;
async function verify(browser,width){
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
  const writes=[],errors=[],audio=[];let uid='test-user',serverOn=true;
  page.on('pageerror',e=>errors.push(String(e)));
  await page.addInitScript(()=>{localStorage.setItem('ymm.setting.uncensoredTracks','1');localStorage.setItem('ymm.setting.showToasts','1');});
  try{
    await page.route('**/*',async r=>{
      const u=new URL(r.request().url()),p=u.pathname,method=r.request().method();
      if(u.hostname==='raw.githubusercontent.com'&&p.endsWith('.json'))return r.fulfill({json:p.endsWith('/list_v2.json')?{sources:[]}:catalog,headers:{'access-control-allow-origin':'*'}});
      if(r.request().resourceType()==='media'||p.startsWith('/api/stream/')||p.includes('/tracks/')){audio.push(u.href);return r.abort();}
      if(u.hostname!=='ymm.test')return r.abort();
      if(p==='/api/img')return r.fulfill({path:path.join(root,'img/heart.png')});
      if(p==='/api/vibe-shader')return r.fulfill({path:path.join(root,'js/vibe-shader.json')});
      if(p.startsWith('/api/')){
        if(method!=='GET')writes.push({p,method});
        if(p.startsWith('/api/replace/')){
          if(p.endsWith('/105')&&method==='PATCH'){serverOn=!!r.request().postDataJSON().enabled;return r.fulfill({json:{ok:true,id:'105',enabled:serverOn}});}
          return r.fulfill({status:404,json:{ok:false,error:'replacement not found'}});
        }
        if(p==='/api/track'){
          const id=u.searchParams.get('id');const track=makeTrack(id);
          if(id==='105')Object.assign(track,{replaced:true,replacementEnabled:serverOn,serverReplacement:true,serverReplacementEnabled:serverOn});
          return r.fulfill({json:{ok:true,track}});
        }
        if(p==='/api/uncensored/available')return r.fulfill({json:{ok:true,available:['101','106'].includes(u.searchParams.get('id'))}});
        const data={'/api/me':{me:{uid,name:'Тестовый пользователь',admin:true},stats:{}},'/api/uncensored/ids':{ids:['101','106']},'/api/searchall':{tracks:[],artists:[],albums:[]}}[p]||{items:[],ids:[],blocks:[]};
        return r.fulfill({json:{ok:true,...data}});
      }
      const filename=path.join(root,p==='/'?'app.html':p);
      return r.fulfill(fs.existsSync(filename)&&fs.statSync(filename).isFile()?{path:filename}:{status:404});
    });
    const open=async id=>{
      await page.evaluate(async id=>{if($('sheet').classList.contains('on'))closeSheet();const t=(await jget('/api/track?id='+id)).track;openSheet(t);},id);
      await page.waitForSelector('#sheet.on');
      await page.waitForTimeout(100);
    };
    const local=()=>page.locator('#sheet [onclick="act_toggle_replace()"]');
    const library=()=>page.locator('#sheet [onclick="act_toggle_uncensored_track()"]');
    const server=()=>page.locator('#sheet [onclick="act_toggle_server_replace()"]');
    const on=el=>el.locator('.sheet-switch.on').count();
    const waitClose=()=>page.locator('#sheet.on').waitFor({state:'hidden'});
    const mark=()=>page.locator('#sheet [data-mark-track]').first().getAttribute('aria-label');
    const toggle=async el=>{await el.click();await waitClose();};
    const shot=async label=>{if(screenshots)await page.screenshot({path:path.join(screenshots,`${width}-${label}.png`)});};
    await page.goto('https://ymm.test/');await page.waitForSelector('.home-quicks');
    await page.waitForFunction(()=>!!me?.uid&&!!window.ymmLocalAudio);
    assert.equal(await page.evaluate(()=>window.ymmLocalAudio.counts().replacements),0);
    await open('101');await library().waitFor();await shot('library-on');
    if(baseline){
      assert.equal(await local().count(),1,'baseline phantom toggle');
      await toggle(local());
      await page.waitForFunction(()=>document.querySelector('#toast .toast-message')?.textContent?.includes('Не удалось изменить состояние замены'));
      assert(writes.some(v=>v.p==='/api/replace/101'&&v.method==='PATCH'));
      console.log(width+': reproduced phantom local switch → 404 → error toast');return;
    }
    assert.equal(await local().count(),0,'shared-only must not show local/server switch');
    assert.match(await library().innerText(),/Замена из библиотеки/);
    assert.equal(await on(library()),1);
    assert.match(await mark(),/Замена названия/);
    await toggle(library());
    await open('101');assert.equal(await on(library()),0);
    assert.match(await mark(),/Замена названия/);await shot('library-off');
    assert.equal(await page.evaluate(()=>window.ymmLocalAudio.counts().replacements),0);
    assert.equal(await page.evaluate(()=>localStorage.getItem('ymm.setting.uncensoredOff.test-user.101')),'1');
    assert(!writes.some(v=>v.p.startsWith('/api/replace/')),'per-user library disable must not mutate shared server');
    await open('103');assert.equal(await on(library()),1,'other track unaffected');
    await page.reload();await page.waitForSelector('.home-quicks');
    await open('101');assert.equal(await on(library()),0,'off persists reload');
    await toggle(library());await open('101');assert.equal(await on(library()),1);
    assert.equal(await page.evaluate(()=>localStorage.getItem('ymm.setting.uncensoredOff.test-user.101')),null);
    await page.evaluate(()=>{localStorage.setItem('ymm.setting.uncensoredTracks','0');});
    await open('101');assert.equal(await on(library()),1,'shared library toggle remains available when optional catalog disabled');
    await open('106');assert.equal(await library().count(),0,'optional external-only catalog hidden when disabled');
    await page.evaluate(()=>{localStorage.setItem('ymm.setting.uncensoredTracks','1');});
    // Local file marker is NOT played; test just genuine IndexedDB state.
    await page.evaluate(async()=>{for(const id of ['102','103'])await window.ymmLocalAudio.put(id,new File(['fixture, not music'],'fixture.wav',{type:'audio/wav'}));});
    await open('102');assert.equal(await local().count(),1);assert.match(await local().innerText(),/Локальная замена/);assert.equal(await on(local()),1);assert.equal(await library().count(),0);
    await toggle(local());await page.waitForFunction(()=>!window.ymmLocalAudio.has('102'));await open('102');assert.equal(await on(local()),0);
    assert.equal(await page.evaluate(()=>window.ymmLocalAudio.has('102')),false);
    await open('103');assert.equal(await on(local()),1);assert.equal(await on(library()),1);await shot('both');
    await toggle(library());await open('103');assert.equal(await on(local()),1);assert.equal(await on(library()),0);
    await toggle(local());await page.waitForFunction(()=>!window.ymmLocalAudio.has('103'));await open('103');assert.equal(await on(local()),0);assert.equal(await on(library()),0);
    await toggle(library());await open('103');assert.equal(await on(local()),0);assert.equal(await on(library()),1);
    await open('104');assert.equal(await local().count(),0);assert.equal(await library().count(),0);
    await open('105');assert.equal(await local().count(),0);assert.equal(await server().count(),1);assert.match(await server().innerText(),/Общая замена на сервере/);assert.equal(await library().count(),0);await toggle(server());
    await page.waitForFunction(()=>document.querySelector('#toast .toast-message')?.textContent?.includes('Общая замена на сервере выключена'));
    await open('105');assert.equal(await on(server()),0);assert.equal(serverOn,false);
    assert.deepEqual(writes.filter(v=>v.p.startsWith('/api/replace/')),[{p:'/api/replace/105',method:'PATCH'}]);
    await open('106');assert.match(await library().innerText(),/Аудио из базы без цензуры/);assert.equal(await local().count(),0);
    // Account marker isolation without manipulating any real account.
    await open('101');await toggle(library());
    assert.equal(await page.evaluate(()=>localStorage.getItem('ymm.setting.uncensoredOff.test-user.101')),'1');
    uid='test-user-2';await page.reload();await page.waitForSelector('.home-quicks');
    await open('103');assert.equal(await local().count(),0);assert.equal(await on(library()),1);
    // The current recording is disabled while the normal/direct source is unavailable.
    // Use real player/sheet code, but an inert media element source and native API stub.
    await open('101');assert.equal(await on(library()),1);
    await page.evaluate(()=>{
      queue=[sheetTrack];qi=0;playbackWanted=true;
      window.__sourceCheck={old:'fixture-library-source',normal:0,alternative:0,paused:0,detachedBeforeLookup:false};
      const state=window.__sourceCheck;
      Object.defineProperty(audio,'src',{configurable:true,get:()=>state.old,set:v=>state.old=String(v)});
      const originalRemove=audio.removeAttribute.bind(audio);
      audio.removeAttribute=k=>{if(k==='src')state.old='';originalRemove(k);};
      audio.pause=()=>{state.paused++;};audio.load=()=>{};
      window.ymmDirect={alternativeStream:async()=>{state.alternative++;throw Error('must not request library');}};
      window.ymmDirectStream=async()=>{state.normal++;state.detachedBeforeLookup=!audio.src&&!playbackWanted;throw Error('fixture normal source unavailable');};
    });
    await toggle(library());
    await page.waitForFunction(()=>document.querySelector('#toast .toast-message')?.textContent?.includes('Обычная запись сейчас недоступна'));
    const stopped=await page.evaluate(()=>({state:window.__sourceCheck,wanted:playbackWanted,src:audio.src,toast:$('toast').dataset.kind,off:localStorage.getItem('ymm.setting.uncensoredOff.test-user-2.101')}));
    assert.equal(stopped.state.normal,1);assert.equal(stopped.state.alternative,0);assert(stopped.state.paused>0&&stopped.state.detachedBeforeLookup);
    assert.equal(stopped.wanted,false);assert.equal(stopped.src,'');assert.equal(stopped.toast,'error');assert.equal(stopped.off,'1');
    assert.deepEqual(errors,[]);assert.deepEqual(audio,[]);
    console.log(width+': library-only off/on, reload, local-only, both independent, none, server-only, external-only, account isolation; zero audio requests');
  }finally{await page.close();}
}
(async()=>{const browser=await launchChromium();try{for(const width of [1440,390])await verify(browser,width);}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
