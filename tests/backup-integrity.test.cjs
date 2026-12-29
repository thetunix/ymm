const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { Readable } = require('node:stream');
const { test } = require('node:test');
const { zipWrite } = require('../src/zip');

test('Import API rejects incomplete or damaged backup before replacing any local data', async t => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'ymm-backup-integrity-'));
  t.after(() => fs.rm(temp,{recursive:true,force:true}));
  process.env.YMM_DATA_DIR=temp;
  const { db } = require('../src/store'), backup = require('../src/routes/backup');
  db.meta.ownerUid='owner';
  async function restore(buf) {
    const req=Readable.from([buf]); req.method='POST';
    let status,data;
    const res={writeHead(code){status=code;},end(body){data=JSON.parse(body);}};
    await backup({req,res,p:'/api/import',s:{uid:'owner',login:'tester'}});
    return {status,data};
  }
  const track={trackId:'42',archivePath:'audio/42.wav',originalName:'Original'};
  const pack=(more, value)=>zipWrite([{name:'manifest.json',data:JSON.stringify({type:'ymm-backup',tracks:[track],...more})},{name:track.archivePath,data:value}]);
  const audio=path.join(temp,'audio','42.wav');
  assert.equal((await restore(pack({},'ORIGINAL BYTES'))).status,200);
  for(const [name,archive] of [
    ['missing cover',pack({covers:[{trackId:'42',archivePath:'covers/42.png'}]},'NEW AUDIO')],
    ['invalid late track',pack({tracks:[track,null]},'NEW AUDIO')],
    ['duplicated track',pack({tracks:[track,track]},'NEW AUDIO')],
    ['bad metadata map',pack({renames:'wrong map'},'NEW AUDIO')],
    ['damaged audio',(()=>{const buf=pack({},'NEW AUDIO');buf[buf.indexOf('NEW AUDIO')]^=1;return buf;})()],
  ]){
    const res=await restore(archive);
    assert.equal(res.status,400,name+' should be rejected');
    assert.equal(res.data.ok,false);
    assert.equal(await fs.readFile(audio,'utf8'),'ORIGINAL BYTES',name+' must not change audio');
    assert.equal(db.replacements['42'].title,'Original');
    assert.deepEqual(Object.keys(db.renames),[]);
  }
  assert.equal((await restore(pack({},'GOOD REPLACEMENT'))).status,200);
  assert.equal(await fs.readFile(audio,'utf8'),'GOOD REPLACEMENT');
});
