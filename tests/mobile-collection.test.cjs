const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
test('collection colour uses personal metadata, never arbitrary art or hidden blocks',()=>{
  const code=fs.readFileSync('src/yandex/catalog.js','utf8');
  const read=vm.runInNewContext(code.slice(code.indexOf('function collectionMusicColor'),code.indexOf('async function collectionLanding'))+';collectionMusicColor');
  assert.equal(read({musicColor:{hex:'68ff35'}}),'#68ff35');
  assert.equal(read({blocks:[{type:'playlist',data:{color:'#ff0000'}},{type:'wave',hidden:true,musicColor:'#111111'},{type:'MY_WAVE',data:{backgroundColor:'#00ab12'}}]}),'#00ab12');
  assert.equal(read({blocks:[{data:{musicColor:'url(foo)'}}]}),'');
});
