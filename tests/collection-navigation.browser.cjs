'use strict';
// Exercise the real app shell and browser navigation, with a deterministic offline catalog.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {chromium}=require(process.env.YMM_PLAYWRIGHT||'playwright');
const origin='https://ymm.test',root=path.join(__dirname,'../public');
async function run(){
  const browser=await chromium.launch({executablePath:process.env.YMM_CHROMIUM});
  try{
    const p=await browser.newPage({viewport:{width:1200,height:800},reducedMotion:'reduce'});
    p.setDefaultTimeout(15000);p.setDefaultNavigationTimeout(60000);
    const errors=[];p.on('pageerror',e=>errors.push(String(e)));
    const ids=Array.from({length:27},(_,i)=>String(101+i));
    await p.route('**/*',async r=>{
      const u=new URL(r.request().url());if(u.origin!==origin)return r.abort();
      if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:true,...(u.pathname==='/api/me'?{me:{uid:'71',name:'Offline fixture'},stats:{}}:{items:[],ids:[],blocks:[]})}});
      const file=path.join(root,u.pathname==='/'?'app.html':u.pathname);
      try{await fs.access(file);}catch{return r.fulfill({status:404});}
      return r.fulfill({path:file});
    });
    await p.goto(origin+'/#settings',{waitUntil:'domcontentloaded'});
    await p.locator('.settings-page').first().waitFor({state:'attached',timeout:15000});
    assert(await p.locator('#impbtn').evaluate(el=>el.hidden),'server listener cannot import a shared backup');
    assert.deepEqual(await p.evaluate(()=>{
      const previous=me;
      try{
        me={admin:true};const owner=canImportBackup();
        me={admin:false};const listener=canImportBackup();
        window.ymmIOS={};const local=canImportBackup();
        return [owner,listener,local];
      }finally{me=previous;delete window.ymmIOS;}
    }),[true,false,true]);
    // Intercept the app's catalog boundary: no remote accounts, downloads or native services.
    await p.evaluate(ids=>{
      const artist=id=>({id:String(id),name:'Artist '+id});
      const album=id=>({id:String(id),title:'Album '+id,artist:'Artist 7',artistId:'7',artistList:[artist(7)]});
      const real=jget;
      window.audit={delayed:false,failIndex:false,failDetail:false,requests:[],waiting:null};
      jget=async function(path){
        const u=new URL(path,location.origin),id=u.searchParams.get('id'),a=window.audit;
        let result;
        if(u.pathname==='/api/library/entities')result={albums:ids,artists:ids};
        else if(u.pathname==='/api/album')result=a.failDetail&&id==='103'?{ok:false}:{album:album(id),items:[]};
        else if(u.pathname==='/api/artist')result={info:{artist:artist(id)}};
        else if(u.pathname==='/api/artist/tracks')result={items:[],hasMore:false};
        else if(u.pathname==='/api/artist/albums'){
          const i=Number(u.searchParams.get('page'));a.requests.push(i);
          result=i===1&&a.failIndex?{ok:false}:{items:[album(300+i)],hasMore:i<1,total:2};
        }else if(u.pathname==='/api/chart')result={chart:{title:'Late chart',items:[]}};
        else return real(path);
        if(a.delayed&&['/api/chart','/api/artist/tracks','/api/artist/albums'].includes(u.pathname)){
          await new Promise(resolve=>{a.waiting=resolve;});
        }
        return {ok:true,...result};
      };
    },ids);

    // A slow success must not rewrite a newer route's DOM or current chart.
    for(const view of ['chart','tracks','albums']){
      await p.evaluate(view=>{
        window.audit.delayed=true;
        const id='7';
        window.audit.pending=view==='chart'?renderChart(id):view==='tracks'?renderArtistTracks(id,'Artist 7'):renderArtistAlbums(id);
      },view);
      await p.waitForFunction(()=>window.audit.waiting);
      await p.evaluate(async()=>{
        go('settings');const a=window.audit;a.delayed=false;a.waiting();a.waiting=null;
        await a.pending;
      });
      assert(await p.locator('.settings-page').count(),view+' late response replaced settings');
    }
    for(const view of ['albums','artists']){
      await p.evaluate(view=>{window.audit.failDetail=view==='albums';return showCollectionEntities(view);},view);
      const grid=p.locator('.collection-entities'),more=p.getByRole('button',{name:'Загрузить ещё',exact:true});
      await grid.locator('.card').first().waitFor();
      assert.equal(await grid.locator('.card').count(),view==='albums'?23:24);
      await more.click();
      await grid.getByText((view==='albums'?'Album ':'Artist ')+'127',{exact:true}).waitFor();
      if(view==='albums'){
        await p.evaluate(()=>{window.audit.failDetail=false;});
        await p.getByRole('button',{name:'Повторить загрузку',exact:true}).click();
      }
      await p.waitForFunction(()=>document.querySelectorAll('.collection-entities .card').length===27);
      assert.deepEqual(await grid.locator('.card b').allTextContents(),ids.map(id=>(view==='albums'?'Album ':'Artist ')+id));
      assert(!await more.isVisible());
    }
    // A temporary API error must keep the same next page and make the retry reachable.
    await p.evaluate(()=>{window.audit.requests=[];window.audit.failIndex=true;return renderArtistAlbums('7');});
    const retry=p.locator('#discographyGrid').getByRole('button',{name:'Повторить загрузку'});
    await retry.waitFor();
    await p.evaluate(()=>{window.audit.failIndex=false;});
    await retry.click();
    await p.locator('#discographyGrid').getByText('Album 301',{exact:true}).waitFor();
    assert.deepEqual(await p.evaluate(()=>window.audit.requests),[0,1,1]);
    // A truncated pasted fragment must not throw before the startup router completes.
    await p.evaluate(()=>{history.replaceState(null,'','#%');router();});
    assert.equal(await p.evaluate(()=>location.hash),'#home');
    assert.deepEqual(errors,[]);
    console.log('PASS: stale navigation, 27 saved entities and ordered retry, discography retry, malformed fragment.');
  }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
