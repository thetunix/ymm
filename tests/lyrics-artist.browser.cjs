'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.env.YMM_PLAYWRIGHT || 'playwright');
const root = path.join(__dirname, '../public');
const tracks = Array.from({length:8}, (_,i)=>({
  id:String(i+1), title:'Трек '+i, artist:'Артист', durationMs:180000,
  uploaded:i===0, replaced:i<=1, sharedReplacement:i===1, customCover:i===1,
  cover:'/img/heart.png?v='+i
}));
async function run(){
  const browser=await chromium.launch({executablePath:process.env.YMM_CHROMIUM});
  try{
    const page=await browser.newPage({viewport:{width:1280,height:800}});
    const errors=[],unexpected=[];
    const catalog={tracks:{'2':{durationMs:180000,enabled:true},u77:{durationMs:61000}},uploads:{u77:{title:'Песня'}},
      albums:{a77:{title:'Сборник',artists:[{id:'77',name:'Гость'}],releaseDate:'2026-03-20',trackIds:['u77']}}};
    page.on('pageerror',err=>errors.push(err.message));
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.pathname.endsWith('/custom_tracks.json'))return route.fulfill({json:catalog,headers:{'access-control-allow-origin':'*'}});
      if(url.hostname!=='ymm.test')return route.abort();
      if(url.pathname.startsWith('/api/')){
        if(url.search.includes('a77')||route.request().postData()?.includes('a77'))unexpected.push(url.pathname);
        if(url.pathname==='/api/img')return route.fulfill({path:path.join(root,'img/heart.png')});
        const data={
          '/api/album':{album:{id:'88',title:'Тест',cover:'/img/heart.png',incomplete:true},items:[...tracks,...tracks.map(t=>({...t,id:'9'+t.id}))]},
          '/api/me':{me:{uid:'fixture'},stats:{}},
          '/api/artist':{info:{artist:{id:'10',name:'Артист'},popularTracks:tracks,albums:[],similar:[]}},
          '/api/artist/tracks':{items:tracks,hasMore:false}
        };
        return route.fulfill({json:{ok:true,...(data[url.pathname]||{items:[],blocks:[],ids:[]})}});
      }
      const file=path.join(root,url.pathname==='/'?'app.html':url.pathname);
      return route.fulfill(require('node:fs').existsSync(file)?{path:file}:{status:404});
    });
    await page.goto('https://ymm.test/');
    await page.waitForFunction(()=>typeof me!=='undefined'&&!!me);
    await page.waitForSelector('.startup-splash',{state:'detached'});
    await page.locator('#bmute').hover();
    const slider=page.locator('#vbar');
    const box=await slider.boundingBox();
    await page.mouse.move(box.x+3,box.y+box.height-6,{steps:10});
    await page.mouse.down();
    await page.mouse.move(box.x-42,box.y+box.height-3);
    assert(await page.evaluate(()=>audio.volume>0&&audio.volume<0.002));
    assert(await page.locator('.vol.adjusting').count());
    await page.mouse.up();
    await page.mouse.move(1,1);
    const popup=page.locator('.volpop');
    await page.waitForTimeout(1200);
    assert.equal(await popup.evaluate(el=>getComputedStyle(el).pointerEvents),'auto');
    await slider.hover({timeout:1500});
    await page.waitForTimeout(1000);
    assert.equal(await popup.evaluate(el=>getComputedStyle(el).opacity),'1');
    await page.mouse.move(1,1);
    await page.waitForTimeout(1800);
    assert.equal(await popup.evaluate(el=>getComputedStyle(el).opacity),'1');
    await page.waitForFunction(()=>getComputedStyle(document.querySelector('.volpop')).opacity==='0',null,{timeout:1500});
    assert(await page.evaluate(()=>{
      const previous=audio.volume;
      toggleMute();toggleMute();
      return !audio.muted&&audio.volume===previous;
    }));
    // Hold page two open, scroll under it, fail page three and retry it.
    await page.evaluate(async()=>{
      const original=jget;
      const batch=offset=>({
        ok:true,total:60,nextOffset:offset+20,hasMore:offset<40,
        items:Array.from({length:20},(_,i)=>({id:String(1000+i+offset),title:'Запись '+(offset+i),artist:'Артист'}))
      });
      window.pageRequests=[];
      jget=async path=>{
        if(!path.startsWith('/api/library?offset='))return original(path);
        const offset=Number(new URL(path,location.href).searchParams.get('offset'));
        pageRequests.push(offset);
        if(offset===20)return new Promise(resolve=>window.finishPage=()=>resolve(batch(20)));
        if(offset===40&&pageRequests.filter(x=>x===40).length===1)throw Error('offline');
        return batch(offset);
      };
      window.restoreLibrary=()=>{jget=original;};
      await showList('/api/library','Мне нравится');
      const list=$('lst'),state=window._likedPageState;
      window.readQueuePage=state.items._createPager();
      window.originalRow=list.children[13];
      $('content').scrollTop=650;
      state.loadMore();
      state.loadMore();
      window.firstPosition=originalRow.getBoundingClientRect().top;
      window.initialOpacity=getComputedStyle(list.querySelector('.track-more')).opacity;
    });
    assert.equal(await page.evaluate(()=>initialOpacity),'0');
    await page.waitForFunction(()=>getComputedStyle(document.querySelector('#lst .track-more')).opacity==='1',null,{timeout:3000});
    assert.equal(await page.locator('#lst .track-more').textContent(),'Загружаем треки…');
    assert.equal(await page.locator('#lst .tr').count(),20);
    const after=await page.evaluate(async()=>{
      finishPage();
      await window._likedPageState.pending;
      return [originalRow===$('lst').children[13],Math.abs(originalRow.getBoundingClientRect().top-firstPosition)<1,
        $('lst').querySelectorAll('.tr').length, (await readQueuePage()).map(t=>t.id),pageRequests.slice()];
    });
    assert.deepEqual(after,[true,true,40,Array.from({length:20},(_,i)=>String(1020+i)),[0,20]]);
    await page.evaluate(()=>window._likedPageState.loadMore());
    await page.locator('#lst .track-more').scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    assert.deepEqual(await page.evaluate(()=>pageRequests.slice()),[0,20,40]);
    assert.equal(await page.locator('#lst .track-more').textContent(),'Повторить загрузку');
    await page.locator('#likedSearch').fill('Запись 5');
    const match=await page.locator('#lst .tr').first().elementHandle();
    await page.locator('#lst .track-more').click({timeout:3000});
    await page.waitForFunction(()=>window._likedPageState.items.length===60);
    assert(await match.evaluate(row=>row.isConnected));
    assert.equal(await page.locator('#lst .tr').count(),11);
    await page.locator('#likedSearch').fill('');
    assert.equal(await page.locator('#lst .tr').count(),60);
    assert.equal(await page.locator('#lst .track-more').count(),0);
    await page.evaluate(()=>restoreLibrary());
    await page.evaluate(()=>showSettings());
    assert.equal(await page.locator('[data-settings-category="mobile"]').count(),0);
    await page.evaluate(()=>renderArtistTracks('10','Артист'));
    assert.equal(await page.locator('#lst .tr').first().getAttribute('data-id'),'3');
    const star=page.locator('#lst .tr[data-id="2"] .replacement-mark');
    assert.equal(await star.getAttribute('title'),null);
    assert.match(await star.getAttribute('aria-label'),/библиотеки.*обложки/);
    // Library provenance follows the authoritative synthetic catalog; the cover
    // remains an independent metadata change when audio replacement is disabled.
    assert.equal(await star.getAttribute('data-changes'),'library cover');
    await page.evaluate(()=>{localStorage.setItem(uncensoredDisableKey('2'),'1');ymmTrackMarks.refreshLibrary();});
    assert.equal(await star.getAttribute('data-off-sources'),'library');
    assert.match(await star.getAttribute('aria-label'),/библиотеки.*выключена.*обложки/);
    await page.evaluate(()=>{localStorage.removeItem(uncensoredDisableKey('2'));ymmTrackMarks.refreshLibrary();});
    assert.equal(await star.getAttribute('data-off-sources'),'');
    await star.scrollIntoViewIfNeeded();
    await star.hover();
    await page.waitForSelector('.track-changes',{timeout:3000}).catch(async error=>{
      console.error(errors,await star.evaluate(el=>[el.matches(':hover'),el.outerHTML,el.getBoundingClientRect().toJSON()]));
      throw error;
    });
    assert.equal(await page.locator('.track-changes .change-line').count(),2);
    assert.deepEqual(await page.locator('.track-changes .change-line span').allTextContents(),['Замена из библиотеки','Замена обложки']);
    const route=page.url();
    await star.click();
    await page.mouse.move(1,1);
    assert.equal(await page.locator('.track-changes.pinned').count(),1);
    assert.equal(page.url(),route);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.track-changes').count(),0);
    await page.evaluate(()=>setSetting('showTrackMarks',0));
    assert.equal(await star.isVisible(),false);
    await page.evaluate(()=>setSetting('showTrackMarks',1));
    assert.equal(await star.isVisible(),true);
    await page.evaluate(()=>document.querySelectorAll('.artist-tabs button')[1].click());
    assert.equal(await page.locator('#artistUploads .tr').count(),1);
    assert.equal(await page.locator('#artistUploads .replacement-mark').getAttribute('aria-label'),'Загруженный трек');
    await page.evaluate(items=>{queue=items;qi=1;updateNow();},tracks);
    assert.equal(await page.locator('.now-track-title .replacement-mark').count(),2);
    await page.evaluate(items=>{
      queue=items;qi=0;
      $('full').classList.add('on','lyon');$('full').classList.remove('lyhide');
      lyIsSynced=true;
      lyLines=[{t:0,text:'Начало'},{t:2,text:'Длинная фраза с переносами на несколько строк для проверки отступов'},{t:4,text:'Далее'}];
      renderLyrics();toggleLp();
    },tracks);
    await page.waitForTimeout(600);
    await page.evaluate(()=>{
      // ResizeObserver reads the media clock again when the side panel settles.
      audio.currentTime=2.2;syncLyrics(audio.currentTime,true);
    });
    await page.waitForTimeout(700);
    const gaps=await page.evaluate(()=>{
      const [a,b,c]=lyLineEls.map(el=>el.getBoundingClientRect());
      return [b.top-a.bottom,c.top-b.bottom,$('lp').offsetWidth];
    });
    assert(gaps[0]>12&&gaps[1]>12&&gaps[2]>0&&gaps[2]<410,JSON.stringify(gaps));
    await page.evaluate(()=>closeFull());
    const client=await page.context().newCDPSession(page);
    for(let i=0;i<3;i++){
      await page.evaluate(async()=>{
        for(let j=0;j<40;j++){
          qi=j%queue.length;updateNow();
          await new Promise(resolve=>setTimeout(resolve,20));
        }
      });
      await page.waitForFunction(()=>mediaArtworkPending.size===0);
      await client.send('HeapProfiler.collectGarbage');
      console.log('After '+40*(i+1)+' player updates',await client.send('Runtime.getHeapUsage'),await client.send('Memory.getDOMCounters'));
    }
    assert(await page.evaluate(()=>!lyricsShown()&&!lyLineEls.length&&mediaArtworkCache.size<=6));
    await page.setViewportSize({width:1280,height:800});
    const collection=await page.evaluate(async tracks=>{
      const original=jget;
      try{
        jget=async path=>{
          if(path==='/api/collection/albums')return {items:[{id:'92',title:'Будущий',releaseDate:'2099-01-01'}]};
          if(path==='/api/collection/artists')return {items:[{id:'5',name:'Артист',position:1,listenTimeSeconds:9000,cover:'/img/heart.png'},{id:'10',name:'Второй артист с очень длинным именем',position:2,listenTimeSeconds:2760,cover:'/img/heart.png'}]};
          if(path==='/api/collection/recap')return {items:[]};
          if(path==='/api/playlists')return {items:[{id:'12:8',title:'Мой 2026'}]};
          if(path.startsWith('/api/playlist?'))return {items:tracks};
          if(path==='/api/collection/playlists')return {items:[{id:'99:4',title:'Избранное'}]};
          if(path==='/api/feed')return {blocks:[]};
          return {items:path.startsWith('/api/library?')?tracks:[],total:238};
        };
        await showDesktopCollection();
        const section=document.querySelector('.desktop-collection');
        const tabs=section.querySelectorAll('.dc-tabs');
        tabs[0].lastChild.click();
        tabs[1].lastChild.click();
        return [section.querySelectorAll('.dc-tracks .tr').length,section.querySelector('small').textContent,
          section.querySelector('.dc-artist b').textContent.includes('Артист'),
          !!section.querySelector('[data-presave-card="92"]'),section.textContent.includes('Избранное')];
      }finally{jget=original;}
    },tracks);
    assert.deepEqual(collection,[8,'238 треков',true,true,true]);
    const dc=page.locator('.desktop-collection');
    assert.equal(await dc.locator('.dc-tracks').count(),1);
    assert.deepEqual(await dc.locator('.dc-time').allTextContents(),['2,5 часа','46 минут']);
    assert.equal(await dc.locator('.dc-artist .dc-crown').count(),1);
    assert.equal(await dc.locator('.dc-artist').first().locator('.dc-crown path').count(),1);
    assert(await dc.locator('.dc-artist').evaluateAll(cards=>cards.every(card=>{
      const rect=selector=>card.querySelector(selector).getBoundingClientRect();
      const photo=rect('img'),rank=rect('.dc-place'),name=rect('.dc-name'),time=rect('.dc-time');
      return photo.bottom<=rank.top&&rank.bottom<=name.top&&name.bottom<=time.top&&
        [rank,name,time].every(r=>Math.abs(r.left+r.width/2-photo.left-photo.width/2)<1)&&
        getComputedStyle(card.querySelector('.dc-name')).textAlign==='center';
    })));
    assert.equal(await dc.locator('h2 small').first().evaluate(el=>getComputedStyle(el).fontWeight),'400');
    assert(!/волна на двоих|Подкасты и книги|музыки есть цвет|Мой 2026/i.test(await dc.innerText()));
    const title=page.locator('#collection-title');
    const originalClasses=await page.evaluate(()=>{
      const html=document.documentElement,old=html.className;
      html.classList.remove('ymm-solid-mode');html.classList.add('ymm-acrylic-mode','ymm-full-translucent');
      return old;
    });
    assert.equal(await title.evaluate(el=>getComputedStyle(el).backdropFilter),'none');
    await page.evaluate(()=>document.querySelector('#content').scrollTop=160);
    await page.locator('#collection-title.dc-stuck').waitFor({timeout:3000});
    assert(await title.evaluate(el=>{
      const heading=el.getBoundingClientRect(),scroll=document.querySelector('#content').getBoundingClientRect();
      return Math.abs(heading.width-scroll.width)<2&&Math.abs(heading.bottom-scroll.top)<1&&
        getComputedStyle(el).backgroundColor==='rgba(0, 0, 0, 0)'&&getComputedStyle(el).backdropFilter==='none';
    }),'Acrylic uses the main material and scrolls below the header');
    await page.evaluate(()=>document.querySelector('#content').scrollTop=0);
    await page.locator('#collection-title.dc-stuck').waitFor({state:'detached',timeout:3000});
    await page.evaluate(classes=>{document.documentElement.className=classes;},originalClasses);
    await page.evaluate(()=>openAlbum('88'));
    assert(!await title.isVisible());
    const rects=await page.evaluate(()=>['.album-title','.album-menu-button'].map(s=>document.querySelector(s).getBoundingClientRect().toJSON()));
    assert(rects[0].right<=rects[1].left,'album menu has its own column');
    await page.setViewportSize({width:390,height:844});
    await page.evaluate(()=>showSettings());
    assert.equal(await page.locator('[data-settings-category="mobile"]').count(),1);
    assert.equal(await page.locator('[data-setting-key="desktopMaterial"]').count(),0);
    await page.evaluate(()=>openAlbum('88'));
    await page.locator('.album-cover-wrap').click({timeout:3000});
    assert.equal(await page.locator('dialog.album-preview[open]').count(),1);
    await page.keyboard.press('Escape');
    await page.evaluate(()=>{const el=document.getElementById('content');el.scrollTop=el.scrollHeight;});
    await page.waitForTimeout(300);
    const last=await page.locator('.album-tracklist .tr').last().boundingBox();
    const bar=await page.locator('#bar').boundingBox();
    assert(last.y+last.height<=bar.y,'last row must be above the mini-player');
    const longAlbum=await page.evaluate(async()=>{
      const items=Array.from({length:80},(_,i)=>({id:String(300+i),title:'Запись '+i}));
      const data={album:{id:'88',title:'Длинный альбом'},items};
      await renderAlbum('88',null,false,{data});
      $('lst')._showAllRows();
      const row=$('lst').children[45];
      $('content').scrollTop+=row.getBoundingClientRect().top+5;
      const y=row.getBoundingClientRect().top;
      data.album.title='Обновлённое название';
      await renderAlbum('88',null,false,{data});
      const stayed=row.isConnected&&Math.abs(row.getBoundingClientRect().top-y)<1;
      await renderAlbum('88',null,false,{data:{...data,items:items.slice(1)}});
      const target=$('lst').querySelector('[data-id="345"]');
      const anchored=!!target&&Math.abs(target.getBoundingClientRect().top-y)<1;
      return [stayed,anchored];
    });
    assert.deepEqual(longAlbum,[true,true]);
    await page.evaluate(()=>{
      renderTracks($('lst'),window._alb);
      searchCurrentAlbum();
      $('albumTrackSearch').value='Запись 78';
      $('albumTrackSearch').oninput();
    });
    assert.equal(await page.locator('#lst .tr:not([hidden])').count(),1);
    assert.equal(await page.locator('#lst .tr:not([hidden])').getAttribute('data-id'),'378');
    await page.evaluate(()=>openAlbum('a77'));
    assert.equal(await page.locator('.album-title').innerText(),'Сборник');
    assert.match(await page.locator('.shared-summary').innerText(),/1 трек · 1:01 · 20 марта 2026/);
    assert.equal(await page.locator('.album-artist a').getAttribute('href'),'#artist/77');
    assert.equal(await page.locator('.album-tracklist .tr').count(),1);
    const saved=await page.evaluate(async()=>{
      await toggleAlbumLike('a77');await toggleAlbumPin('a77');await loadLibraryEntities();
      return albumLikes.has('a77')&&pinned('album','a77');
    });
    assert(saved);assert.deepEqual(unexpected,[]);
    // Phone-only collection. Exercise the touch path, not mouse dragging.
    await page.evaluate(async tracks=>{
      setArtistShell(false);setHomeShell(false);setSearchShell(false);setLikedShell(false);
      jget=async path=>{
        if(path==='/api/collection/mobile')return {items:[{color:'#51ed0a'}]};
        if(path==='/api/collection/artists')return {items:tracks.map((t,i)=>({...t,position:i+1,name:'Артист '+i}))};
        if(path.startsWith('/api/library?'))return {items:Array.from({length:24},(_,i)=>({...tracks[i%8],id:String(i+1)})),total:239,hasMore:false};
        return {items:[]};
      };
      await showMobileCollection();
    },tracks);
    assert.equal(await page.locator('.collection-liked small').innerText(),'239 треков');
    assert.equal(await page.locator('.collection-liked small').evaluate(el=>getComputedStyle(el).fontSize),'16px');
    assert.equal(await page.locator('.collection-mobile').evaluate(el=>el.style.getPropertyValue('--music-color')),'#51ed0a');
    const session=await page.context().newCDPSession(page);
    await session.send('Emulation.setTouchEmulationEnabled',{enabled:true});
    async function swipe(selector){
      const rail=page.locator(selector);
      await rail.evaluate(el=>el.scrollIntoView({block:'center'}));
      const rect=await rail.boundingBox();
      const touch=(type,x)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:x?[{x,y:rect.y+rect.height/2}]:[]});
      await touch('touchStart',305);
      for(let x=282;x>40;x-=30)await touch('touchMove',x);
      await touch('touchEnd');
      await page.waitForFunction(s=>document.querySelector(s)?.scrollLeft>30,selector,{timeout:2500});
    }
    await swipe('#collectionLikedPreview');
    await swipe('.collection-artists .row');
    await page.evaluate(async()=>{await showList('/api/library','Мне нравится');$('content').scrollTop=640;});
    await page.locator('.liked-page.collapsed').waitFor({timeout:3000});
    const layout=await page.evaluate(()=>['.liked-toolbar','.liked-tools','.liked-tr .tcbox','.liked-tr .mbtn','.liked-tr'].map(s=>document.querySelector(s).getBoundingClientRect().toJSON()));
    assert.equal(layout[0].bottom,layout[1].top);
    assert.equal(layout[2].width,52);
    assert(Math.abs(layout[3].y+layout[3].height/2-layout[4].y-layout[4].height/2)<1);
    await swipe('.liked-filters');
    await page.locator('.liked-find').click();
    await page.locator('#likedSearch').fill('Трек 5');
    assert.equal(await page.locator('.liked-tr').count(),3);
    await page.locator('.liked-find').click();
    await page.evaluate(items=>{queue=items;qi=1;updateNow();},tracks);
    const finger=(type,y)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:y?[{x:100,y}]:[]});
    const mini=await page.locator('#bar').boundingBox();
    const startY=mini.y+25;
    await finger('touchStart',startY);
    await finger('touchMove',startY-95);
    await finger('touchMove',startY-150);
    await page.locator('#full.mobile-dragging').waitFor({timeout:2000});
    const lifted=await page.locator('#bar').boundingBox();
    assert(lifted.y<mini.y-100);
    await finger('touchMove',startY-10);
    await finger('touchEnd');
    await page.locator('#full').waitFor({state:'hidden',timeout:2000});
    await finger('touchStart',startY);
    await finger('touchMove',startY-150);
    await finger('touchMove',startY-365);
    await finger('touchEnd');
    await page.locator('#full.on:not(.mobile-dragging):not(.mobile-returning)').waitFor({timeout:2000});
    assert(Math.abs((await page.locator('#full').boundingBox()).y)<1);
    const art=await page.locator('#full .f-cover').first().boundingBox();
    await finger('touchStart',art.y+24);
    await finger('touchMove',art.y+94);
    await finger('touchMove',art.y+224);
    await finger('touchEnd');
    await page.locator('#full').waitFor({state:'hidden',timeout:2000});
    await page.evaluate(items=>{queue=Array.from({length:40},(_,i)=>items[i%items.length]);qi=0;openQueue();},tracks);
    assert.equal(await page.locator('#sheet .qhint,#queueList [draggable=true]').count(),0);
    // Measure the touch target after the bottom sheet has finished sliding in.
    await page.locator('#sheet').evaluate(el=>Promise.all(el.getAnimations().map(anim=>anim.finished)));
    const list=await page.locator('#queueList').boundingBox();
    assert(await page.evaluate(y=>!!document.elementFromPoint(100,y)?.closest('#queueList'),list.y+list.height-45),JSON.stringify(list));
    await finger('touchStart',list.y+list.height-45);
    for(let y=list.height-65;y>35;y-=22)await finger('touchMove',list.y+y);
    await finger('touchEnd');
    await page.waitForFunction(()=>document.querySelector('#sheet.on #queueList')?.scrollTop>60,null,{timeout:2500});
    assert.equal(await page.evaluate(()=>qi),0);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
