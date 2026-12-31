const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { launchChromium } = require('./helpers/browser.cjs');
const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root,'public/js/app.js'),'utf8');
const toastCode = app.slice(app.indexOf('function toast(m,kind)'),app.indexOf('async function api('));
(async()=>{
  const browser=await launchChromium();
  try {
    const page=await browser.newPage();
    await page.route('**/*',route=>route.abort());
    await page.setContent('<style>'+fs.readFileSync(path.join(root,'public/css/app.css'),'utf8')+'</style><div class="toast" id="toast"></div>');
    await page.addScriptTag({content:'window.$=id=>document.getElementById(id);window.svg=()=>"<svg></svg>";window.__showToasts=true;window.getSetting=k=>k==="showToasts"?window.__showToasts:false;'+toastCode});
    for(const size of [{width:375,height:812},{width:812,height:375}]){
      await page.setViewportSize(size);
      await page.evaluate(()=>toast('Фон изменён. Очень длинное уведомление с подробностями, которое должно помещаться на экране и не перекрывать кнопки плеера.'));
      await page.locator('.toast').waitFor({state:'visible'});
      const bounds=await page.locator('.toast').boundingBox();
      assert(bounds.x>=15 && bounds.x+bounds.width<=size.width-15);
      assert(bounds.y>=0 && bounds.y+bounds.height<=size.height);
    }
    await page.evaluate(()=>toast('<img src=x onerror=alert(1)>'));
    assert.equal(await page.locator('.toast-message img').count(),0);
    await page.evaluate(()=>toast('Не удалось сохранить'));
    assert.equal(await page.locator('#toast').getAttribute('role'),'alert');
    await page.locator('.toast-close').click();
    assert(!(await page.locator('#toast').getAttribute('class')).includes('on'));
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.setViewportSize({width:375,height:812});
    await page.evaluate(()=>toast('Фон изменён'));
    await page.screenshot({path:path.join(root,'out/toast-mobile-check.png')});
    await page.locator('.toast-close').click();
    await page.evaluate(()=>{window.__showToasts=false;window.testNotice=null;window.ymmIOS={notify:payload=>window.testNotice=payload};toast('Случайный порядок · без повторов');});
    assert.equal(await page.evaluate(()=>window.testNotice),null);
    assert.ok(!(await page.locator('#toast').getAttribute('class')).includes('on'));
    await page.evaluate(()=>toast('Не удалось сохранить'));
    assert.equal(await page.evaluate(()=>window.testNotice?.kind),'error');
    assert.ok(!(await page.locator('#toast').getAttribute('class')).includes('on'));
    await page.evaluate(()=>{window.__showToasts=true;});
    await page.evaluate(()=>{window.ymmIOS={notify:payload=>window.testNotice=payload};toast('Сохранено');});
    assert.equal(await page.evaluate(()=>window.testNotice.message),'Сохранено');
    await page.evaluate(()=>{window.ymmIOS={notify:()=>{throw Error('bridge failed')}};toast('Резервный интерфейс');});
    assert.equal(await page.locator('.toast-message').textContent(),'Резервный интерфейс');
    await page.setContent('<div id="mobile-dock"><div id="bar"><span id="bt">Трек</span><span id="ba">Артист</span><img id="bcov"><button id="mblike"></button></div><nav id="nav"><button class="nb act" data-v="search"></button></nav></div><div id="sheet"></div><div id="logoutConfirm" class="confirm-layer"></div>');
    await page.addScriptTag({content:'window.getSetting=()=>true;window.ymmIOS={nativeGlass:true,chrome:state=>window.testChrome=state};'+fs.readFileSync(path.join(root,'public/js/native-chrome.js'),'utf8')});
    await page.waitForFunction(()=>window.testChrome&&window.testChrome.visible);
    assert.equal(await page.evaluate(()=>window.testChrome.selected),'search');
    await page.evaluate(()=>document.getElementById('logoutConfirm').classList.add('on'));
    await page.waitForFunction(()=>!window.testChrome.visible);
    assert(!(await page.locator('html').getAttribute('class')).includes('native-glass-chrome'));
    await page.evaluate(()=>document.getElementById('logoutConfirm').classList.remove('on'));
    await page.waitForFunction(()=>window.testChrome.visible);
    await page.evaluate(()=>document.body.classList.add('full-open'));
    await page.waitForFunction(()=>!window.testChrome.visible);
    console.log('Toast layout, safe text, dismissal, reduced motion and native fallback PASS (Chromium fixture, not iOS)');
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
