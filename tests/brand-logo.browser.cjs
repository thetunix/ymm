'use strict';
// On a synthetic account only. The existing offline harness rejects all external requests.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium,webkit}=require(process.env.YMM_PLAYWRIGHT||'playwright');
const {setup}=require('./mobile-home-stage.browser.cjs');
const shots=process.env.YMM_LOGO_SCREENSHOTS;
const artwork=require('../icons.json').find(i=>i.id==='navigationMyVibe_xs');
const originalMap=artwork?{[artwork.id]:{v:artwork.viewBox||'0 0 24 24',p:artwork.svg.replace(/^<svg[^>]*>/i,'').replace(/<\/svg>\s*$/i,'').trim()}}:{};
async function test(browser,profile,width,mode) {
 const {ctx,pg,errors}=await setup(browser,profile),mobile=profile!=='desktop',height=mobile?844:900;
 try{
  await pg.setViewportSize({width,height});await pg.emulateMedia({colorScheme:mode==='light'?'light':'dark'});
  if(!mobile)await pg.addInitScript(acrylic=>{window.ymmDesktop={setWindowMaterial:async()=>{},getDataDirectory:async()=>({path:'test',sessions:1})};localStorage.setItem('ymm.setting.desktopMaterial',acrylic?'1':'0');localStorage.setItem('ymm.setting.desktopFullTranslucent',acrylic?'1':'0');},mode==='glass');
  // Exercise the current bundled glyph rather than just the JavaScript fallback.
  await pg.route('**/js/original-icons.js*',r=>r.fulfill({contentType:'text/javascript',body:'window.YM_ORIGINAL_ICONS='+JSON.stringify(originalMap)+';'}));
  // A speculative fetch can precede the head script; sample at app execution instead.
  const appSource=fs.readFileSync(path.join(__dirname,'../public/js/app.js'),'utf8');
  await pg.route('**/js/app.js*',r=>r.fulfill({contentType:'text/javascript',body:"window.__brandAtAppStart=document.documentElement.hasAttribute('data-yandex-wordmark');\n"+appSource}));
  const brandAtAppStart=()=>pg.evaluate(()=>window.__brandAtAppStart);
  const settings=pg.locator((mobile?'#nav':'#side')+' [data-v=settings]'),brand=pg.locator('#brandLogo'),sample=pg.locator('#settingsBrandPreview .brand-lockup'),select=pg.locator('[data-setting-key=brandLogoStyle] select');
  async function pick(){await pg.locator('[data-settings-filter=appearance]').click();await select.scrollIntoViewIfNeeded();}
  async function verify(classic){
   assert.equal(await select.inputValue(),classic?'1':'0');assert.equal(await sample.isVisible(),true);
   assert.equal(await sample.locator('.brand-ymm-name').isVisible(),!classic);
   assert.equal(await sample.locator('.logo-copy').isVisible(),classic);
   assert.equal(await brand.isVisible(),!mobile,'use the same navigation breakpoint as before');
   if(!mobile){assert.equal(await brand.locator('.brand-ymm-name').isVisible(),!classic);assert.equal(await brand.locator('.logo-copy').isVisible(),classic);}
   const info=await sample.evaluate(el=>{
    const css=node=>getComputedStyle(el.querySelector(node)),mark=css('.brand-ymm-mark'),word=css('.brand-ymm-name'),bounds=el.getBoundingClientRect();
    return {image:mark.maskImage||mark.webkitMaskImage,word:el.querySelector('.brand-ymm-name').textContent,font:word.fontFamily,loaded:document.fonts.check('900 28px "YSMusic-HeadlineBold"'),width:bounds.width,height:bounds.height,left:bounds.left,right:bounds.right,viewport:innerWidth,overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+1};
   });
   assert.equal(info.word,'YMM');assert.match(info.image,/\/img\/startup-logo\.svg/);assert.match(info.font,/YSMusic-HeadlineBold/);assert.ok(info.loaded);assert.ok(info.width>=64&&info.width<165&&info.height===34);assert.ok(info.left>=0&&info.right<=info.viewport+1&&!info.overflow);
  }
  await pg.goto('https://ymm.test/');await pg.locator('.home-quicks').waitFor();
  await pg.evaluate(()=>document.fonts.ready);assert.equal(await brandAtAppStart(),false);
  if(!mobile){assert.equal(await brand.getAttribute('aria-label'),'Перейти в Мою волну');assert.equal(await brand.locator('.brand-ymm-name').isVisible(),true);
   if(shots&&width===1440&&mode==='dark')await pg.screenshot({path:path.join(shots,'YMM-logo-desktop-1440.png')});}
  await settings.click();await pick();await pg.evaluate(()=>document.fonts.ready);await verify(false);
  if(shots&&mobile&&width===390){await pg.locator('#settingsSearch').fill('Логотип приложения');await pg.locator('#settingsBrand').scrollIntoViewIfNeeded();await pg.screenshot({path:path.join(shots,'YMM-logo-settings-390.png')});}
  await select.selectOption('1');await verify(true);
  assert.equal(await pg.evaluate(()=>localStorage.getItem('ymm.setting.brandLogoStyle')),'1');
  if(!mobile){
   // Compare the opted-in logo with the exact original DOM, in place, at the same resolution.
   await pg.mouse.move(width-2,2);
   const screenshot=await brand.screenshot({animations:'disabled'});
   await brand.evaluate(button=>{const current=button.firstElementChild,legacyIcon=current.querySelector('.lc').cloneNode(true),copy=current.querySelector('.logo-copy').cloneNode(true);window.__savedLockup=current;button.replaceChildren(legacyIcon,copy);});
   const baseline=await brand.screenshot({animations:'disabled'});
   await brand.evaluate(button=>{button.replaceChildren(window.__savedLockup);delete window.__savedLockup;});
   assert.ok(screenshot.equals(baseline),'opt-in logo visually identical to the previous logo');
  }
  await pg.reload();await pg.locator('#settingsPage').waitFor();await pick();await verify(true);assert.equal(await brandAtAppStart(),true,'old preference active before app JS starts');
  await select.selectOption('0');await verify(false);
  await pg.reload();await pg.locator('#settingsPage').waitFor();await pick();await verify(false);assert.equal(await brandAtAppStart(),false);
  if(!mobile){await brand.focus();await pg.keyboard.press('Enter');await pg.locator('.home-quicks').waitFor();}
  assert.deepEqual(errors,[]);console.log('PASS',profile,width,mode,'default, picker, pre-paint, reload, legacy and dimensions');
  if(shots&&!mobile&&width===1440&&mode==='dark'){
   // Isolate the same DOM and authored CSS from the black app canvas.
   const print=await ctx.newPage(),pub=path.join(__dirname,'../public');
   const font=fs.readFileSync(path.join(pub,'fonts/YSMusic-HeadlineBold.woff2')).toString('base64');
   const mark=fs.readFileSync(path.join(pub,'img/startup-logo.svg')).toString('base64');
   const markup=await brand.locator('.brand-lockup').evaluate(el=>el.outerHTML);
   const css=fs.readFileSync(path.join(pub,'css/app.css'),'utf8').split('.brand-lockup{display:inline-flex')[1].split('html[data-yandex-wordmark]')[0];
   await print.setContent('<style>@font-face{font-family:YSMusic-HeadlineBold;src:url(data:font/woff2;base64,'+font+') format("woff2");font-weight:700 900}'+
    ':root{--font-headline:YSMusic-HeadlineBold,sans-serif}body{margin:0}.brand-lockup{display:inline-flex'+css.replaceAll('/img/startup-logo.svg','data:image/svg+xml;base64,'+mark)+
    '.brand-lockup{position:absolute;top:8px;left:8px;transform:scale(8);transform-origin:top left}</style>'+markup);
   await print.evaluate(()=>document.fonts.ready);await print.locator('.brand-lockup').screenshot({omitBackground:true,path:path.join(shots,'YMM-wordmark-transparent.png')});await print.close();
  }
 }finally{await ctx.close();}
}
(async()=>{if(shots)fs.mkdirSync(shots,{recursive:true});const engine=process.env.YMM_BROWSER==='webkit'?webkit:chromium,browser=await engine.launch({headless:true,...(engine===chromium&&process.env.YMM_CHROMIUM?{executablePath:process.env.YMM_CHROMIUM}:{})});
 try{await Promise.all([['desktop',1440,'dark'],['desktop',960,'glass'],['desktop',1200,'light'],['iphone',390,'dark'],['android',320,'dark']].map(args=>test(browser,...args)));}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
