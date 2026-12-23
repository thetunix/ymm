'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.YMM_PLAYWRIGHT||'playwright'),choice=require('../public/js/lyrics-choice');
const root=path.join(__dirname,'../public');
const plain=(s,text)=>({source:s,plain:text,synced:choice.parse(text)});
const timed=(s,text)=>plain(s,'[00:02.30]'+text+' A\n[00:05.40]'+text+' B');
async function run(browser,width) {
  const page=await browser.newPage({viewport:{width,height:820},reducedMotion:'reduce'}),calls=[],errors=[];
  let release,started;const delayed=new Promise(r=>{started=r;});let account='test-user';
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>localStorage.setItem('ymm.lyrics.variant.map',JSON.stringify({7:{source:'library',isSynced:true,key:'old',lines:[{t:0,text:'Посторонний старый ответ'}]}})));
  await page.route('**/*',async r=>{
    const u=new URL(r.request().url()),p=u.pathname;
    if(u.hostname!=='ymm.test')return r.abort();
    if(p==='/api/img')return r.fulfill({path:path.join(root,'img/heart.png')});
    if(p.startsWith('/api/')){
      if(p==='/api/lyrics'){
        const s=u.searchParams.get('source')||'auto', id=u.searchParams.get('id');calls.push(id+':'+s);
        if(id==='9'){started();await new Promise(res=>{release=res;});}
        const values=id==='7'?{library:plain('library','Библиотека без времени'),yandex:plain('yandex','Яндекс без времени'),youtube:timed('youtube',account==='test-user'?'Синхронно':'Второй аккаунт')} :
          id==='8'?{library:plain('library','Запасной обычный текст'),yandex:plain('yandex','Другой обычный текст')} :
          {yandex:timed('yandex','Устаревший ответ')};
        const providers=Object.fromEntries(choice.order.map(name=>[name,()=>values[name]||null]));
        const lyrics=s==='auto'?await choice.auto(providers,120):choice.normalize(values[s],120);
        return r.fulfill({json:{ok:true,lyrics}}).catch(()=>{});
      }
      if(p==='/api/lyrics/variants')return r.fulfill({json:{ok:true,items:[{...plain('library','Вручную выбранный текст'),key:'library',lineCount:1,title:'Проверка',isSynced:false}]}});
      const data=p==='/api/me'?{me:{uid:account,name:'Тест'},stats:{}}:{items:[],ids:[],blocks:[]};
      return r.fulfill({json:{ok:true,...data}});
    }
    const filename=path.join(root,p==='/'?'app.html':p);
    return r.fulfill(fs.existsSync(filename)?{path:filename}:{status:404});
  });
  const switchTrack=async id=>page.evaluate(n=>{
    queue=[{id:n,title:'Пример',artist:'Автор',durationMs:120000,cover:'/img/heart.png'}];qi=0;
    applyLySourceForTrack(n);openFull(true);
  },id);
  try{
    await page.goto('https://ymm.test/');await page.waitForFunction(()=>!!me?.uid);
    await page.waitForSelector('.startup-splash',{state:'detached'});
    await switchTrack('7');
    await page.waitForFunction(()=>document.querySelector('#lyscroll .ly-line[data-time]')?.textContent==='Синхронно A');
    assert.match(await page.locator('#lyscroll .ly-source').innerText(),/YouTube Music/);
    if(width>=900){
      await page.locator('#lpbtn').click();
      await page.locator('#lp [data-s="library"]').click();
      await page.waitForSelector('#lyscroll .lyrics-plain-list');
      assert.match(await page.locator('#lyscroll').innerText(),/Библиотека без времени/);
      await page.locator('#lp').getByRole('button',{name:'Варианты текста'}).click();
      await page.locator('#lyVariants button').first().click();
      assert.match(await page.locator('#lyscroll').innerText(),/Вручную выбранный текст/);
      await page.locator('#lp [data-s="auto"]').click();
      await page.waitForFunction(()=>document.querySelector('#lyscroll .ly-line[data-time]')?.textContent==='Синхронно A');
      assert(await page.evaluate(()=>JSON.parse(localStorage.getItem('ymm.lyrics.variant.map.test-user'))['7'].source==='library'));
    }
    await switchTrack('9');await delayed;await switchTrack('8');release();
    await page.waitForFunction(()=>document.querySelector('#lyscroll .lyrics-plain-list')?.innerText.includes('Запасной обычный текст'));
    assert.equal(await page.locator('#lyscroll [data-time]').count(),0);
    assert.match(await page.locator('#lyscroll .ly-source').innerText(),/Библиотека.*без синхронизации/);
    if(width>=900){
      account='other-user';await page.evaluate(()=>{me.uid='other-user';});await switchTrack('7');
      await page.waitForFunction(()=>document.querySelector('#lyscroll .ly-line[data-time]')?.textContent==='Второй аккаунт A');
      assert(calls.filter(s=>s==='7:auto').length>=2,'second account must not reuse first account cache');
    }
    assert.deepEqual(errors,[]);
  }finally{if(release)release();await page.close();}
}
(async()=>{const browser=await chromium.launch({executablePath:process.env.YMM_CHROMIUM});try{await run(browser,1280);await run(browser,390);console.log('Lyrics UI: timed preferred over plain, manual/Auto, plain fallback, track races and isolated account cache (desktop/mobile).');}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
