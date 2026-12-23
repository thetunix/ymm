import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)('playwright-core');
const proxy=process.env.YMM_TEST_PROXY;
const options={...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{channel:'chrome'}),args:['--mute-audio']};
if(proxy){const u=new URL(proxy);options.proxy={server:u.origin,bypass:'localhost,127.0.0.1'};if(u.username){options.proxy.username=decodeURIComponent(u.username);options.proxy.password=decodeURIComponent(u.password)}}
const browser=await chromium.launch(options);
const base=process.env.SITE_URL||'http://127.0.0.1:8080/';
try {
  const page=await browser.newPage({viewport:{width:1366,height:850},reducedMotion:'reduce'});page.setDefaultTimeout(25000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base,{waitUntil:'domcontentloaded'});
  await page.waitForSelector('#rows .row',{timeout:35000});
  const amount=await page.locator('#amount').innerText();assert.ok(Number(amount.replace(/\D/g,''))>3000,amount);
  assert.ok(await page.locator('#rows .row').count()<42);
  await page.locator('#searchBox').fill('Roach Resort');await page.locator('#rows [data-track-id="592389"]').waitFor();
  await page.locator('#searchBox').fill('несуществующееназвание12345');await page.getByText('Ничего не найдено.',{exact:false}).first().waitFor();
  await page.locator('#searchBox').fill('');await page.locator('#rows').evaluate(b=>b.scrollTop=b.scrollHeight);
  await page.waitForFunction(()=>document.querySelector('#rows').lastElementChild.style.height==='0px');
  for(const n of [1,2,0]){await page.locator('.tabs button').nth(n).click();assert.equal(await page.locator('.tabs button').nth(n).getAttribute('aria-pressed'),'true');assert.equal(await page.locator('.modes button').nth(n).getAttribute('aria-pressed'),'true')}
  assert.equal(await page.locator('#picks .pick').count(),5);
  const wanted=['12','Розовое Вино 2','Нагреваю','Хоум видео','мориарти'];
  assert.deepEqual(await page.locator('#picks .pick>b').allTextContents(),wanted);
  await page.locator('.choices button').nth(1).click();await page.locator('#featureArt').evaluate(e=>e.decode());assert.ok((await page.locator('#featureArt').getAttribute('src')).includes('lyrics'));
  await page.locator('#expandArt').click();assert.ok(await page.locator('#artDialog').isVisible());await page.keyboard.press('Escape');
  await page.locator('.choices button').nth(2).click();await page.locator('#featureArt').evaluate(e=>e.decode());await page.locator('.choices button').first().click();
  await page.locator('#picks .pick').first().click();await page.waitForFunction(()=>document.getElementById('track').textContent==='12');
  await page.locator('#play').click();await page.waitForFunction(()=>document.querySelector('#audio').currentTime>.2,{},{timeout:32000});
  assert.ok(await page.locator('#audio').evaluate(a=>a.duration>160));
  await page.locator('#progress').evaluate(b=>{b.value=650;b.dispatchEvent(new Event('input'))});
  await page.waitForFunction(()=>document.querySelector('#audio').currentTime>31&&!document.querySelector('#audio').paused);
  console.log('Library:',amount,'; selected 12:',await page.locator('#time').innerText(),'of',await page.locator('#duration').innerText());
  await page.locator('#play').click();
  await page.locator('#openQueue').click();assert.ok(await page.locator('#queueList .row').count()>0);
  await page.locator('#closeQueue').click();assert.ok(await page.locator('#openQueue').evaluate(e=>e===document.activeElement));
  await page.locator('#like').click();assert.equal(await page.locator('#like').getAttribute('aria-pressed'),'true');
  await page.locator('#lyricsToggle').click();assert.equal(await page.locator('#words').isVisible(),false);await page.locator('#lyricsToggle').click();
  await page.locator('#picks .pick').last().click();await page.waitForFunction(()=>document.getElementById('track').textContent==='мориарти');
  await page.locator('#play').click();await page.waitForFunction(()=>document.getElementById('audio').currentTime>.2&&document.getElementById('audio').duration>70,{},{timeout:32000});
  console.log('мориарти:',await page.locator('#duration').innerText(),await page.locator('#artistName').innerText());
  await page.locator('#play').click();await page.locator('#player').screenshot({path:(process.env.CAPTURE_DIR||'.')+'/check-desktop.jpg'});
  for(const w of [360,390,500,700,761,830,1024,1440]){
    await page.setViewportSize({width:w,height:850});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+w);
  }
  await page.setViewportSize({width:390,height:844});await page.locator('#featureArt').evaluate(e=>e.decode());
  assert.ok((await page.locator('#featureArt').evaluate(e=>e.currentSrc)).includes('mobile'));
  await page.locator('#burger').click();assert.ok(await page.locator('#menu').isVisible());await page.locator('#menu a').nth(2).click();assert.equal(await page.locator('#burger').getAttribute('aria-expanded'),'false');
  assert.ok(await page.evaluate(()=>document.querySelector('#play').getBoundingClientRect().top>document.querySelector('#sleeve').getBoundingClientRect().bottom));
  await page.locator('#player').screenshot({path:(process.env.CAPTURE_DIR||'.')+'/check-mobile.jpg'});
  await page.emulateMedia({reducedMotion:'no-preference'});await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));await page.mouse.wheel(0,840);
  await page.waitForFunction(()=>scrollY>250&&getComputedStyle(document.querySelector('.page-progress i')).transform!=='matrix(0, 0, 0, 1, 0, 0)');
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.waitForFunction(()=>matchMedia('(prefers-reduced-motion: reduce)').matches&&!document.documentElement.classList.contains('has-motion'),{},{timeout:5000});
  assert.deepEqual(errors,[]);
  console.log('Desktop/mobile: search, virtual list, filters, tracks, queue, likes, seek, slides, zoom, breakpoints, scroll and reduced motion passed.');
}finally{await browser.close()}
