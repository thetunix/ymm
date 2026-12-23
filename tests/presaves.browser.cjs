'use strict';
// Browser entry points. All traffic is intercepted before it can leave the fixture.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.YMM_PLAYWRIGHT||'playwright');
const root=path.resolve(__dirname,'../public'),plain={id:'80321',name:'Тестовый исполнитель'};
const sample={id:'812345',title:'Тестовый анонс',type:'single',artist:plain.name,artistId:plain.id,artistList:[plain],releaseDate:'2030-10-25T00:00:00+03:00'};
const prior={...sample,id:'700',title:'Старый альбом',releaseDate:'2020-01-01',available:true};
async function run(browser,width){
 const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'}),writes=[],media=[],errors=[],albums=[],details=[],listCalls=[];
 let selected=false,release=false,denied=0,selectionKnown=true,delayMutation=null,delayList=null,readError=0;
 const upcoming=()=>({...sample,upcoming:true,available:false,presaved:selectionKnown?selected:null});
 const official=()=>({...sample,available:true});
 page.on('pageerror',e=>errors.push(String(e)));
 try{
  await page.route('**/*',async r=>{
    const u=new URL(r.request().url()),p=u.pathname,m=r.request().method();
    if(r.request().resourceType()==='media'||p.startsWith('/api/stream')||p.startsWith('/api/download')){media.push(p);return r.abort();}
    if(u.hostname==='raw.githubusercontent.com'&&p.endsWith('.json'))return r.fulfill({json:{},headers:{'access-control-allow-origin':'*'}});
    if(u.hostname!=='ymm.test')return r.abort();
    if(p==='/api/img')return r.fulfill({path:path.join(root,'img/heart.png')});
    if(p==='/api/vibe-shader')return r.fulfill({path:path.join(root,'js/vibe-shader.json')});
    if(p==='/api/presaves'){
      assert.equal(u.searchParams.get('account'),'42');
      if(m==='GET'){
        listCalls.push(1);const snapshot=release?{upcoming:[],released:[official()]}:{upcoming:selected?[{...upcoming(),presaved:true}]:[],released:[]};
        if(delayList){const d=delayList;delayList=null;await d;}
        if(readError)return r.fulfill({status:readError,json:{ok:false,error:'Тест: доступ ограничен'}});
        return r.fulfill({json:{ok:true,...snapshot}});
      }
      assert.equal(u.searchParams.get('id'),sample.id);writes.push(m);
      if(delayMutation){const d=delayMutation;delayMutation=null;await d;}
      if(denied)return r.fulfill({status:denied,json:{ok:false,error:'Региональное ограничение пресейва'}});
      selected=m==='POST';return r.fulfill({json:{ok:true,id:sample.id,presaved:selected}});
    }
    if(p==='/api/artist'){
      details.push(u.searchParams.get('id'));
      return r.fulfill({json:{ok:true,info:{artist:plain,upcomingAlbum:release?null:upcoming(),albums:release?[official(),prior]:[prior],popularTracks:[],alsoAlbums:[],similar:[]}}});
    }
    if(p==='/api/album'){
      albums.push(u.searchParams.get('id'));return r.fulfill({json:{ok:true,album:release?official():upcoming(),items:[]}});
    }
    if(p.startsWith('/api/')){
      const data={'/api/me':{me:{uid:'42',name:'Тест'},stats:{}},'/api/artist/familiar':{collection:[],wave:[]},'/api/searchall':{albums:[upcoming()],artists:[],tracks:[]}}[p]||{items:[],ids:[],blocks:[],hasMore:false};
      return r.fulfill({json:{ok:true,...data}});
    }
    const filename=path.join(root,p==='/'?'app.html':p);
    return r.fulfill(fs.existsSync(filename)&&fs.statSync(filename).isFile()?{path:filename}:{status:404});
  });
  await page.goto('https://ymm.test/');await page.waitForSelector('.home-quicks');
  await page.evaluate(id=>openArtist(id),plain.id);
  const card=page.locator('#artRelease [data-presave-card]'),btn=card.getByRole('button');
  await card.waitFor();assert.match(await card.innerText(),/25 октября 2030/);
  assert.equal(await btn.getAttribute('aria-pressed'),'false');assert.equal(await card.locator('a,[onclick]').count(),0);
  await card.locator('strong').click();await page.evaluate(id=>{openAlbum(id);playAlbum(id);},sample.id);
  assert.deepEqual(albums,[]);assert.deepEqual(writes,[]);
  // Repeated clicks while one request is outstanding cannot send another mutation or optimistic success.
  let unblock;delayMutation=new Promise(r=>unblock=r);
  await btn.click();await page.waitForFunction(()=>document.querySelector('[data-presave-action]').disabled);
  await page.evaluate(()=>document.querySelector('[data-presave-action]').click());
  assert.equal(await btn.getAttribute('aria-pressed'),'false');unblock();
  await page.waitForFunction(()=>document.querySelector('[data-presave-action]').getAttribute('aria-pressed')==='true');
  assert.deepEqual(writes,['POST']);assert.equal(selected,true);
  // A 451 preserves selection and serves an honest error.
  denied=451;await btn.click();await page.waitForFunction(()=>!document.querySelector('[data-presave-action]').disabled);
  assert.equal(await btn.getAttribute('aria-pressed'),'true');assert.equal(selected,true);denied=0;
  // Collection membership is server state, and refreshes after explicit removal.
  await page.evaluate(()=>go('collection'));
  const saved=page.locator('.desktop-collection [data-presave-action]');await saved.waitFor();assert.equal(await saved.getAttribute('aria-pressed'),'true');
  await saved.click();await page.getByText('Пока нет предстоящих релизов в пресейвах.').waitFor();
  assert.equal(selected,false);assert.deepEqual(writes,['POST','DELETE','DELETE']);
  // Unknown is not false: after an error the retry button reads, it cannot write.
  selectionKnown=false;readError=403;
  await page.reload();await page.evaluate(id=>openArtist(id),plain.id);await card.waitFor();
  await page.getByRole('button',{name:'Проверить, сохранён ли релиз'}).waitFor();
  const count=writes.length;await btn.click();assert.equal(writes.length,count);
  readError=0;await btn.click();await page.getByRole('button',{name:'Сохранить релиз при выходе'}).waitFor();
  await btn.click();await page.waitForFunction(()=>document.querySelector('[data-presave-action]').getAttribute('aria-pressed')==='true');selectionKnown=true;
  // After restart the original account's true selection is reflected.
  await page.reload();await page.evaluate(id=>openArtist(id),plain.id);await card.waitFor();
  assert.equal(await btn.getAttribute('aria-pressed'),'true');
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await card.waitFor();assert.deepEqual(albums,[]);
  release=true;await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  const unlocked=page.locator(width<900?'#artRelease .artist-mob-release button':'#artRelease .art-release').filter({hasText:sample.title});
  await unlocked.waitFor();assert.equal(await card.count(),0);assert.deepEqual(albums,[]);await unlocked.click();
  await page.waitForSelector('.album-page');assert.ok(albums.includes(sample.id));
  await page.evaluate(()=>go('collection'));await page.getByRole('heading',{name:'Уже вышли'}).waitFor();
  assert.equal(await page.locator('.desktop-collection [data-album="812345"]').count(),1);
  // A standalone catalog card also refreshes itself without requesting the prerelease track list.
  release=false;await page.evaluate(a=>{document.getElementById('content').innerHTML=albumCard(a);},upcoming());
  await page.locator('#content [data-presave-card]').waitFor();const beforeCatalog=albums.length;
  release=true;await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await page.locator('#content [data-album="812345"]').waitFor();assert.equal(albums.length,beforeCatalog);
  await page.evaluate(()=>go('collection'));await page.getByRole('heading',{name:'Уже вышли'}).waitFor();
  // Switch account during a delayed read: no old private shelf is displayed or mutated.
  release=false;selected=true;let doneRead;delayList=new Promise(r=>doneRead=r);
  const n=listCalls.length;await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await page.waitForFunction(()=>true);for(let i=0;listCalls.length===n&&i<50;i++)await new Promise(r=>setTimeout(r,10));
  assert.ok(listCalls.length>n);await page.evaluate(()=>{me={uid:'43',name:'Другой'};window.dispatchEvent(new Event('focus'));});doneRead();
  await page.waitForFunction(()=>{const el=document.querySelector('[data-presave-owner="42"]');return !el||el.hidden;});
  assert.equal(await page.locator('[data-presave-owner="42"]:visible').count(),0);
  assert.deepEqual(media,[]);assert.deepEqual(errors,[]);console.log(width+'px: announcement first, date, secure add/remove, failure/retry, collection, account change and release handoff passed.');
 }finally{await page.close();}
}
if(require.main===module)(async()=>{const browser=await chromium.launch({executablePath:process.env.YMM_CHROMIUM});try{for(const width of [1440,390])await run(browser,width);}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
