'use strict';
const assert=require('node:assert/strict'),test=require('node:test');
const {index,create,extension}=require('../public/js/local-export-library');
function fixture(name,rel,content){const f=new File([content],name);Object.defineProperty(f,'webkitRelativePath',{value:rel});return f;}
const wav='RIFF\x18\0\0\0WAVE'+'synthetic';
test('match exact local IDs, optional extensions, folder root or tracks root; do not guess duplicates',()=>{
 const a=fixture('123','Library/tracks/123',wav),b=fixture('u7.wav','tracks/u7.wav',wav);
 const c=fixture('11','Library/tracks/11',wav),d=fixture('11.mp3','Library/tracks/11.mp3',wav);
 const list=[a,b,c,d,fixture('1234.wav','Library/not-tracks/1234.wav',wav),fixture('99.mp3','Library/tracks/deeper/99.mp3',wav),fixture('777','Library/../777',wav)];
 const got=index(list);assert.deepEqual([...got.byId.keys()],['123','u7']);assert.equal(got.byId.get('123'),a);assert.ok(got.ambiguous.has('11'));
});
test('local library sessions are explicit, cancellation does not wipe, no account crossing',()=>{
 const lib=create(),f=fixture('123','tracks/123',wav);
 assert.equal(lib.get('a','123'),null);assert.equal(lib.attach('a',[f]),true);
 assert.equal(lib.get('a','123'),f);assert.equal(lib.attach('a',[]),false);assert.equal(lib.get('a','123'),f);
 lib.attachFile('a','456',f);assert.equal(lib.get('a','456'),f);
 assert.equal(lib.get('b','123'),null);assert.equal(lib.get('a','456'),null);
 lib.attach('a',[f]);lib.clear('a');assert.equal(lib.get('a','123'),null);
 assert.throws(()=>lib.attach('a',[fixture('99','x/other/99',wav)]));
});
test('extensionless own folder fixture recognizes container (no rename into false format)',async()=>{
 assert.equal(await extension(fixture('123','tracks/123',wav)),'wav');
 assert.equal(await extension(fixture('123.mp3','tracks/123.mp3',wav)),'wav');
 assert.equal(await extension(fixture('124','tracks/124','ID3synthetic-fixture')),'mp3');
 await assert.rejects(extension(fixture('123.mp3','tracks/123.mp3','MZinvalid')));
});
