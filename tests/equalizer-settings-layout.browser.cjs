'use strict';
// Exercise the real settings route, fonts and sheet; the API/bridge are offline fixtures.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const pw=require(process.env.YMM_PLAYWRIGHT||'playwright');
const {setup}=require('./mobile-home-stage.browser.cjs'),{launchChromium}=require('./helpers/browser.cjs');
const engine=process.env.YMM_TEST_ENGINE||'chromium',capture=process.env.YMM_EQ_LAYOUT_CAPTURES;
const sizes=[390,320,360,375,414,430];
async function run(browser,{mobile=true,android=false,glass=false,theme='dark',large=false,safe=false}={}){
  const {ctx,pg,errors}=await setup(browser,mobile?(android?'android':'iphone'):'desktop',{colorScheme:theme,deviceScaleFactor:1});
  try{
    await pg.route('**/*',r=>r.request().resourceType()==='media'||new URL(r.request().url()).pathname==='/api/stream'?r.abort():r.fallback());
    await pg.addInitScript(({mobile,android,glass})=>{
      if(mobile){
        if(android){window.ymmAndroid={call:async()=>({ok:true})};window.ymmIOS={nativeGlass:false,audioRoutes:true,audioSessionOwner:'webkit',appVersion:'0.9.33 (Android Next)',audioRoute(){}};}
        else window.ymmIOS={nativeGlass:glass,chrome(){}};
        localStorage.setItem('ymm.setting.liquidGlass',glass?'1':'0');
      }else{
        localStorage.setItem('ymm.setting.desktopMaterial',glass?'1':'0');
        localStorage.setItem('ymm.setting.desktopFullTranslucent',glass?'1':'0');
        window.ymmDesktop={setWindowMaterial:async()=>{}};
      }
    },{mobile,android,glass});
    await pg.setViewportSize({width:mobile?390:1440,height:mobile?844:900});
    await pg.goto('https://ymm.test/');await pg.locator('.home-quicks').waitFor();
    if(android){await pg.evaluate(()=>document.documentElement.classList.add('ymm-android'));await pg.addStyleTag({content:fs.readFileSync(path.join(__dirname,'../public/css/android-insets.css'),'utf8')});}
    if(mobile&&glass){
      await pg.waitForFunction(()=>document.documentElement.classList.contains('native-glass-chrome'));
      await pg.evaluate(()=>window.dispatchEvent(new CustomEvent('ymm-native-action',{detail:'settings'})));
    }else{
      await pg.locator((mobile?'#nav':'#side')+' [data-v=settings]').click();
    }
    await pg.locator('[data-settings-filter=audio]').click();
    await pg.evaluate(()=>document.fonts.ready);
    const section=pg.locator('[data-settings-category=audio]'),button=section.locator('.eq-open');
    const action=button.locator(':scope > span:last-child'),dialog=pg.getByRole('dialog',{name:'Эквалайзер'});
    if(large){
      // Stress the setting independently of a particular OS Dynamic Type implementation.
      await pg.addStyleTag({content:'.eq-open,.eq-open > span:last-child {font-size:26px !important;}'});
    }
    if(safe){
      // Simulate content constrained by bilateral insets as in a landscape/notched view.
      await pg.addStyleTag({content:'#settingsPage{padding-inline:16px !important}'});
    }
    for(const width of mobile?(safe?[375,430,812]:sizes):[1024,1440]){
      const height=width===812?375:mobile?844:900;
      await pg.setViewportSize({width,height});
      // Vertical scroll as with a finger. scrollIntoView() can pan overflow:hidden
      // cards sideways and accidentally hide the original clipping regression.
      await button.evaluate(b=>{
        for(let p=b.parentElement;p;p=p.parentElement){
          if(!/auto|scroll/.test(getComputedStyle(p).overflowY)||p.scrollHeight<=p.clientHeight)continue;
          p.scrollTop+=b.getBoundingClientRect().top-p.getBoundingClientRect().top-(p.clientHeight-b.offsetHeight)/2;
          break;
        }
      });
      const g=await button.evaluate(b=>{
        const box=e=>e.getBoundingClientRect(),card=box(b.closest('[data-settings-category]')),btn=box(b);
        const icon=box(b.querySelector('.ic')),trailing=b.lastElementChild,txt=document.createRange(),lbl=document.createRange();
        txt.selectNodeContents(trailing);
        const walker=document.createTreeWalker(b,NodeFilter.SHOW_TEXT);let n;
        while((n=walker.nextNode())&&!n.textContent.includes('Эквалайзер для устройства')){}
        if(!n)throw Error('Missing device label');
        lbl.selectNodeContents(n);
        const ls=Array.from(lbl.getClientRects()),as=Array.from(txt.getClientRects());
        const ar=txt.getBoundingClientRect(),y=(ar.top+ar.bottom)/2;
        return {pageWidth:innerWidth,cardLeft:card.left,cardRight:card.right,buttonLeft:btn.left,buttonRight:btn.right,
          buttonHeight:btn.height,labelLeft:Math.min(...ls.map(x=>x.left)),labelRight:Math.max(...ls.map(x=>x.right)),
          iconRight:icon.right,actionRight:ar.right,actionLines:as.length,
          collision:ls.some(l=>l.top<ar.bottom&&ar.top<l.bottom&&l.left<ar.right+2&&ar.left<l.right+2),labelLines:ls.length,
          hits:[ar.left+1,(ar.left+ar.right)/2,ar.right-1].every(x=>b.contains(document.elementFromPoint(x,y)))};
      });
      const description=engine+' '+(android?'android':mobile?'mobile':'desktop')+' '+width+' '+theme+' '+(glass?'glass':'solid')+' '+(large?'200%':'100%')+(safe?' insets':'');
      if(capture&&mobile&&theme==='dark'&&!glass&&!safe&&(width===390||large&&width===320)){
        fs.mkdirSync(capture,{recursive:true});
        await pg.screenshot({path:path.join(capture,engine+'-'+width+(large?'-large':'')+'.png')});
      }
      assert.equal(await action.innerText(),'Настроить ›',description);
      assert.ok(g.buttonLeft>=g.cardLeft&&g.buttonRight<=g.cardRight+0.5,description+' button outside card: '+JSON.stringify(g));
      assert.ok(g.actionRight<=Math.min(g.pageWidth,g.cardRight)-10,description+' trailing text lacks padding: '+JSON.stringify(g));
      assert.ok(g.labelLeft>=g.iconRight-0.5&&g.labelRight<=g.cardRight-10&&!g.collision,description+' labels collide or leave card: '+JSON.stringify(g));
      assert.ok(g.labelLines<=3,description+' device label wraps too narrowly: '+JSON.stringify(g));
      assert.equal(g.actionLines,1,description+' action wraps');assert.ok(g.buttonHeight>=44&&g.hits,description+' action not fully hittable: '+JSON.stringify(g));
      if(mobile)await action.tap();else await action.click();
      await dialog.waitFor();if(android){assert.ok(await dialog.getByText('Полосы применяются через системный эквалайзер Android.').isVisible());assert.equal(await pg.locator('#iosRestoreAudio').count(),0);}
      await pg.keyboard.press('Escape');
      assert.ok(await button.evaluate(b=>b===document.activeElement),description+' focus not restored');
      console.log('PASS',description,'right inset',Math.round(g.cardRight-g.actionRight),'tap height',g.buttonHeight);
    }
    await button.focus();await pg.keyboard.press('Enter');await dialog.waitFor();
    await pg.keyboard.press('Escape');assert.ok(await button.evaluate(b=>b===document.activeElement));
    assert.deepEqual(errors,[]);
  }finally{await ctx.close();}
}
(async()=>{
  const browser=engine==='chromium'?await launchChromium():await pw.webkit.launch({headless:true});
  try{
    const cases=process.env.YMM_EQ_LAYOUT_ANDROID_ONLY==='1'?[{android:true},{android:true,large:true},{android:true,theme:'light',safe:true}]:[{},{large:true},{theme:'light',glass:true},{glass:true,safe:true},{mobile:false},{mobile:false,glass:true,theme:'light'}];
    for(const opts of cases)await run(browser,opts);
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
