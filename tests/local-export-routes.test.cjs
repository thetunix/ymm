'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
test('only same-account locally uploaded bytes and owned ZIP entries; no external fallback',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ymm-own-export-'));process.env.YMM_DATA_DIR=root;process.env.YMM_RUST_DESKTOP='1';
 const local=require('../src/routes/localExport'),backup=require('../src/routes/backup'),{db}=require('../src/store'),cfg=require('../src/config'),{unzip}=require('../src/zip');
 db.meta.ownerUid='1';const session={uid:'1',login:'fixture'};const sample=Buffer.from('RIFF\x18\0\0\0WAVEfixture\0','binary');
 db.replacements['11']={file:'11.wav',ext:'.wav',addedBy:'fixture'};db.replacements['12']={file:'12.wav',ext:'.wav',addedBy:'other'};db.replacements['13']={file:'13.wav',ext:'.wav',addedBy:'seed'};
 db.replacements['14']={file:'missing.wav',ext:'.wav',addedBy:'fixture'};db.replacements['15']={file:'../outside.wav',ext:'.wav',addedBy:'fixture'};
 db.covers['11']={file:'other.png',ext:'.png',addedBy:'other'};await fs.writeFile(path.join(cfg.COVERS_DIR,'other.png'),'private');
 db.renames['11']='own';db.renames['12']='another';db.renames['777']='unattributed';
 db.uploads['11']={title:'own'};db.uploads['333']={title:'unattributed'};
 await fs.writeFile(path.join(cfg.AUDIO_DIR,'11.wav'),sample);await fs.writeFile(path.join(cfg.AUDIO_DIR,'12.wav'),'other');await fs.writeFile(path.join(root,'outside.wav'),'not audio');
 const srv=http.createServer(async(req,res)=>{try{
   const p=new URL(req.url,'http://127.0.0.1').pathname,ctx={req,res,p,s:session};
   if(!await local.handle(ctx)&&!await backup(ctx)){res.writeHead(404);res.end();}
 }catch(e){if(!res.headersSent)res.writeHead(500);res.end(String(e));}});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+srv.address().port;
 try{
  const result=await fetch(base+'/api/local-export/11',{method:'HEAD'});assert.equal(result.status,200);assert.equal(result.headers.get('x-ymm-local-format'),'wav');assert.equal(Number(result.headers.get('content-length')),sample.length);
  assert.deepEqual(Buffer.from(await(await fetch(base+'/api/local-export/11')).arrayBuffer()),sample);
  for(const id of ['12','13','14','15','16'])assert.equal((await fetch(base+'/api/local-export/'+id)).status,404);
  const zip=await fetch(base+'/api/export?scope=mine');assert.equal(zip.status,200);assert.equal(zip.headers.get('x-ymm-backup-missing'),'2');
  const buf=Buffer.from(await zip.arrayBuffer());assert.equal(Number(zip.headers.get('content-length')),buf.length);
  const files=unzip(buf),man=JSON.parse(files.get('manifest.json').toString());assert.deepEqual([...files.keys()].sort(),['audio/11.wav','manifest.json']);assert.deepEqual(files.get('audio/11.wav'),sample);assert.deepEqual(man.renames,{'11':'own'});assert.deepEqual(Object.keys(man.uploads),['11']);
  session.uid='2';session.login='outsider';assert.equal((await fetch(base+'/api/export?scope=mine')).status,403);assert.equal((await fetch(base+'/api/local-export/11')).status,404);
  process.env.YMM_RUST_DESKTOP='0';session.login='fixture';assert.equal((await fetch(base+'/api/local-export/11')).status,404);
 }finally{await new Promise(r=>srv.close(r));await fs.rm(root,{force:true,recursive:true});}
});
