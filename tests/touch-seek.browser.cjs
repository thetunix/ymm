const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const { launchChromium } = require('./helpers/browser.cjs');
const root=path.join(__dirname,'..'),source=fs.readFileSync(path.join(root,'public/js/app.js'),'utf8');
const css=fs.readFileSync(path.join(root,'public/css/app.css'),'utf8');
const html=fs.readFileSync(path.join(root,'public/app.html'),'utf8');
const progress=html.match(/<div class="f-prog">[^\n]+/)[0];
const seekCode=source.slice(source.indexOf('var seekInteraction=null;'),source.indexOf('/* volume */'));
(async()=>{
 const browser=await launchChromium();
 try{
  const context=await browser.newContext({hasTouch:true,isMobile:true,reducedMotion:'reduce'});
  const page=await context.newPage(),cdp=await context.newCDPSession(page);
  for(const size of [{width:375,height:812},{width:320,height:568},{width:812,height:375}]){
   await page.setViewportSize(size);
   for(const mode of ['lyhide','lyon']){
    // setContent does not reset top-level lexical declarations or document listeners.
    await page.goto('about:blank');
    await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1"><style>'+css+'\n#full{padding-top:90px!important}.f-prog{width:calc(100% - 48px)!important;margin:24px!important}body{font-size:24px}</style><div id="full" class="on '+mode+'">'+progress+'</div>');
    await page.addScriptTag({content:`
      window.$=id=>document.getElementById(id);window.fmtS=x=>Math.floor(x/60)+':'+String(Math.floor(x%60)).padStart(2,'0');
      window.desktopUiSleeping=false;window.desktopPlayer=false;
      window.writes=[];window.position=20;window.audio={duration:200,get currentTime(){return position;},set currentTime(value){position=value;writes.push(value);}};
      window.cur_track=()=>({id:'test',durationMs:200000});
    `+seekCode});
    const rect=await page.locator('#fseek').boundingBox(),cy=rect.y+rect.height/2;
    assert(rect.height<=5,'thin visual line and layout preserved');
    assert.equal(await page.locator('#fseek').evaluate(e=>getComputedStyle(e).touchAction),'none');
    for(const offset of [-20,0,20]){
     const x=rect.x+rect.width*.5,y=cy+offset;
     assert(await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.closest('.seek')?.id==='fseek',{x,y}),'44px hit area at '+offset);
     await page.touchscreen.tap(x,y);
     assert(Math.abs(await page.evaluate(()=>audio.currentTime)-100)<1,'first tap works at '+offset);
    }
    await page.evaluate(()=>writes=[]);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:rect.x+rect.width*.2,y:cy+18}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:rect.x+rect.width*.8,y:cy+35}]});
    const preview=await page.evaluate(()=>({writes:writes.length,percent:document.getElementById('ffill').style.width,dragging:document.getElementById('fseek').classList.contains('seeking')}));
    assert.equal(preview.writes,1,'drag previews without repeated decoder seeks');
    assert(Math.abs(parseFloat(preview.percent)-80)<1);assert(preview.dragging);
    await page.evaluate(()=>{position=35;refreshPlaybackProgress();});
    assert(Math.abs(parseFloat(await page.locator('#ffill').evaluate(e=>e.style.width))-80)<1,'time updates do not overwrite finger preview');
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    assert(Math.abs(await page.evaluate(()=>audio.currentTime)-160)<1,'drag commits on release');
    assert.equal(await page.evaluate(()=>writes.length),2);
    assert.equal(await page.locator('#fseek').getAttribute('aria-valuenow'),'80');
    assert(!(await page.locator('#fseek').getAttribute('class')).includes('seeking'));
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:rect.x+rect.width*.25,y:cy}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:rect.x+rect.width*.75,y:cy}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
    assert.equal(await page.evaluate(()=>seekInteraction),null,'cancel releases drag');
    assert(Math.abs(await page.evaluate(()=>audio.currentTime)-50)<1,'cancel does not commit preview');
    await page.locator('#fseek').focus();await page.keyboard.press('ArrowRight');
    assert(Math.abs(await page.evaluate(()=>audio.currentTime)-55)<1,'keyboard alternative remains');
    await page.keyboard.press('End');assert.equal(await page.evaluate(()=>audio.currentTime),200);
    await page.keyboard.press('Home');assert.equal(await page.evaluate(()=>audio.currentTime),0);
   }
  }
  await page.screenshot({path:path.join(root,'out/touch-seek-check.png')});
  console.log('Touch seek: first tap ±20px, portrait/landscape, cover/lyrics, captured drag, preview, cancel and keyboard PASS (Chrome touch emulation, not physical iPhone)');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
