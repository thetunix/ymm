'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {launchChromium}=require('./helpers/browser.cjs');
const origin='http://127.0.0.1:18551', root=path.resolve(__dirname,'../public');
const tracks=['71','72','73','74','u55'].map(id=>({id,title:'Fixture '+id,albumId:'27',durationMs:60000,artist:'Fixture'}));
const paged=Array.from({length:100},(_,i)=>({id:String(1000+i),title:"Fixture "+i,albumId:"27"}));
const own={uid:'42',kind:'9',id:'42:9',title:'My fixture',cover:'/img/fixture-playlist.svg',trackCount:24};
const ownNoCover={uid:'42',kind:'11',id:'42:11',title:'Empty fixture',trackCount:0};
const ownBrokenCover={uid:'42',kind:'12',id:'42:12',title:'<Fixture with long title>',cover:'/img/fixture-broken.svg',trackCount:5};
async function run(browser,touch) {
  const page=await browser.newPage({viewport:{width:touch?390:1280,height:840},isMobile:touch,hasTouch:touch,serviceWorkers:'block'});
  const writes=[],errors=[],media=[]; let fail=true,delayResponse,fullReads=0;
  page.on('pageerror',e=>errors.push(String(e)));
  await page.route('**/*',async r=>{
    const u=new URL(r.request().url()),p=u.pathname;
    if(r.request().resourceType()==='media'||p==='/api/stream'){media.push(p);return r.abort();}
    if(u.origin!==origin)return r.abort();
    if(p==='/img/fixture-playlist.svg')return r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><rect width="160" height="160" fill="#9f774c"/></svg>'});
    if(p.startsWith('/api/')) {
      if(p==='/api/playlist' && u.searchParams.get('id')==='42:99'){
        if(!u.searchParams.has('offset')){fullReads++;return r.fulfill({json:{ok:true,items:paged}});}
        const start=Number(u.searchParams.get('offset'))||0;
        return r.fulfill({json:{ok:true,items:paged.slice(start,start+20),nextOffset:start+20,total:100,hasMore:start+20<100}});
      }
      if(p==='/api/playlist/add-tracks'){
        writes.push(r.request().postDataJSON());if (delayResponse) await delayResponse;
        return r.fulfill(fail?{status:409,json:{ok:false,error:'Плейлист изменился'}}:{json:{ok:true,added:2,skipped:1}});
      }
      const responses={'/api/me':{me:{uid:'42',name:'Fixture'},stats:{}},'/api/library':{items:tracks,total:tracks.length,nextOffset:tracks.length,hasMore:false},'/api/playlists':{items:[own,ownNoCover,ownBrokenCover,{id:'42:3',title:'Likes'},{id:'77:5',title:'Other'}]}};
      return r.fulfill({json:{ok:true,...(responses[p]||{items:[],ids:[],blocks:[]})}});
    }
    const f=path.join(root,p==='/'?'app.html':p);
    return r.fulfill(fs.existsSync(f)&&fs.statSync(f).isFile()?{path:f}:{status:404});
  });
  const click=async l=>touch?l.tap():l.click();
  async function fontProof(selector, weight, postScript) {
    // Checking a CSS family alone can pass while Chromium renders fallback glyphs.
    await page.waitForFunction(sel=>!!document.querySelector(sel),selector);
    const family=await page.locator(selector).first().evaluate(async(el,w)=>{
      const sample=el.textContent.trim();
      const faces=await document.fonts.load(w+' 15px "YS Text"',sample);
      await document.fonts.ready;
      return {family:getComputedStyle(el).fontFamily,weight:getComputedStyle(el).fontWeight,loaded:faces.length>0&&faces.every(f=>f.status==='loaded')};
    },weight);
    assert.ok(family.family.includes('YS Text')&&family.loaded,JSON.stringify(family));
    assert.equal(family.weight,String(weight));
    const c=await page.context().newCDPSession(page);
    try {
      await c.send('DOM.enable');await c.send('CSS.enable');
      const {root}=await c.send('DOM.getDocument');
      const {nodeId}=await c.send('DOM.querySelector',{nodeId:root.nodeId,selector});
      const {fonts}=await c.send('CSS.getPlatformFontsForNode',{nodeId});
      assert.ok(fonts.length&&fonts.every(f=>f.isCustomFont&&f.postScriptName===postScript),JSON.stringify({selector,fonts}));
      return family.family.split(',')[0].trim();
    }finally{await c.detach();}
  }
  try{
    await page.goto(origin+'/#liked'); const row=id=>page.locator('#lst .tr[data-id="'+id+'"]');
    await row('71').waitFor();
    const nativeText=await fontProof('#lst .tr .tt',500,'YSText-Medium');
    await page.evaluate(()=>{window.played=[];rowActivate=(list,i)=>window.played.push(list[i].id);});
    await click(row('71').locator('.mid'));assert.deepEqual(await page.evaluate(()=>window.played),['71']);
    if(touch){
      const target=row('73').locator('.mid');await target.evaluate(t=>t.scrollIntoView({block:'center',behavior:'instant'}));await target.tap({trial:true});
      const b=await target.boundingBox(), c=await page.context().newCDPSession(page);
      const pt={x:b.x+b.width/2,y:b.y+b.height/2};assert(await target.evaluate((t,p)=>t.contains(document.elementFromPoint(p.x,p.y)),pt),'touch starts on a visible row');await c.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[pt]});
      await page.locator('.multi-bar').waitFor();await c.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await click(row('71').locator('.multi-check'));await click(row('72').locator('.mid'));
    }else{
      await row('73').locator('.mid').click({modifiers:['Control']});
      await row('71').locator('.mid').click({modifiers:['Shift']});
    }
    assert.equal(await page.locator('.multi-check:checked').count(),3);
    const geometry=await page.evaluate(()=>{
      const bar=document.querySelector('.multi-bar').getBoundingClientRect(),content=document.getElementById('content').getBoundingClientRect();
      const row=document.querySelector('.multi-ready'),box=row.querySelector('.multi-check').getBoundingClientRect(),cover=row.querySelector('.tcbox').getBoundingClientRect();
      return {inline:bar.bottom<=content.top+1,ownRail:box.right<=cover.left+1,target:box.width>=44&&box.height>=44,
        hidden:row.querySelector('.mbtn').getClientRects().length===0,scroll:document.body.scrollWidth<=innerWidth};
    });
    assert.deepEqual(geometry,{inline:true,ownRail:true,target:true,hidden:true,scroll:true},'selection must not cover normal controls or the artwork');
    assert.equal(await fontProof('.multi-bar strong',500,'YSText-Medium'),nativeText);
    await fontProof('.multi-bar .multi-primary',500,'YSText-Medium');
    const expected={owner:'42',kind:'9',tracks:['71','72','73'].map(id=>({id,albumId:'27'}))};
    const open=()=>click(page.getByRole('button',{name:'В плейлист',exact:true}));
    await open();const pick=page.locator('.multi-picker');await pick.getByText('My fixture').waitFor();
    await fontProof('.multi-picker h2',700,'YSText-Bold');
    assert.equal(await fontProof('.multi-playlist-copy b',500,'YSText-Medium'),nativeText);
    await fontProof('.multi-playlist-copy small',400,'YSText-Regular');
    await fontProof('.multi-picker p',400,'YSText-Regular');
    assert.equal(await pick.locator('.multi-playlist-cover').count(),3);
    await pick.getByRole('button',{name:'My fixture',exact:true}).getByText('24 трека').waitFor();
    await pick.getByRole('button',{name:'Empty fixture',exact:true}).getByText('0 треков').waitFor();
    await page.waitForFunction(()=>[...document.querySelectorAll('.multi-playlist-cover')].every(i=>i.complete&&i.naturalWidth>0));
    const covers=await pick.locator('.multi-playlist-cover').evaluateAll(imgs=>imgs.map(i=>({src:i.getAttribute('src'),w:i.offsetWidth,h:i.offsetHeight,lazy:i.loading})));
    const size=touch?48:44;
    assert.deepEqual(covers.map(c=>c.src),['/img/fixture-playlist.svg','/img/album-fallback.png','/img/album-fallback.png']);
    for(const c of covers)assert.deepEqual([c.w,c.h,c.lazy],[size,size,'lazy']);
    assert.equal(await pick.getByText('<Fixture with long title>',{exact:true}).count(),1);

    assert.equal(await pick.getByText('Other').count(),0);assert.equal(await pick.getByText('Likes').count(),0);
    await click(pick.getByRole('button',{name:'Закрыть'}));assert.equal(writes.length,0);
    await open();await click(pick.getByText('My fixture'));await pick.getByText(/Выбор сохранён/).waitFor();
    assert.deepEqual(writes,[expected]);assert.equal(await page.locator('.multi-check:checked').count(),3);
    fail=false;let unlock;delayResponse=new Promise(r=>unlock=r);
    await click(pick.getByText('My fixture'));await pick.getByText('Добавляем…').waitFor();
    await pick.getByText('My fixture').evaluate(b=>b.click());unlock();
    await pick.waitFor({state:'detached'});assert.deepEqual(writes,[expected,expected]);
    assert.deepEqual(await page.evaluate(()=>window.played),['71']);
    if(!touch)await row('72').hover();
    await click(row('72').locator('.mbtn'));
    await click(page.getByRole('button',{name:'Добавить в плейлист',exact:true}));
    await page.locator('.playlist-pick b').first().waitFor();
    const normalPickerFamily=await page.locator('.playlist-pick b').first().evaluate(el=>getComputedStyle(el).fontFamily);
    assert.equal(normalPickerFamily.split(',')[0].trim(),nativeText);
    await page.evaluate(()=>closeSheet());
    if(!touch)await row('72').hover();
    await click(row('72').locator('.mbtn'));await click(page.getByRole('button',{name:'Выбрать несколько треков',exact:true}));
    await click(page.getByRole('button',{name:'Выбрать все'}));
    assert.equal(await page.locator('.multi-check:checked').count(),4);assert.equal(await row('u55').locator('input').isDisabled(),true);
    if(touch)await click(page.getByRole('button',{name:'Отмена',exact:true}));else await page.keyboard.press('Escape');
    assert.equal(await page.locator('.multi-bar').count(),0);
    await click(row('74').locator('.mid'));assert.deepEqual(await page.evaluate(()=>window.played),['71','74']);
    if(!touch){
      await page.evaluate(()=>openPlaylist('42:99'));
      const first=page.locator('#lst .tr[data-id="1000"]');await first.locator('.mid').click({modifiers:['Control']});
      await click(page.getByRole('button',{name:'Выбрать все'}));
      await page.locator('.multi-bar').getByText('Выбрано: 100').waitFor();
      assert.equal(fullReads,1,'select all includes unrendered entries');
      await page.evaluate(()=>go('home'));
      await page.locator('.multi-bar').waitFor({state:'detached'});
      assert.equal(writes.length,2,'navigation/cancel cannot submit');
    }
    assert.deepEqual(errors,[]);assert.deepEqual(media,[]);
  }finally{await page.close();}
}
(async()=>{const browser=await launchChromium();try{await run(browser,false);console.log('desktop: passed');await run(browser,true);console.log('touch: passed');}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
