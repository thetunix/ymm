// Actual backup integration, not arbitrary text masquerading as MP3.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const { launchChromium } = require('./helpers/browser.cjs');
// This opt-in integration uses a known external fixture; never search user drives for backups.
const archive=process.argv[2] || process.env.YMM_TEST_BACKUP;
if (!archive || !fs.existsSync(archive) || !fs.statSync(archive).isFile()) {
  console.error('Usage: node tests/imported-playback.browser.cjs <reference-backup.zip>');
  process.exit(1);
}
const root=path.resolve(__dirname,'../public'),requests=[],errors=[];
(async()=>{
  let browser;const server=http.createServer((req,res)=>{
    const url=new URL(req.url,'http://localhost');requests.push(url.pathname);
    if(url.pathname==='/fixture.zip'){res.setHeader('Content-Type','application/zip');fs.createReadStream(archive).pipe(res);return;}
    if(url.pathname.startsWith('/api/')){
      res.setHeader('Content-Type','application/json');
      if(url.pathname==='/api/me')res.end(JSON.stringify({ok:true,me:{uid:'integration-fixture',admin:true},stats:{}}));
      else if(url.pathname.startsWith('/api/stream/')){res.statusCode=418;res.end('{"error":"Local replacement must not request server audio"}');}
      else if(url.pathname==='/api/track'||url.pathname==='/api/tracks'){
        const ids=(url.searchParams.get('ids')||url.searchParams.get('id')||'').split(',');
        const tracks=ids.map(id=>({id,title:'Catalog '+id,artist:'Fixture Artist',durationMs:180000,cover:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='}));
        res.end(JSON.stringify({ok:true,items:tracks,track:tracks[0]}));
      }else res.end(JSON.stringify({ok:true,items:[],ids:[],counts:{},blocks:[]}));return;
    }
    const file=path.resolve(root,'.'+(url.pathname==='/'?'/app.html':url.pathname));if(!file.startsWith(root+path.sep)){res.statusCode=403;res.end();return;}
    if(!fs.existsSync(file)){res.statusCode=404;res.end();return;}
    res.setHeader('Content-Type',{'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml'}[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  try{
    browser=await launchChromium();const page=await browser.newPage({viewport:{width:375,height:812},userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 Version/27.0 Mobile/15E148 Safari/604.1'});
    page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:'+server.address().port);await page.waitForFunction(()=>typeof me!=='undefined'&&me&&typeof window.ymmLocalAudio==='object');
    const counts=await page.evaluate(async()=>{const f=await(await fetch('/fixture.zip')).blob();window.fixtureManifest=(await window.ymmDeviceBackup.open(f)).manifest;return (await window.ymmLocalAudio.importBackup(f)).counts;});
    console.log('Actual ZIP imported:',counts);
    await page.evaluate(()=>showMyTracks());await page.waitForSelector('#replacementList .tr');
    const metadata=await page.evaluate(()=>({track:window.ymmLocalAudio.list().find(t=>t.id==='60441416'),placeholderTitles:window.ymmLocalAudio.list().filter(t=>/^track\s*\[/i.test(t.title)).length}));
    console.log('Imported track metadata:',metadata);
    assert.equal(metadata.placeholderTitles,0);assert.equal(metadata.track.title,'Ешка');assert(metadata.track.cover);assert(metadata.track.artist);
    const allMetadata=await page.evaluate(()=>{
      const items=window.ymmLocalAudio.list(),byId=new Map(items.map(t=>[t.id,t]));
      return {renames:Object.entries(fixtureManifest.renames).every(([id,title])=>byId.get(id)&&byId.get(id).title===title),covers:fixtureManifest.covers.every(c=>byId.get(c.trackId)&&byId.get(c.trackId).cover.startsWith('blob:')),uploads:items.filter(t=>t.uploaded).length};
    });assert(allMetadata.renames);assert(allMetadata.covers);assert.equal(allMetadata.uploads,counts.uploads);
    assert.equal(await page.evaluate(()=>TRK('60441416')&&TRK('60441416').title),'Ешка','rendering uploads must not break replacement title/menu lookup');
    // Click a real player target so user activation and gain setup are exercised.
    await page.evaluate(()=>{setSetting('audioFade',1);window.testImportedList=window.ymmLocalAudio.list();const t=testImportedList.find(t=>t.id==='60441416');const b=document.createElement('button');b.id='testPlay';b.textContent='Play fixture';b.style='position:fixed;z-index:99999;top:350px';b.onclick=()=>playQueue([t],0);document.body.appendChild(b);});
    await page.locator('#testPlay').click();await page.waitForFunction(()=>audio.currentTime>0.5||audio.error,{},{timeout:15000});
    const playback=await page.evaluate(()=>({time:audio.currentTime,paused:audio.paused,source:audio.src,mediaError:audio.error&&audio.error.code,context:playerFxContext&&playerFxContext.state,title:cur_track().title}));
    console.log('Actual MP3 playback:',playback);assert(playback.time>0.5);assert(!playback.paused);assert.equal(playback.mediaError,null);assert(playback.source.startsWith('blob:'));
    await page.evaluate(()=>{window.outputAnalyser=playerFxContext.createAnalyser();playerFxGain.connect(outputAnalyser);window.audioEnergy=()=>{const a=new Float32Array(2048);outputAnalyser.getFloatTimeDomainData(a);return a.reduce((sum,v)=>sum+v*v,0)/a.length;};audio.currentTime=Math.min(12,audio.duration/2);});
    await page.waitForFunction(()=>audioEnergy()>0.000001,{},{timeout:10000});
    // First async read and later cached reads must both use the right saved file.
    await page.evaluate(()=>{const b=document.getElementById('testPlay');b.onclick=()=>playQueue([testImportedList.find(t=>t.id==='76711317')],0);});await page.locator('#testPlay').click();
    await page.waitForFunction(()=>cur_track().id==='76711317'&&audio.currentTime>0.5&&audio.src.startsWith('blob:'),{},{timeout:15000});
    await page.evaluate(()=>{const b=document.getElementById('testPlay');b.onclick=()=>playQueue([testImportedList.find(t=>t.id==='60441416')],0);});await page.locator('#testPlay').click();
    await page.waitForFunction(()=>cur_track().id==='60441416'&&audio.currentTime>0.5&&audio.src.startsWith('blob:'),{},{timeout:15000});
    // Enabling a disabled local replacement must not PATCH the shared server state.
    await page.evaluate(async()=>{const b=document.getElementById('testPlay');b.onclick=()=>{sheetTrack=window.ymmLocalAudio.list().find(t=>t.replacementEnabled===false);window.testEnabledId=sheetTrack.id;return act_toggle_replace();};});await page.locator('#testPlay').click();await page.waitForFunction(()=>window.ymmLocalAudio.has(testEnabledId));
    const catalogCalls=requests.filter(p=>p==='/api/tracks').length;
    await page.evaluate(()=>pausePlayback());await page.reload();await page.waitForFunction(()=>typeof me!=='undefined'&&me&&typeof window.ymmLocalAudio==='object');await page.evaluate(()=>showMyTracks());await page.waitForSelector('#replacementList .tr');
    const persisted=await page.evaluate(()=>{const t=window.ymmLocalAudio.list().find(t=>t.id==='60441416');return {title:t.title,artist:t.artist,cover:!!t.cover,enabled:window.ymmLocalAudio.has(t.id)};});
    assert.equal(persisted.title,'Ешка');assert(persisted.artist&&persisted.cover&&persisted.enabled);assert.equal(requests.filter(p=>p==='/api/tracks').length,catalogCalls,'metadata cache survives reload');
    const serverAudio=requests.filter(p=>p.startsWith('/api/stream/'));console.log('Server audio requests:',serverAudio,'Page errors:',errors);
    assert.equal(errors.length,0);assert.equal(serverAudio.length,0,'local playback must never send an audio request to the server');
    assert(!requests.some(p=>p.startsWith('/api/replace/')),'local toggle never mutates shared replacements');
    console.log('Backup/player integration PASS ('+fs.statSync(archive).size+' byte ZIP, Chromium, not a physical iPhone)');
  }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
