const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {zipWrite,unzip}=require('../src/zip');
function fixture(){
  const writes=new Map(),db={replacements:{},covers:{},renames:{},uploads:{}};
  const context={module:{exports:{}},Buffer,Date,require:name=>{
    if(name==='fs')return {writeFileSync:(name,data)=>writes.set(name,data)};
    if(name==='path')return require('node:path');
    if(name==='./config')return {AUDIO_DIR:'test-audio',COVERS_DIR:'test-covers'};
    if(name==='./store')return {db,save:{replacements(){},covers(){},renames(){},uploads(){}}};
    if(name==='./log')return {log(){}};
    if(name==='./zip')return {unzip};
    throw Error(name);
  }};
  vm.runInNewContext(fs.readFileSync(require.resolve('../src/backupImport'),'utf8'),context);
  return {importBackup:context.module.exports.importBackup,writes,db};
}
const man={type:'ymm-backup',tracks:[{trackId:'123',archivePath:'audio/123.mp3',originalName:'Трек'}],covers:[],renames:{123:'Новое имя'}};
for(const prefix of ['', 'desktop-backup/']){
  const f=fixture();
  const counts=f.importBackup(zipWrite([{name:prefix+'manifest.json',data:Buffer.from('\ufeff'+JSON.stringify(man))},{name:prefix+'audio/123.mp3',data:Buffer.from('fixture audio')}]),'test');
  assert.equal(counts.tracks,1);assert.equal(counts.renames,1);assert.equal(f.writes.size,1);
  assert.equal(f.db.replacements['123'].title,'Новое имя');
}
const f=fixture();
assert.throws(()=>f.importBackup(zipWrite([{name:'a/manifest.json',data:'{}'},{name:'b/manifest.json',data:'{}'}]),'test'),/несколько бэкапов/);
assert.equal(f.writes.size,0);
assert.throws(()=>f.importBackup(zipWrite([{name:'manifest.json',data:JSON.stringify({type:'ymm-backup',tracks:{}})}]),'test'),/список треков/);
assert.throws(()=>f.importBackup(Buffer.from('not zip'),'test'),/ZIP/);
console.log('Backup root/nested ZIP, UTF-8 BOM, ambiguity and malformed data PASS (no user data written)');
