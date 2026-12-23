'use strict';
// Run the real settings route in a fresh, offline synthetic account.
const a=require('node:assert/strict'),{launchChromium}=require('./helpers/browser.cjs'),{setup}=require('./mobile-home-stage.browser.cjs');
async function profile(browser,name,size,acrylic){
  const mobile=name!=='desktop',{ctx,pg,errors}=await setup(browser,name);
  try{
    await pg.setViewportSize(size);await pg.emulateMedia({colorScheme:'dark'});
    await pg.addInitScript(({mobile,acrylic})=>{
      if(!sessionStorage.getItem('settings-ux-test-reloaded')){localStorage.setItem('ymm.setting.waveEnergy','137');localStorage.setItem('ymm.setting.waveCoverColor','0');}
      if(!mobile){localStorage.setItem('ymm.setting.desktopMaterial',acrylic?'1':'0');localStorage.setItem('ymm.setting.desktopFullTranslucent',acrylic?'1':'0');
        window.ymmDesktop={setWindowMaterial:async()=>{},getDataDirectory:async()=>({path:'C:\\Example\\Music',sessions:1})};}
    },{mobile,acrylic});
    // Seed once, not again on refresh.
    await pg.goto('https://ymm.test/');await pg.locator('.home-quicks').waitFor();
    const settings=pg.locator((mobile?'#nav':'#side')+' [data-v=settings]'),nav=pg.locator('#settingsPage [data-settings-filter]');
    await settings.click();await pg.locator('#settingsSearch').waitFor();
    const q=pg.locator('#settingsSearch'),row=k=>pg.locator('[data-setting-key="'+k+'"]'),tab=k=>nav.locator('xpath=self::*[@data-settings-filter="'+k+'"]');
    a.equal(await tab('mobile').count(),mobile?1:0);
    a.equal(await pg.locator('.ui-zoom-setting').count(),mobile?0:1);
    a.equal(await row('desktopMaterial').count(),mobile?0:1);
    a.equal(await row('mobileNavHome').count(),mobile?1:0);
    const val=()=>pg.evaluate(()=>[localStorage.getItem('ymm.setting.waveEnergy'),localStorage.getItem('ymm.setting.waveCoverColor')]);
    a.deepEqual(await val(),['137','0']);
    const viewportOk=()=>pg.evaluate(()=>{const page=document.querySelector('#settingsPage'),win=document.documentElement.clientWidth;
      const inside=e=>{const r=e.getBoundingClientRect();return e.scrollWidth<=e.clientWidth+1&&r.left>=-1&&r.right<=win+1};
      return ![page,page.querySelector('.settings-tools'),page.querySelector('.settings-filters'),page.querySelector('.settings-grid')].some(e=>!inside(e));});
    a.ok(await viewportOk(),'no horizontal overflow at '+size.width);
    a.ok(await row('waveCoverColor').evaluate(el=>el.getBoundingClientRect().top<document.querySelector('#bar').getBoundingClientRect().bottom||el.getBoundingClientRect().top<innerHeight),'first screen shows real preferences, not release notes');
    a.equal(await pg.locator('#settingsUpdates .update-latest-notes').isHidden(),true,'updater owns availability');
    await tab('audio').click();a.equal(await pg.locator('.settings-section:visible').count(),1);
    await pg.evaluate(()=>document.body.focus());await pg.keyboard.press('Control+k');a.equal(await q.evaluate(el=>el===document.activeElement),true);
    await q.fill('цвет волны');a.ok(await row('waveCoverColor').isVisible(),'search works across categories');a.match(await pg.locator('#settingsSearchStatus').innerText(),/во всех разделах/);
    await q.press('Escape');a.equal(await q.inputValue(),'');a.equal(await q.evaluate(el=>el===document.activeElement),true);
    a.equal(await tab('audio').getAttribute('aria-pressed'),'true','clearing restores selected section');
    await q.fill('ничего-нет-0000');a.ok(await pg.locator('#settingsEmpty').isVisible());await pg.locator('#settingsShowAll').click();
    a.equal(await pg.locator('#settingsEmpty').isHidden(),true);
    if(!mobile){
      await q.fill('масштаб интерфейса');a.ok(await pg.locator('.ui-zoom-setting').isVisible());
      await q.fill('папка данных');a.ok(await pg.locator('.data-directory-setting').isVisible());a.equal(await pg.locator('.ui-zoom-setting').isHidden(),true);
      await q.fill('колесико');a.ok(await row('albumWheelScroll').isVisible());
      await q.fill('акрил');a.ok(await row('desktopMaterial').isVisible());
    }
    await q.fill('обновления');a.equal(await pg.locator('#settingsUpdates .update-latest-notes').isHidden(),true);await pg.locator('#settingsClear').click();
    await q.fill('сброс');const reset=pg.locator('.settings-reset-confirm');
    await reset.locator('summary').click();a.ok(await reset.locator('[data-reset-confirm]').isVisible());await reset.locator('[data-reset-cancel]').click();a.deepEqual(await val(),['137','0']);
    await q.fill('цвет волны');const toggle=row('waveCoverColor').locator('input');await toggle.check();a.deepEqual(await val(),['137','1']);
    await q.fill('скорость движения');const input=pg.locator('#setval-waveEnergy');await input.fill('126');await input.press('Tab');a.deepEqual(await val(),['126','1']);
    // Disable the seed on the next load without faking saved preferences.
    await pg.evaluate(()=>sessionStorage.setItem('settings-ux-test-reloaded','1'));
    await pg.reload();await pg.locator('#settingsSearch').waitFor();a.deepEqual(await val(),['126','1']);
    a.equal(await row('waveCoverColor').locator('input').isChecked(),true);a.equal(await pg.locator('#setval-waveEnergy').inputValue(),'126');
    a.equal(await pg.locator('#settingsUpdates .update-latest-notes').isHidden(),true);
    await pg.locator((mobile?'#nav':'#side')+' [data-v=home]').click();await pg.locator('.home-quicks').waitFor();
    await settings.click();await pg.keyboard.press('Control+k');a.ok(await q.evaluate(el=>el===document.activeElement),'shortcut targets current page on reopen');a.deepEqual(errors,[]);
    console.log('PASS',name,size.width,acrylic?'acrylic':'dark');
  }finally{await ctx.close();}
}
(async()=>{const browser=await launchChromium();try{for(const args of [['desktop',{width:1440,height:900},false],['desktop',{width:2560,height:1440},true],['iphone',{width:390,height:844},false],['android',{width:360,height:800},false]])await profile(browser,...args);}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
