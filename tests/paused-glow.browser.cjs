// Isolated Edge CSS regression, no account or real playback required.
const {chromium}=require('C:/Users/Tunix/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try{
    for(const viewport of [{width:375,height:812},{width:812,height:375},{width:1280,height:800}]){
      const page=await browser.newPage({viewport});
      await page.setContent('<div id="full" class="on fs-glow-mode lyon lyhide"><div id="fullbg"></div><div class="f-cover"><img class="f-cover-glow"><img id="fcov"></div></div>');
      await page.addStyleTag({content:fs.readFileSync(path.join(__dirname,'../public/css/app.css'),'utf8')});
      const aura=viewport.width<900?'#fullbg':'.f-cover-glow';
      const opacity=()=>page.locator(aura).evaluate(el=>+getComputedStyle(el).opacity);
      assert.ok(await opacity()>0,'playing aura visible');
      await page.evaluate(()=>document.getElementById('full').classList.add('is-paused'));
      await page.waitForTimeout(750);assert.equal(await opacity(),0,'paused aura hidden');
      await page.evaluate(()=>document.getElementById('full').classList.remove('is-paused'));
      await page.waitForTimeout(750);assert.ok(await opacity()>0,'resume restores aura');
      await page.emulateMedia({reducedMotion:'reduce'});
      await page.evaluate(()=>document.getElementById('full').classList.add('is-paused'));
      await page.waitForTimeout(30);assert.equal(await opacity(),0);
      if(viewport.width<900){
        await page.evaluate(()=>document.getElementById('full').classList.remove('fs-glow-mode'));
        await page.waitForTimeout(30);assert.ok(await opacity()>0,'fullscreen blur stays visible on pause');
      }
      await page.close();
    }
    console.log('Paused glow CSS: mobile portrait/landscape, desktop, resume, blur, reduced-motion PASS');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
