const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const sends=[],calls=[];
const context={module:{exports:{}},URL,console,require:name=>{
  if(name==='../../public/js/shared-library'){
    const lib=require('../public/js/shared-library');
    return {...lib,load:async()=>lib.parse({tracks:{u1:{}},uploads:{u1:{title:'Upload'}},albums:{a1:{title:'Test',trackIds:['u1','43']}}})};
  }
  if(name==='../yandex')return {getTracks:async(token,ids)=>{calls.push({token,ids});return ids.map(id=>({id,title:'Original '+id,artist:'Artist',durationMs:2000,cover:'https://fixture/cover.jpg'}));}};
  if(name==='../yandex/playback-history')return require('../src/yandex/playback-history');
  if(name==='../yandex/desktop-wave-art')return require('../src/yandex/desktop-wave-art');
  if(name==='../http')return {send:(res,status,data)=>sends.push({status,data})};
  if(name==='../overrides')return {applyOverrides:items=>items};
  if(name==='../uploads')return {uploadedTrack:()=>null};
  if(name==='../store')return {db:{uploads:{}},save:{}};
  throw Error('Unexpected module '+name);
}};
vm.runInNewContext(fs.readFileSync(require.resolve('../src/routes/catalog'),'utf8'),context);
(async()=>{
  async function run(ids){const u=new URL('http://fixture/api/tracks?ids='+encodeURIComponent(ids));return context.module.exports({req:{method:'GET'},res:{},p:u.pathname,u,s:{token:'fixture-token'}});}
  assert.equal(await run('42,43,42'),true);assert.equal(sends.at(-1).status,200);assert.equal(sends.at(-1).data.items.length,2);assert.deepEqual(Array.from(calls[0].ids),['42','43']);
  for(const invalid of ['', '../file','u1x',Array.from({length:51},(_,i)=>String(i)).join(',')]){await run(invalid);assert.equal(sends.at(-1).status,400);}
  assert.equal(calls.length,1);
  await run('u1,42,u1');
  assert.deepEqual(Array.from(calls.at(-1).ids),['42']);
  assert.deepEqual(Array.from(sends.at(-1).data.items,t=>t.id),['u1','42']);
  for(const path of ['/api/album?id=a1','/api/track?id=u1','/api/album?id=a2']){
    const u=new URL('http://fixture'+path);
    await context.module.exports({req:{method:'GET'},res:{},p:u.pathname,u,s:{token:'fixture-token'}});
    assert.equal(sends.at(-1).status,path.endsWith('a2')?404:200);
  }
  assert.equal(calls.length,3);
  assert.deepEqual(Array.from(calls.at(-1).ids),['43']);
  console.log('Device catalog batch: normalized metadata, dedupe, bad IDs and 50-item bound PASS (mock upstream)');
})().catch(e=>{console.error(e);process.exitCode=1;});
