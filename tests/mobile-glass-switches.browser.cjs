'use strict';
// Exercise actual settings, EQ and track menu in an offline synthetic account.
// This is a browser/device emulation regression, not a physical iPhone test.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const pw=require(process.env.YMM_PLAYWRIGHT||'playwright'),{setup}=require('./mobile-home-stage.browser.cjs');
const engine=process.env.YMM_TEST_ENGINE||'chromium',capture=process.env.YMM_SWITCH_CAPTURES,base=process.env.YMM_SWITCH_BASELINE_CSS;
const profiles=[
 {name:'iphone-dark',profile:'iphone',mobile:true,w:393,h:852,theme:'dark'},
 {name:'iphone-light',profile:'iphone',mobile:true,w:375,h:812,theme:'light'},
 {name:'iphone-landscape',profile:'iphone',mobile:true,w:844,h:390,theme:'dark'},
 {name:'android-small',profile:'android',mobile:true,w:360,h:800,theme:'dark'},
 {name:'android-tablet',profile:'android',mobile:true,w:1024,h:768,theme:'light'},
 {name:'windows',profile:'desktop',mobile:false,w:1440,h:900,theme:'dark'},
 {name:'windows-narrow',profile:'desktop',mobile:false,w:375,h:812,theme:'light'},
 {name:'windows-touch',profile:'iphone',mobile:false,w:390,h:844,theme:'dark'},
];
const desktopUA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
async function metrics(locator,pseudo){return locator.evaluate((e,p)=>{
 const t=getComputedStyle(e),s=getComputedStyle(e,p),b=e.getBoundingClientRect();return {w:parseFloat(t.width),h:parseFloat(t.height),renderedW:b.width,renderedH:b.height,left:b.left,right:b.right,thumbW:parseFloat(s.width),thumbH:parseFloat(s.height),transform:s.transform,bg:t.backgroundColor,thumbBg:s.backgroundImage,border:t.borderTopColor,opacity:t.opacity,transition:s.transitionDuration,focus:e.matches(':focus-visible'),outline:t.outlineStyle,outlineWidth:t.outlineWidth,filter:s.filter,backdrop:s.backdropFilter};
},pseudo);}
const near=(x,v)=>Math.abs(x-v)<1;
const checkState=(m,modern,kind,on)=>{
 const [w,h,knobW,knobH,delta]=modern?(kind==='sheet'?[50,26,26,20,18]:[56,30,28,24,22]):kind==='eq'?[46,28,24,24,18]:kind==='sheet'?[38,22,18,18,16]:[42,23,15,15,19];
 assert.ok(near(m.w,w)&&near(m.h,h),`${kind} track ${JSON.stringify(m)}`);
 assert.ok(near(m.thumbW,knobW)&&near(m.thumbH,knobH),`${kind} knob ${JSON.stringify(m)}`);
 if(on)assert.ok(m.transform.includes(`, ${delta}, 0)`),`${kind} on thumb ${m.transform}`);
 else assert.ok(m.transform==='none'||m.transform==='matrix(1, 0, 0, 1, 0, 0)',`${kind} off thumb ${m.transform}`);
 if(modern){assert.match(m.thumbBg,/gradient/);assert.equal(m.filter,'none');assert.ok(m.backdrop===undefined||m.backdrop==='none');}
};
async function run(browser,p){
 const {ctx,pg,errors}=await setup(browser,p.profile,{colorScheme:p.theme,...(!p.mobile?{userAgent:desktopUA}:{})});
 const modern=p.mobile&&!base;
 if(base)await pg.route(u=>u.pathname==='/css/app.css',r=>r.fulfill({path:base,contentType:'text/css'}));
 try{
  await pg.setViewportSize({width:p.w,height:p.h});
  await pg.addInitScript(mobile=>{if(!mobile)window.ymmDesktop={setWindowMaterial:async()=>{},getDataDirectory:async()=>({path:'C:\\Example\\Music',sessions:1})};localStorage.setItem('ymm.setting.waveCoverColor','0');localStorage.setItem('ymm.setting.waveMotion','1');localStorage.setItem('ymm.setting.waveLite','0');},p.mobile);
  await pg.goto('https://ymm.test/');await pg.locator('.home-quicks').waitFor();await pg.evaluate(()=>document.fonts.ready);
  assert.equal(await pg.evaluate(()=>document.documentElement.classList.contains('ymm-mobile-cover-gestures')),p.mobile,'platform identity, not viewport');
  await pg.evaluate(()=>showSettings());await pg.locator('#settingsPage').waitFor();
  const row=pg.locator('[data-setting-key=waveCoverColor]'),input=row.locator('input'),copy=row.locator('.setting-copy');
  const on=pg.locator('[data-setting-key=waveMotion] input');await row.scrollIntoViewIfNeeded();
  checkState(await metrics(input,'::after'),modern,'settings',false);checkState(await metrics(on,'::after'),modern,'settings',true);
  if(modern){const hit=await row.boundingBox(); assert.ok(hit.height>=48,'full-row touch target');}
  if(capture&&p.name.startsWith('iphone-')&&p.w<500){
   fs.mkdirSync(capture,{recursive:true});
   await row.evaluate(e=>{for(let p=e.parentElement;p;p=p.parentElement){if(!/auto|scroll/.test(getComputedStyle(p).overflowY))continue;p.scrollTop+=e.getBoundingClientRect().top-p.getBoundingClientRect().top-50;break;}});
   await pg.screenshot({path:path.join(capture,p.name+'-'+(base?'before':'after')+'.png')});
  }
  if(process.env.YMM_SWITCH_VISUAL_ONLY)return;
  // Clicking the label changes the native checkbox via the existing settings handler.
  if(p.mobile)await copy.tap();else await copy.click();assert.equal(await input.isChecked(),true);
  assert.equal(await pg.evaluate(()=>localStorage.getItem('ymm.setting.waveCoverColor')),'1');
  if(!modern)await pg.waitForTimeout(250);
  checkState(await metrics(input,'::after'),modern,'settings',true);
  await input.focus();await pg.keyboard.press('Space');assert.equal(await input.isChecked(),false);
  assert.equal(await pg.evaluate(()=>localStorage.getItem('ymm.setting.waveCoverColor')),'0');
  // A disabled input must remain inert even when its label is tapped.
  await input.evaluate(e=>e.disabled=true);await copy.click({force:true});assert.equal(await input.isChecked(),false);
  if(modern)assert.ok(parseFloat((await metrics(input,'::after')).opacity)<.6);
  await input.evaluate(e=>e.disabled=false);
  if(modern){
    // Reduced motion disables movement; visible switch and label still fit if
    // the OS or accessibility mode increases text (simulated 200% label size).
    assert.equal((await metrics(input,'::after')).transition,'0s');
    await input.focus();await pg.keyboard.press('Tab');await pg.keyboard.press('Shift+Tab');
    const focus=await metrics(input,'::after');assert.ok(focus.focus&&focus.outline==='solid'&&parseFloat(focus.outlineWidth)>=2);
    // The pressed lens is visible in ordinary motion mode, without resizing the track.
    if(p.name==='iphone-dark'){
      await pg.emulateMedia({reducedMotion:'no-preference'});await input.scrollIntoViewIfNeeded();
      const r=await input.boundingBox();await pg.mouse.move(r.x+r.width/2,r.y+r.height/2);await pg.mouse.down();
      await pg.waitForTimeout(100);
      assert.equal(await input.evaluate(e=>getComputedStyle(e).getPropertyValue('--switch-press').trim()),'1.13','pressed lens swells');
      assert.ok(near((await input.boundingBox()).width,56),'track geometry stays put');
      if(capture)await pg.screenshot({path:path.join(capture,'iphone-pressed-lens.png')});
      await pg.mouse.up();assert.equal(await input.isChecked(),true);await pg.emulateMedia({reducedMotion:'reduce'});await input.uncheck();
    }
    await pg.addStyleTag({content:'#settingsPage .setting-copy b,#settingsPage .setting-copy small{font-size:26px!important}'});
    const [label,control,parent]=await Promise.all([copy.boundingBox(),input.boundingBox(),row.boundingBox()]);
    assert.ok(label.x+label.width<=control.x+1&&control.x+control.width<=parent.x+parent.width+1,'large text cannot overlap switch');
  }
  // Equalizer still uses actual profile change handlers and native checkboxes.
  await pg.locator('[data-settings-filter=audio]').click();await pg.locator('.eq-open').click();
  await pg.getByRole('dialog',{name:'Эквалайзер'}).waitFor();
  const en=pg.locator('#eqEnabled'),limiter=pg.locator('#eqLimiter'),enTrack=pg.locator('#eqEnabled+i'),limTrack=pg.locator('#eqLimiter+i');
  checkState(await metrics(enTrack,'::before'),modern,'eq',await en.isChecked());checkState(await metrics(limTrack,'::before'),modern,'eq',await limiter.isChecked());
  const was=await en.isChecked();await en.click();assert.equal(await en.isChecked(),!was);assert.equal(await pg.evaluate(()=>!!ymmEqualizer.profile().enabled),!was);
  if(modern)assert.ok((await en.boundingBox()).height>=48,'EQ transparent native hit target');
  await pg.keyboard.press('Escape');await pg.locator('#sheet.eq-sheet.on').waitFor({state:'hidden'});
  // An actual replacement menu uses a button with its aria-pressed state. All
  // changes remain confined to a synthetic local source, no audio downloads.
  await pg.evaluate(()=>{window._switchFixture={enabled:false,calls:[]};window.ymmLocalAudio={contains:()=>true,has:()=>window._switchFixture.enabled,setEnabled:async(id,v)=>{window._switchFixture.enabled=v;window._switchFixture.calls.push([id,v]);}};openSheet({id:'123456789',title:'Тестовый трек',artist:'Тест',durationMs:120000,available:true});});
  const sheetButton=pg.locator('#sheet button.sit-toggle[aria-label="Локальная замена"]');await sheetButton.waitFor();
  const sheetTrack=sheetButton.locator('.sheet-switch');const sheetMetrics=async()=>{const t=await metrics(sheetTrack,null),k=await metrics(sheetTrack.locator('i'),null);return {...t,thumbW:k.w,thumbH:k.h,thumbBg:k.thumbBg,transform:k.transform};};
  assert.equal(await sheetButton.getAttribute('aria-pressed'),'false');checkState(await sheetMetrics(),modern,'sheet',false);
  const sheetHit=(await sheetButton.boundingBox()).height;assert.ok(sheetHit>=23.5,'pre-existing menu fit fallback must retain a 24px hit area');
  await sheetButton.click();await pg.locator('#sheet.on').waitFor({state:'hidden'});assert.deepEqual(await pg.evaluate(()=>_switchFixture.calls),[['123456789',true]]);
  await pg.evaluate(()=>openSheet({id:'123456789',title:'Тестовый трек',artist:'Тест',durationMs:120000,available:true}));await sheetButton.waitFor();
  assert.equal(await sheetButton.getAttribute('aria-pressed'),'true');checkState(await sheetMetrics(),modern,'sheet',true);
  await pg.keyboard.press('Escape');assert.deepEqual(errors,[]);
  console.log('PASS',engine,p.name,modern?'glass':'original',p.w+'×'+p.h,'menu hit',sheetHit.toFixed(1));
 }finally{await ctx.close();}
}
(async()=>{const runner=pw[engine],exe=engine==='webkit'?process.env.YMM_WEBKIT:process.env.YMM_CHROMIUM;const browser=await runner.launch({headless:true,...(exe?{executablePath:exe}:{}),...(engine==='chromium'?{args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']}: {})});try{for(const p of profiles.filter(p=>!process.env.YMM_SWITCH_PROFILE||p.name===process.env.YMM_SWITCH_PROFILE))await run(browser,p);}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
