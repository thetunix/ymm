'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const engine=process.env.YMM_TEST_ENGINE||'chromium';
const runner=require(process.env.YMM_PLAYWRIGHT||'playwright')[engine];
const root=path.join(__dirname,'../public'),initial=['u1','42','u2'],moved=['42','u2','u1'];
async function check(browser,width){
  const phone=width<900;
  const ctx=await browser.newContext({viewport:{width,height:phone?844:900},...(phone?{hasTouch:true,isMobile:true,userAgent:engine==='webkit'?'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1':'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Mobile Safari/537.36'}:{}),reducedMotion:'reduce'}),p=await ctx.newPage();
  let order=initial,forkOffline=false,uid='12',uploads=[],outsideWrites=[];
  await ctx.route('**/*',async r=>{
    const u=new URL(r.request().url()),s=u.pathname;
    if(u.hostname!=='ymm.test'&&!['GET','HEAD','OPTIONS'].includes(r.request().method()))outsideWrites.push(s);
    if(u.hostname==='raw.githubusercontent.com'&&s.endsWith('.json')){
      if(forkOffline)return r.abort();
      const f=s.endsWith('list_v2.json');
      return r.fulfill({headers:{'access-control-allow-origin':'*'},json:f?{sources:[]}:
        {tracks:{u1:{},u2:{}},uploads:{u1:{title:'Раз',albumId:'a8',discNumber:1},u2:{title:'Два',albumId:'a8',discNumber:2}},
          albums:{a8:{title:'Порядок',trackIds:order,trackDiscs:{42:2}}}}});
    }
    if(u.hostname!=='ymm.test')return r.abort();
    if(s==='/api/img')return r.fulfill({path:path.join(root,'img/heart.png')});
    if(s==='/api/vibe-shader')return r.fulfill({path:path.join(root,'js/vibe-shader.json')});
    if(s==='/api/upload'){assert.equal(r.request().method(),'POST');uploads.push(Object.fromEntries(u.searchParams));return r.fulfill({json:{ok:true,id:'u700'}});}
    if(s.startsWith('/api/')){
      const data={'/api/me':{me:{uid,name:'Тест',admin:width>900},stats:{}},
        '/api/tracks':{items:[{id:'42',title:'Настоящий',artist:'Артист',albumId:'55',discNumber:9,trackNumber:12,durationMs:1000}]},
        '/api/uploaded':{items:[{id:'u9',title:'Из загруженных',artist:'Тест',uploaded:true}]},
        '/api/search':{items:[{id:'99',title:'Результат поиска',artist:'Исполнитель',albumId:'185'}]},
        '/api/album':{album:{id:'77',title:'Официальный'},items:[{id:'77',title:'Официальный трек'}]}}[s]||{items:[],ids:[],blocks:[]};
      return r.fulfill({json:{ok:true,...data}});
    }
    const file=path.join(process.env.YMM_ORDER_BASELINE_ROOT||root,s==='/'?'app.html':s);
    return r.fulfill(fs.existsSync(file)&&fs.statSync(file).isFile()?{path:file}:{status:404});
  });
  async function verify(ids){
    await p.waitForFunction(expected=>JSON.stringify([...document.querySelectorAll('#lst .tr')].map(r=>r.dataset.id))===JSON.stringify(expected),ids);
    assert.deepEqual(await p.evaluate(()=>window._alb.map(r=>String(r.id))),ids);
  }
  async function show(ids){
    await p.goto('https://ymm.test/');await p.locator('.home-quicks').waitFor();
    // Model the mobile file-storage path; the upstream catalog stays mocked, but IndexedDB and local audio are real.
    if(width<900)await p.evaluate(()=>{window.ymmDirect={};});
    await p.evaluate(()=>openAlbum('a8'));await p.locator('#lst .tr').first().waitFor();
    await verify(ids);
  }
  async function expire(){
    await p.evaluate(()=>{for(const filename of ['custom_tracks.json','list_v2.json']){
      const k='ymm.public-library.v1.'+filename,val=localStorage.getItem(k);
      if(!val)throw Error('missing snapshot');localStorage.setItem(k,'1'+val.slice(val.indexOf('\n')));
    }});
  }
  try{
    await show(initial);await expire();order=moved;await show(moved);
    await expire();forkOffline=true;await show(moved);
    assert.equal(await p.locator('.album-title').innerText(),'Порядок');
    const modal=p.locator('#albumOrderDialog'),menu=p.locator('.album-menu-button'),item=p.getByRole('button',{name:'Порядок треков',exact:true});
    const tap=target=>phone?target.tap():target.click();
    const capture=process.env.YMM_ORDER_CAPTURES;
    if(capture){fs.mkdirSync(capture,{recursive:true});await p.evaluate(()=>document.fonts.ready);await p.screenshot({path:path.join(capture,engine+'-'+width+'-album.png')});}
    if(process.env.YMM_ORDER_BASELINE_ONLY)return;
    const edit=async()=>{
      assert.equal(await p.locator('.album-order-tools,.album-order-launch').count(),0,'no duplicate below album');
      await tap(menu);await p.locator('#sheet.on').waitFor();
      assert.equal(await item.count(),1,'one editable action in menu');
      assert.ok(await item.locator('svg path').count()>0,'uses real YMM queue icon');
      if(capture&&!fs.existsSync(path.join(capture,engine+'-'+width+'-menu.png'))){await p.waitForTimeout(300);await p.screenshot({path:path.join(capture,engine+'-'+width+'-menu.png')});}
      if(process.env.YMM_ORDER_VISUAL_ONLY) return;
      if(phone)await tap(item);else{await item.focus();await p.keyboard.press('Enter');}
      await modal.waitFor();await p.locator('#sheet.on').waitFor({state:'hidden'});
    };
    await edit();if(process.env.YMM_ORDER_VISUAL_ONLY)return;await modal.locator('option[value="u9"]').waitFor({state:'attached'});
    await modal.locator('.ao-candidate').selectOption('u9');await modal.locator('.ao-place').fill('2');
    await modal.locator('.ao-insert').click();
    const row=(id)=>modal.locator('li[data-id="'+id+'"]');
    if(width>900){await row('u1').dragTo(row('42'));}else{
      await row('u1').locator('.ao-name').click();await modal.locator('.ao-to').fill('1');await modal.locator('.ao-move').click();
      await row('42').locator('.ao-down').click();await row('42').locator('.ao-up').click();
    }
    const edited=['u1','42','u9','u2'];
    assert.deepEqual(await modal.locator('li').evaluateAll(xs=>xs.map(x=>x.dataset.id)),edited);
    await modal.locator('.ao-save').click();await modal.waitFor({state:'detached'});await verify(edited);
    await show(edited);
    await edit();await row('u1').locator('.ao-down').click();await modal.locator('.ao-cancel').click();await verify(edited);
    uid='13';await show(moved);uid='12';await show(edited);
    await edit();await modal.locator('.ao-query').fill('результат');await modal.locator('option[value="99"]').waitFor({state:'attached'});
    await modal.locator('.ao-candidate').selectOption('99');await modal.locator('.ao-place').fill('1');
    await modal.locator('.ao-insert').click();await modal.locator('.ao-save').click();await modal.waitFor({state:'detached'});await show(['99',...edited]);
    await p.evaluate(()=>openAlbum('77'));await p.locator('.album-title').waitFor();
    assert.equal(await p.locator('.album-title').innerText(),'Официальный');
    assert.equal(await p.locator('.album-order-launch').count(),0,'unmodified official albums have no duplicate');
    await tap(menu);await p.locator('#sheet.on').waitFor();
    assert.equal(await item.count(),0,'unmodified official albums have no editor in menu');
    assert.equal(await p.locator('#sheet .sit').filter({hasText:'Поделиться'}).count(),1,'other actions remain');
    await p.keyboard.press('Escape');
    await show(['99',...edited]);
    {
      await p.locator('.album-menu-button').click();
      const fc=p.waitForEvent('filechooser');await p.locator('#sheet .sit').filter({hasText:'Загрузить трек'}).click();
      // A genuine tiny PCM file exercises the normal file chooser/metadata path without a live upload.
      const wav=Buffer.alloc(124);wav.write('RIFF');wav.writeUInt32LE(116,4);wav.write('WAVEfmt ',8);
      wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);
      wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(80,40);
      await (await fc).setFiles({name:'Демо.wav',mimeType:'audio/wav',buffer:wav});
      await p.locator('#uploadTrackPosition').fill('2');await p.locator('#uploadTrackSubmit').click();
      if(width>900){
        await p.locator('#lst .tr[data-id="u700"]').waitFor();await show(['99','u700',...edited]);
        assert.equal(uploads.length,1);assert.equal(uploads[0].title,'Демо');assert.equal(uploads[0].albumId,undefined);
      }else{
        const localRow=p.locator('#lst .tr[data-id^="local-"]');await localRow.waitFor();const lid=await localRow.getAttribute('data-id');
        await show(['99',lid,...edited]);assert.equal(uploads.length,0);
        const blob=await p.evaluate(async id=>(await window.ymmLocalAudio.resolve(id)),lid);
        assert.equal(typeof blob,'string');assert.match(blob,/^blob:/);
      }
    }
    assert.deepEqual(outsideWrites,[]);
    console.log(width+'px: order/queue + offline restart; actual editor insert, move, cancel, account isolation and catalog search'+(width>900?', mouse drag and file upload at chosen position.':', mobile position and arrow buttons.'));

  }finally{await ctx.close();}
}
(async()=>{const b=await runner.launch({executablePath:engine==='webkit'?process.env.YMM_WEBKIT:process.env.YMM_CHROMIUM});try{for(const w of [1440,390])await check(b,w);}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
