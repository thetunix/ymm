'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.YMM_PLAYWRIGHT || 'playwright');
const source = fs.readFileSync(path.join(__dirname, '../src-tauri/desktop-bridge.js'), 'utf8');
(async () => {
  const browser = await chromium.launch({executablePath:process.env.YMM_CHROMIUM || undefined});
  try {
    const page = await browser.newPage();
    await page.route('**/*', route => route.fulfill({contentType:'text/html',body:'<!doctype html><html><head></head><body><main>YMM</main></body></html>'}));
    // Run the real renderer initialization, with only the native IPC boundary replaced.
    await page.addInitScript({content:`{
      let maximized=false, sink;
      window.actions=[];window.consumed=[];window.openFromOS=link=>sink.onmessage(link);
      window.__TAURI__={core:{Channel:class {},invoke:async(_command,{action,payload,deepLinkChannel})=>{
        if(action==='ymm-window-control'){window.actions.push(payload);if(payload==='maximize')maximized=!maximized;}
        if(action==='ymm-deep-link-listen'){sink=deepLinkChannel;sink.onmessage({trackId:'42',albumId:'7'});}
        if(action==='ymm-deep-link-consumed')window.consumed.push(payload);
        return {maximized,zoomInfo:{}};
      }}};
    }\n`+source});
    await page.goto('http://127.0.0.1:18770/');
    for (const action of ['minimize','maximize','close']) {
      await page.keyboard.press('Tab');
      const focused=page.locator(':focus');
      assert.equal(await focused.getAttribute('data-window-action'),action);
      assert.notEqual(await focused.evaluate(el=>getComputedStyle(el).outlineStyle),'none');
      await page.keyboard.press('Enter');
      if(action==='maximize') await page.getByRole('button',{name:'Восстановить'}).waitFor();
    }
    assert.deepEqual(await page.evaluate(()=>window.actions),['minimize','maximize','close']);
    const links=await page.evaluate(()=>{
      const receive=[];const unsubscribe=window.ymmDesktop.onDeepLink(link=>{
        receive.push(link.trackId+':'+link.albumId);
        window.ymmDesktop.deepLinkConsumed(link.trackId);
      });
      window.openFromOS({trackId:'77',albumId:''});
      unsubscribe();window.openFromOS({trackId:'99',albumId:'8'});
      return {receive,consumed:window.consumed};
    });
    assert.deepEqual(links,{receive:['42:7','77:'],consumed:['42','77']});
    console.log('Tauri renderer: keyboard window controls, pending/live native link delivery and unsubscribe passed');
  } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1;});
