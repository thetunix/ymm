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
 const t=getComputedStyle(e),s=getComputedStyle(e,p),b=e.getBoundingClientRect();return {w:parseFloat(t.width),h:parseFloat(t.height),renderedW:b.width,renderedH:b.height,left:b.left,right:b.right,thumbW:parseFloat(s.width),thumbH:parseFloat(s.height),transform:s.transform,bg:t.backgroundColor,thumbBg:s.backgroundImage,thumbColor:s.backgroundColor,ready:e.classList.contains('ymm-upstream-ready'),canvasOpacity:e.parentElement?.querySelector('.ymm-upstream-switch-canvas')?.style.opacity,border:t.borderTopColor,opacity:t.opacity,transition:s.transitionDuration,focus:e.matches(':focus-visible'),outline:t.outlineStyle,outlineWidth:t.outlineWidth,filter:s.filter,backdrop:s.backdropFilter};
},pseudo);}
const near=(x,v)=>Math.abs(x-v)<1;
const checkState=(m,modern,kind,on)=>{
 const [w,h,knobW,knobH,delta]=modern?(kind==='sheet'?[50,22,30,18,17]:[64,28,38,24,22]):kind==='eq'?[46,28,24,24,18]:kind==='sheet'?[38,22,18,18,16]:[42,23,15,15,19];
 assert.ok(near(m.w,w)&&near(m.h,h),`${kind} track ${JSON.stringify(m)}`);
 assert.ok(near(m.thumbW,knobW)&&near(m.thumbH,knobH),`${kind} knob ${JSON.stringify(m)}`);
 const tx=m.transform==='none'?0:Number(m.transform.split(',')[4]);
 assert.ok(near(tx,on?delta:0),`${kind} ${on?'on':'off'} thumb ${m.transform}`);
 if(modern){assert.equal(m.thumbBg,'none');assert.equal(m.filter,'none');assert.ok(m.backdrop===undefined||m.backdrop==='none');}
};
// Older desktop styles intentionally retain their CSS transition, even when
// reduced motion is enabled in the synthetic page. Compare the *settled*
// legacy control, not an arbitrary frame on a busy CI runner.
async function waitLegacy(locator,pseudo,x){await locator.evaluate((e,{pseudo,x})=>new Promise((ok,fail)=>{
 const until=performance.now()+2400;function frame(){const m=new DOMMatrixReadOnly(getComputedStyle(e,pseudo).transform==='none'?undefined:getComputedStyle(e,pseudo).transform);if(Math.abs(m.m41-x)<.25){ok();return;}if(performance.now()>until){fail(new Error('legacy transition did not settle: '+m.m41));return;}requestAnimationFrame(frame);}frame();
}),{pseudo,x});}
// Trusted touch (Chromium CDP), or trusted mouse pointer in WebKit. Native
// iPhone touch hardware remains a separate verification step.
async function testDrag(pg,ctx,input,row,name){
  const key='ymm.setting.waveCoverColor',read=()=>pg.evaluate(k=>localStorage.getItem(k),key);
  const cdp=engine==='chromium'?await ctx.newCDPSession(pg):null;
  let x,y,fastOrigin=null;
  const dragStart=async(dir=1,fast=false)=>{
    await input.scrollIntoViewIfNeeded();const r=await input.boundingBox();
    const on=await input.isChecked();x=r.x+(dir===1?(on?43:21):(on?21:43));y=r.y+r.height/2;
    fastOrigin=fast?Date.now()/1000:null;
    if(cdp)await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}],...(fastOrigin?{timestamp:fastOrigin}:{})});
    else{await pg.mouse.move(x,y);await pg.mouse.down();}
  };
  const move=async(dx,dy=0,ms=0)=>{if(cdp)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+dx,y:y+dy,id:1}],...(fastOrigin?{timestamp:fastOrigin+ms/1000}:{})});else await pg.mouse.move(x+dx,y+dy);};
  const release=async(ms=0)=>{if(cdp)await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[],...(fastOrigin?{timestamp:fastOrigin+ms/1000}:{})});else await pg.mouse.up();};
  const cancel=async()=>{if(cdp)await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});else{await input.evaluate(e=>e.dispatchEvent(new PointerEvent('pointercancel',{bubbles:true,pointerId:window._switchPointer})));await pg.mouse.up();}};
  const live=()=>input.evaluate(e=>{const s=getComputedStyle(e,'::after'),m=new DOMMatrixReadOnly(s.transform);return {checked:e.checked,drag:e.classList.contains('switch-dragging'),held:e.classList.contains('switch-held'),x:m.m41,scale:m.a,fill:e.style.getPropertyValue('--switch-drag-fill'),background:getComputedStyle(e).backgroundColor};});
  const captures=capture&&name==='iphone-dark';
  async function shot(n){if(captures)await row.screenshot({path:path.join(capture,'switch-drag-'+n+'.png')});}
  try{
    await input.evaluate(e=>{window._switchChangeCount=0;e.addEventListener('change',()=>window._switchChangeCount++);e.addEventListener('pointerdown',ev=>{window._switchPointer=ev.pointerId});e.blur();});
    const changes=()=>pg.evaluate(()=>window._switchChangeCount);
    await pg.emulateMedia({reducedMotion:'no-preference'});await input.scrollIntoViewIfNeeded();await pg.waitForTimeout(170);await shot('idle');
    await dragStart();await pg.waitForTimeout(100);await shot('held');await move(7);await pg.waitForTimeout(40);let a=await live();assert.ok(a.held&&a.drag&&!a.checked&&near(a.x,7)&&near(a.scale,1),JSON.stringify(a));assert.equal(await read(),'0');assert.equal(await changes(),0);await shot('early');
    await move(20);await pg.waitForTimeout(40);let b=await live();assert.ok(b.drag&&!b.checked&&near(b.x,20)&&near(b.scale,1),JSON.stringify(b));assert.ok(parseFloat(b.fill)>parseFloat(a.fill));assert.equal(await read(),'0');assert.equal(await changes(),0);await shot('late');
    await pg.waitForTimeout(180);await release();await pg.waitForTimeout(320);assert.equal(await input.isChecked(),true);assert.equal(await read(),'1');assert.equal(await changes(),1);await shot('released');assert.equal((await live()).drag,false);
    // Slow partial movement snaps back, with no change. Slow full reverse drag commits once.
    await dragStart();await move(-6);await pg.waitForTimeout(190);await release();assert.equal(await input.isChecked(),true);assert.equal(await changes(),1);
    await dragStart();await move(-20);await pg.waitForTimeout(190);await release();await pg.waitForTimeout(180);assert.equal(await input.isChecked(),false);assert.equal(await changes(),2);
    // Canceled and vertical gestures must never activate the setting.
    await dragStart();await move(15);await cancel();assert.equal(await input.isChecked(),false);assert.equal(await changes(),2);assert.equal((await live()).held,false);
    await dragStart();await move(1,-30);await release();assert.equal(await input.isChecked(),false);assert.equal(await changes(),2);assert.equal((await live()).held,false);
    // A sub-midpoint flick commits in its direction, as in the reference.
    await dragStart(1,true);await move(9,0,20);await release(31);await pg.waitForTimeout(170);assert.equal(await input.isChecked(),true);assert.equal(await changes(),3);
    // Disabling during a held drag cancels even if re-enabled before release.
    await dragStart();await move(-16);await input.evaluate(e=>e.disabled=true);await pg.waitForTimeout(30);await input.evaluate(e=>e.disabled=false);await release();assert.equal(await input.isChecked(),true);assert.equal(await changes(),3);assert.equal((await live()).held,false);
    // Keyboard remains independent of the preceding canceled pointer sequence.
    await input.focus();await pg.keyboard.press('Space');assert.equal(await input.isChecked(),false);assert.equal(await changes(),4);
    await pg.emulateMedia({reducedMotion:'reduce'});
    await row.evaluate(e=>e.dir='rtl');await dragStart(-1);await move(-20);let rtl=await live();assert.ok(rtl.drag&&rtl.x< -18,JSON.stringify(rtl));await pg.waitForTimeout(180);await release();assert.equal(await input.isChecked(),true);assert.equal(await changes(),5);assert.equal((await live()).x,-22);
    await row.evaluate(e=>e.removeAttribute('dir'));await input.uncheck();assert.equal(await input.isChecked(),false);assert.equal(await changes(),6);
    console.log('PASS real drag',engine,name,cdp?'CDP touch':'WebKit pointer','native gesture travel',a.x,b.x,'state-change count 6');
  }finally{if(cdp)await cdp.detach();}
}
async function dragControl(pg,ctx,track,on){
  await track.scrollIntoViewIfNeeded();await pg.waitForTimeout(380);
  const r=await track.boundingBox(),w=await track.evaluate(e=>parseFloat(getComputedStyle(e).width)),travel=await track.evaluate(e=>parseFloat(getComputedStyle(e).getPropertyValue('--switch-travel')));
  const x=r.x+r.width*(on?.68:.32),y=r.y+r.height/2,dx=travel*r.width/w*(on?-.93:.93);
  if(engine==='chromium'){
    const c=await ctx.newCDPSession(pg);try{await c.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});await c.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+dx,y,id:1}]});assert.equal(await track.evaluate(e=>e.classList.contains('switch-dragging')),true);await pg.waitForTimeout(180);await c.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}finally{await c.detach();}
  }else{await pg.mouse.move(x,y);await pg.mouse.down();await pg.mouse.move(x+dx,y);assert.equal(await track.evaluate(e=>e.classList.contains('switch-dragging')),true);await pg.waitForTimeout(180);await pg.mouse.up();}
}
// Turn on the existing mobile dock through its real settings/loader. Only its
// WebGL renderer is faithfully stubbed (the invalidation boundary under test),
// not the app's observer, RAF scheduler, touch dispatch or switch code.
async function testDockInvalidations(pg,ctx,input){
  await pg.route(u=>u.pathname==='/js/vendor/liquidglass.js',r=>r.fulfill({contentType:'text/javascript',body:`export const LiquidGlass={init:async ({root,glassElements})=>{window._dockProof={root:root.tagName,id:glassElements[0].id,marks:0,destroyed:false};return {markChanged(){window._dockProof.marks++},destroy(){window._dockProof.destroyed=true}}}}` }));
  await pg.evaluate(()=>setSetting('liquidGlass',1));await pg.waitForFunction(()=>document.documentElement.classList.contains('liquid-glass')&&window._dockProof?.id==='mobile-dock');
  assert.equal(await pg.evaluate(()=>_dockProof.root),'BODY');
  await input.scrollIntoViewIfNeeded();await pg.waitForTimeout(1200);
  await pg.evaluate(()=>{window._dockTrace=[];window._dockTraceObserver=new MutationObserver(rs=>{for(const r of rs)_dockTrace.push([r.type,r.attributeName,r.target.id||r.target.nodeName,r.target.classList?.contains('switch-dragging'),r.target.className?.toString().slice(0,100)]);});_dockTraceObserver.observe(document.getElementById('app'),{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['class','style','src']});window._dockTraceScroll=e=>_dockTrace.push(['scroll',e.target.id||e.target.nodeName]);document.addEventListener('scroll',_dockTraceScroll,true);});
  const r=await input.boundingBox(),x=r.x+21,y=r.y+r.height/2,cdp=engine==='chromium'?await ctx.newCDPSession(pg):null;
  const move=async(dx)=>cdp?cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+dx,y,id:1}]}):pg.mouse.move(x+dx,y);
  const count=()=>pg.evaluate(()=>_dockProof.marks);
  try{
    if(cdp)await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});else{await pg.mouse.move(x,y);await pg.mouse.down();}
    await move(6);assert.ok(await input.evaluate(e=>e.classList.contains('switch-dragging')));await pg.waitForTimeout(180);
    const baseline=await count();await pg.evaluate(()=>window._dockTrace=[]);
    for(const dx of [7,8,9,10,9,8,7]){await move(dx);await pg.waitForTimeout(24);}
    await pg.waitForTimeout(80);assert.equal(await count(),baseline,'no whole-dock invalidations for intermediate switch samples: '+JSON.stringify(await pg.evaluate(()=>_dockTrace)));
    // A style mutation elsewhere must still invalidate the same dock while the switch moves.
    await pg.locator('#settingsPage .setting-copy').first().evaluate(e=>e.style.setProperty('--test-ordinary-mutation','1'));
    await pg.waitForFunction(previous=>_dockProof.marks>previous,baseline);
    const ordinary=await count();await pg.waitForTimeout(190);
    if(cdp)await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});else await pg.mouse.up();
    await pg.waitForFunction(previous=>_dockProof.marks>previous,ordinary);assert.equal(await input.isChecked(),false,'slow sub-midpoint release leaves setting alone');
    console.log('PASS',engine,'enabled mobile dock: 0 drag invalidations; unrelated style and release still invalidate');
  }finally{if(cdp)await cdp.detach();await pg.evaluate(()=>{window._dockTraceObserver?.disconnect();document.removeEventListener('scroll',window._dockTraceScroll,true);setSetting('liquidGlass',0);});await pg.waitForFunction(()=>_dockProof.destroyed);}
}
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
  if(!modern)await waitLegacy(on,'::after',19);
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
  if(!modern)await waitLegacy(input,'::after',19);
  checkState(await metrics(input,'::after'),modern,'settings',true);
  await input.focus();await pg.keyboard.press('Space');assert.equal(await input.isChecked(),false);
  assert.equal(await pg.evaluate(()=>localStorage.getItem('ymm.setting.waveCoverColor')),'0');
  // A disabled input must remain inert even when its label is tapped.
  await input.evaluate(e=>e.disabled=true);await copy.click({force:true});assert.equal(await input.isChecked(),false);
  if(modern){const m=await metrics(input,'::after');assert.ok(parseFloat(m.opacity)<.6||parseFloat(m.canvasOpacity)<.6)};
  await input.evaluate(e=>e.disabled=false);
  if(modern){
    // Reduced motion disables movement; visible switch and label still fit if
    // the OS or accessibility mode increases text (simulated 200% label size).
    assert.equal((await metrics(input,'::after')).transition,'0s');
    await input.focus();await pg.keyboard.press('Tab');await pg.keyboard.press('Shift+Tab');
    const focus=await metrics(input,'::after');assert.ok(focus.focus&&focus.outline==='solid'&&parseFloat(focus.outlineWidth)>=2);
    if(p.name==='iphone-dark'||p.name==='android-small')await testDrag(pg,ctx,input,row,p.name);
    if(p.name==='android-small'){await input.scrollIntoViewIfNeeded();await testDockInvalidations(pg,ctx,input);}
    await pg.addStyleTag({content:'#settingsPage .setting-copy b,#settingsPage .setting-copy small{font-size:26px!important}'});
    const [label,control,parent]=await Promise.all([copy.boundingBox(),input.boundingBox(),row.boundingBox()]);
    assert.ok(label.x+label.width<=control.x+1&&control.x+control.width<=parent.x+parent.width+1,'large text cannot overlap switch');
  }
  // Equalizer still uses actual profile change handlers and native checkboxes.
  await pg.locator('[data-settings-filter=audio]').click();await pg.locator('.eq-open').click();
  await pg.getByRole('dialog',{name:'Эквалайзер'}).waitFor();
  const en=pg.locator('#eqEnabled'),limiter=pg.locator('#eqLimiter'),enTrack=pg.locator('#eqEnabled+i'),limTrack=pg.locator('#eqLimiter+i');
  if(!modern){await waitLegacy(enTrack,'::before',await en.isChecked()?18:0);await waitLegacy(limTrack,'::before',await limiter.isChecked()?18:0);}
  checkState(await metrics(enTrack,'::before'),modern,'eq',await en.isChecked());checkState(await metrics(limTrack,'::before'),modern,'eq',await limiter.isChecked());
  const was=await en.isChecked();if(modern)await dragControl(pg,ctx,enTrack,was);else await en.click();assert.equal(await en.isChecked(),!was);assert.equal(await pg.evaluate(()=>!!ymmEqualizer.profile().enabled),!was);
  if(modern)assert.ok((await en.boundingBox()).height>=48,'EQ transparent native hit target');
  await pg.keyboard.press('Escape');await pg.locator('#sheet.eq-sheet.on').waitFor({state:'hidden'});
  // An actual replacement menu uses a button with its aria-pressed state. All
  // changes remain confined to a synthetic local source, no audio downloads.
  await pg.evaluate(()=>{window._switchFixture={enabled:false,calls:[]};window.ymmLocalAudio={contains:()=>true,has:()=>window._switchFixture.enabled,setEnabled:async(id,v)=>{window._switchFixture.enabled=v;window._switchFixture.calls.push([id,v]);}};openSheet({id:'123456789',title:'Тестовый трек',artist:'Тест',durationMs:120000,available:true});});
  const sheetButton=pg.locator('#sheet button.sit-toggle[aria-label="Локальная замена"]');await sheetButton.waitFor();
  const sheetTrack=sheetButton.locator('.sheet-switch');const sheetMetrics=async()=>{const t=await metrics(sheetTrack,null),k=await metrics(sheetTrack.locator('i'),null);return {...t,thumbW:k.w,thumbH:k.h,thumbBg:k.thumbBg,transform:k.transform};};
  assert.equal(await sheetButton.getAttribute('aria-pressed'),'false');checkState(await sheetMetrics(),modern,'sheet',false);
  const sheetHit=(await sheetButton.boundingBox()).height;assert.ok(sheetHit>=23.5,'pre-existing menu fit fallback must retain a 24px hit area');
  if(modern)await dragControl(pg,ctx,sheetTrack,false);else await sheetButton.click();await pg.locator('#sheet.on').waitFor({state:'hidden'});assert.deepEqual(await pg.evaluate(()=>_switchFixture.calls),[['123456789',true]]);
  await pg.evaluate(()=>openSheet({id:'123456789',title:'Тестовый трек',artist:'Тест',durationMs:120000,available:true}));await sheetButton.waitFor();
  assert.equal(await sheetButton.getAttribute('aria-pressed'),'true');if(!modern)await waitLegacy(sheetTrack.locator('i'),null,16);checkState(await sheetMetrics(),modern,'sheet',true);
  await pg.keyboard.press('Escape');assert.deepEqual(errors,[]);
  console.log('PASS',engine,p.name,modern?'glass':'original',p.w+'×'+p.h,'menu hit',sheetHit.toFixed(1));
 }finally{await ctx.close();}
}
(async()=>{const runner=pw[engine],exe=engine==='webkit'?process.env.YMM_WEBKIT:process.env.YMM_CHROMIUM;const browser=await runner.launch({headless:true,...(exe?{executablePath:exe}:{}),...(engine==='chromium'?{args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']}: {})});try{for(const p of profiles.filter(p=>!process.env.YMM_SWITCH_PROFILE||p.name===process.env.YMM_SWITCH_PROFILE))await run(browser,p);}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
