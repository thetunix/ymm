'use strict';
// Point YMM_FORK_MANIFEST and YMM_OWNER_MANIFEST at downloaded JSON files to
// exercise the complete production metadata without fetching any audio.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.YMM_PLAYWRIGHT||'playwright');
const fork=JSON.parse(fs.readFileSync(process.env.YMM_FORK_MANIFEST||path.join(__dirname,'fixtures/fork-library.json'))),
  owned=process.env.YMM_OWNER_MANIFEST?JSON.parse(fs.readFileSync(process.env.YMM_OWNER_MANIFEST)):{};
const publicDir=path.join(__dirname,'../public'),face='5330511',track='u600000001000046',album='a2000000004';
const expected=new Set(fork.sources.flatMap(s=>Object.entries(s.tracks).filter(([id,t])=>
  /^600000001\d{6}$/.test(id)&&t.artists?.some(a=>String(a.id)===face)).map(([id])=>id))).size;
async function check(browser,width){
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'}),audioRequests=[];
  try{
    await page.route('**/*',async r=>{
      const u=new URL(r.request().url()),p=u.pathname;
      if(u.hostname==='raw.githubusercontent.com'&&p.endsWith('.json'))return r.fulfill({json:p.endsWith('/list_v2.json')?fork:owned,headers:{'access-control-allow-origin':'*'}});
      if(r.request().resourceType()==='image'&&u.hostname!=='ymm.test')return r.fulfill({path:path.join(publicDir,'img/heart.png')});
      if(u.hostname!=='ymm.test'){if(p.includes('/tracks/'))audioRequests.push(p);return r.abort();}
      if(p==='/api/img')return r.fulfill({path:path.join(publicDir,'img/heart.png')});
      if(p==='/api/vibe-shader')return r.fulfill({path:path.join(publicDir,'js/vibe-shader.json')});
      if(p.startsWith('/api/')){
        if(p.startsWith('/api/artist')&&!p.endsWith('/familiar'))return r.fulfill({status:404,json:{ok:false,error:'not found'}});
        const data={'/api/me':{me:{uid:'12',name:'Тест'},stats:{}},'/api/artist/familiar':{collection:[],wave:[]},
          '/api/searchall':{tracks:[],artists:[],albums:[]}}[p]||{items:[],ids:[],blocks:[]};
        return r.fulfill({json:{ok:true,...data}});
      }
      const filename=path.join(publicDir,p==='/'?'app.html':p);
      return r.fulfill(fs.existsSync(filename)&&fs.statSync(filename).isFile()?{path:filename}:{status:404});
    });
    await page.goto('https://ymm.test/');await page.waitForSelector('.home-quicks');
    const nav=width<900?'#nav':'#side';await page.locator(nav+' [data-v="mytracks"]').click();
    const card=page.locator('[data-library-artist="'+face+'"]');await card.waitFor();assert.match(await card.innerText(),/FACE/);assert.match(await card.innerText(),new RegExp('\\b'+expected+'\\b'));
    await card.click();await page.waitForSelector('.artist-extras');
    assert.match(await page.locator('#content').innerText(),/FACE/);
    await page.locator('.artist-extras h2').click();
    await page.getByRole('button',{name:'Загруженные',exact:true}).click();
    await page.waitForSelector('#artistUploads .tr');
    assert.equal(await page.evaluate(()=>_rowGroups.get(document.querySelector('#artistUploads')).length),expected);
    assert(await page.locator('#artistUploads .tr .badge').first().textContent()==='ЗАГРУЖЕН');
    await page.locator(nav+' [data-v="search"]').click();
    await page.locator('#q').fill('FACE');await page.waitForSelector('#content .rndc b');
    assert.equal(await page.locator('#content .rndc b').first().textContent(),'FACE');
    await page.locator('#content .rndc').first().click();await page.waitForSelector('[data-album="'+album+'"]');
    await page.locator('[data-album="'+album+'"]').last().click();
    await page.waitForSelector('.tr[data-id="'+track+'"]');assert.match(await page.locator('#content').innerText(),/SLIME/);
    const siblings=await page.locator('.tr[data-id="'+track+'"]').first().innerText();assert.match(siblings,/ПОДРУГА ПОДРУГ/);
    assert.equal(audioRequests.length,0);
    console.log(width+'px: library & search → FACE → '+expected+' uploads → SLIME → ПОДРУГА ПОДРУГ');
  }finally{await page.close();}
}
(async()=>{const browser=await chromium.launch({executablePath:process.env.YMM_CHROMIUM});try{for(const width of [1440,390])await check(browser,width);}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
