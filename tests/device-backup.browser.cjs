const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const zlib=require('node:zlib');
const {crc32}=require('../src/zip');
const {chromium}=require('C:/Users/Tunix/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
function deflated(entries){
  const locals=[],central=[];let offset=0;
  for(const [name,value] of entries){const n=Buffer.from(name),data=Buffer.from(value),packed=zlib.deflateRawSync(data),crc=crc32(data),h=Buffer.alloc(30),c=Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50);h.writeUInt16LE(20,4);h.writeUInt16LE(8,8);h.writeUInt32LE(crc,14);h.writeUInt32LE(packed.length,18);h.writeUInt32LE(data.length,22);h.writeUInt16LE(n.length,26);
    c.writeUInt32LE(0x02014b50);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt16LE(8,10);c.writeUInt32LE(crc,16);c.writeUInt32LE(packed.length,20);c.writeUInt32LE(data.length,24);c.writeUInt16LE(n.length,28);c.writeUInt32LE(offset,42);
    locals.push(h,n,packed);central.push(c,n);offset+=30+n.length+packed.length;
  }
  const dir=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(dir.length,12);end.writeUInt32LE(offset,16);return Buffer.concat([...locals,dir,end]);
}
(async()=>{
  let browser;const requests=[];
  const manifest={type:'ymm-backup',tracks:[{trackId:'42',archivePath:'audio/42.mp3',originalName:'Original'},{trackId:'43',archivePath:'audio/43.mp3',enabled:false}],covers:[{trackId:'42',archivePath:'covers/42.png'}],renames:{42:'Имя с ПК'},uploads:{}};
  const compressed=deflated([['folder/manifest.json','\ufeff'+JSON.stringify(manifest)],['folder/audio/42.mp3','imported music'],['folder/audio/43.mp3','disabled music'],['folder/covers/42.png','cover fixture']]);
  const server=http.createServer((req,res)=>{requests.push([req.method,req.url]);if(req.url==='/fixture.zip'){res.end(compressed);return;}
    const name={'/local.js':'local-audio.js','/backup.js':'device-backup.js'}[req.url];res.setHeader('Content-Type',name?'text/javascript':'text/html');res.end(name?fs.readFileSync(require('node:path').join(__dirname,'../public/js',name)):'<script src="/backup.js"></script><script src="/local.js"></script>');});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  try{
    browser=await chromium.launch({channel:process.env.YMM_TEST_BROWSER||'msedge',headless:true});const page=await browser.newPage();await page.goto('http://127.0.0.1:'+server.address().port);
    let result=await page.evaluate(async()=>{
      const local=window.ymmLocalAudio;await local.init('a');await local.put('42',new File(['previous music'],'old.mp3'));
      const file=await(await fetch('/fixture.zip')).blob();file.arrayBuffer=()=>{throw Error('Whole ZIP read forbidden');};
      const progress=[];const imported=await local.importBackup(file,p=>progress.push(p));
      // New backup takes precedence without deleting the previous individual file.
      const track=local.decorate({id:'42',durationMs:1,title:'Original',cover:''});const value=await(await fetch(await local.resolve('42'))).text();
      return {imported:imported.counts,value,title:track.title,cover:await(await fetch(track.cover)).text(),enabled:local.has('42'),disabled:!local.has('43'),albumUnchanged:local.decorate({id:'42',title:'Album'}).title==='Album',progress:progress.at(-1)};
    });
    assert.deepEqual(result,{imported:{tracks:2,covers:1,renames:1,uploads:0},value:'imported music',title:'Имя с ПК',cover:'cover fixture',enabled:true,disabled:true,albumUnchanged:true,progress:100});
    await page.reload();
    result=await page.evaluate(async()=>{
      const local=window.ymmLocalAudio,zip=window.ymmDeviceBackup;await local.init('a');const persisted=local.has('42');await local.init('b');const isolated=!local.has('42');await local.init('a');
      const man={type:'ymm-backup',tracks:[{trackId:'99',archivePath:'audio/99.mp3'},{trackId:'42',archivePath:'audio/42.mp3'}]};
      const bad=await zip.write([{name:'manifest.json',blob:new Blob([JSON.stringify(man)])},{name:'audio/99.mp3',blob:new Blob(['staged'])},{name:'audio/42.mp3',blob:new Blob(['corrupt']),crc:0}]);let rejected=false;
      try{await local.importBackup(bad);}catch(e){rejected=/CRC/.test(e.message);}
      const preserved=await(await fetch(await local.resolve('42'))).text()==='imported music',rolledBack=!local.has('99');
      await local.setEnabled('42',false);const disabled=!local.has('42')&&local.list().find(t=>t.id==='42').replacementEnabled===false;await local.setEnabled('42',true);const reenabled=await(await fetch(await local.resolve('42'))).text()==='imported music';
      const linkClick=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){};const exported=await local.exportBackup();HTMLAnchorElement.prototype.click=linkClick;
      await local.init('b');await local.importBackup(exported);const roundtrip=local.decorate({id:'42',durationMs:1}).title==='Имя с ПК'&&await(await fetch(await local.resolve('42'))).text()==='imported music'&&!local.has('43');
      return {persisted,isolated,rejected,preserved,rolledBack,roundtrip,disabled,reenabled};
    });
    assert(Object.values(result).every(Boolean),JSON.stringify(result));
    console.log('Device ZIP: DEFLATE/nested/BOM/CRC rollback/persistence/account isolation/export roundtrip PASS');
    // A real 400 MiB archive, imported one 40 MiB entry at a time into isolated IndexedDB.
    result=await page.evaluate(async()=>{
      await window.ymmLocalAudio.init('large');const zip=window.ymmDeviceBackup,chunk=new Uint8Array(1024*1024),blob=new Blob(Array(40).fill(chunk));
      const man={type:'ymm-backup',tracks:Array.from({length:10},(_,i)=>({trackId:'large'+i,archivePath:'audio/'+i+'.mp3'}))};
      const entries=[{name:'manifest.json',blob:new Blob([JSON.stringify(man)])}].concat(man.tracks.map(t=>({name:t.archivePath,blob})));
      const file=await zip.write(entries);file.arrayBuffer=()=>{throw Error('Whole 400 MiB ZIP read forbidden');};let percent=0;
      const imported=await window.ymmLocalAudio.importBackup(file,p=>percent=p);return {size:file.size,tracks:imported.counts.tracks,percent,available:window.ymmLocalAudio.has('large9')};
    });
    assert(result.size>400*1024*1024);assert.equal(result.tracks,10);assert.equal(result.percent,100);assert(result.available);
    assert(requests.every(([method])=>method==='GET'),'no files sent to server');
    console.log('400 MiB device import PASS (10 files, 100%, no whole-archive read and no HTTP upload)');
  }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
