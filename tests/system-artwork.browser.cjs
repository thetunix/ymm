const assert=require('node:assert/strict'),fs=require('node:fs');
const {chromium}=require('C:/Users/Tunix/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const source=fs.readFileSync(require.resolve('../public/js/app.js'),'utf8');
const local=source.slice(source.indexOf('function isLocalCover('),source.indexOf('function fullCover('));
const media=source.slice(source.indexOf('function msArtworkUrl('),source.indexOf('function updatePos('));
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    const context=await browser.newContext();
    await context.addCookies([{name:'session',value:'test-only',url:'https://artwork.test'}]);
    const page=await context.newPage(),requests=[];
    let png;
    await page.route('https://artwork.test/**',async route=>{
      const req=route.request(),url=new URL(req.url());requests.push({path:url.pathname,query:url.search,cookie:req.headers().cookie||''});
      if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Artwork fixture</title>'});
      if(url.pathname==='/api/cover/slow')await new Promise(resolve=>setTimeout(resolve,150));
      if(url.pathname==='/api/cover/broken')return route.fulfill({status:404,body:'missing'});
      return route.fulfill({contentType:'image/png',body:png});
    });
    await page.goto('https://artwork.test/');
    png=Buffer.from(await page.evaluate(()=>{
      const c=document.createElement('canvas');c.width=320;c.height=160;
      const ctx=c.getContext('2d');ctx.fillStyle='#ed1919';ctx.fillRect(0,0,320,160);
      return c.toDataURL('image/png').split(',')[1];
    }),'base64');
    await page.evaluate(()=>{
      window.published=[];
      window.MediaMetadata=class{constructor(value){Object.assign(this,value);}};
      Object.defineProperty(navigator,'mediaSession',{value:{set metadata(value){window.published.push(value);},get metadata(){return window.published.at(-1);}},configurable:true});
    });
    await page.addScriptTag({content:local+'\n'+media});
    const blob=await page.evaluate(async()=>{
      const c=document.createElement('canvas');c.width=320;c.height=160;
      const ctx=c.getContext('2d');ctx.fillStyle='#ed1919';ctx.fillRect(0,0,320,160);
      const data=await new Promise(resolve=>c.toBlob(resolve,'image/png'));
      const url=URL.createObjectURL(data);
      if(msArtworkUrl(url)!==url)throw new Error('blob artwork must not use server proxy');
      updateMediaSession({id:'local',title:'Local uploaded track',artist:'Artist',cover:url,customCover:true,coverHd:'/wrong-cover'});
      return url;
    });
    await page.waitForFunction(()=>navigator.mediaSession.metadata.artwork[0]?.src.startsWith('data:image/jpeg;base64,'));
    const dimensions=await page.evaluate(async()=>{
      const art=navigator.mediaSession.metadata.artwork[0],image=new Image();image.src=art.src;await image.decode();
      const c=document.createElement('canvas');c.width=c.height=1;const ctx=c.getContext('2d');ctx.drawImage(image,0,0,1,1);
      return {width:image.naturalWidth,height:image.naturalHeight,sizes:art.sizes,type:art.type,pixel:[...ctx.getImageData(0,0,1,1).data],title:navigator.mediaSession.metadata.title};
    });
    assert.equal(dimensions.width,512);assert.equal(dimensions.height,512);assert.equal(dimensions.sizes,'512x512');assert.equal(dimensions.type,'image/jpeg');assert(dimensions.pixel[0]>200&&dimensions.pixel[1]<40);assert.equal(dimensions.title,'Local uploaded track');
    assert(!requests.some(x=>x.query.includes('blob')),'local artwork must never leave device');
    await page.evaluate(()=>updateMediaSession({id:'upload',title:'Server uploaded cover',cover:'/api/cover/upload?v=1',customCover:true}));
    await page.waitForFunction(()=>navigator.mediaSession.metadata.title==='Server uploaded cover'&&navigator.mediaSession.metadata.artwork[0]?.type==='image/jpeg');
    assert(requests.find(x=>x.path==='/api/cover/upload').cookie.includes('session=test-only'),'authenticated cover loaded with cookies before system handoff');
    await page.evaluate(()=>{
      updateMediaSession({id:'slow',title:'OLD',cover:'/api/cover/slow'});
      updateMediaSession({id:'none',title:'NEW without artwork',cover:''});
    });
    await page.waitForFunction(()=>mediaArtworkPending.size===0);
    assert.equal(await page.evaluate(()=>navigator.mediaSession.metadata.title),'NEW without artwork');
    assert.equal(await page.evaluate(()=>navigator.mediaSession.metadata.artwork.length),0,'previous track artwork must not return after switch');
    await page.evaluate(()=>updateMediaSession({id:'broken',title:'Broken image track',cover:'/api/cover/broken'}));
    await page.waitForFunction(()=>mediaArtworkPending.size===0);
    assert.equal(await page.evaluate(()=>navigator.mediaSession.metadata.title),'Broken image track','failed cover must not remove track metadata');
    await page.evaluate(url=>URL.revokeObjectURL(url),blob);
    console.log('System artwork: local blob, authenticated custom cover, real 512px JPEG, stale load and missing image PASS (Chromium, not physical iPhone)');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
