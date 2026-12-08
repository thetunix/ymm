'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const bags=new Map();let archiveEntries=[];
const database={
objectStoreNames:{contains:n=>bags.has(n)},createObjectStore:n=>bags.set(n,new Map()),close(){},
transaction(name){const tx={};const store=bags.get(name);tx.objectStore=()=>Object.fromEntries(['get','getAllKeys','put','delete'].map(method=>[method,(value,key)=>{
const req={};queueMicrotask(()=>{if(method==='get')req.result=store.get(value);if(method==='getAllKeys')req.result=[...store.keys()];if(method==='put'){store.set(key,value);req.result=key;}if(method==='delete')store.delete(value);if(req.onsuccess)req.onsuccess();if(tx.oncomplete)tx.oncomplete();});return req;}]));
return tx;}
};
const indexedDB={open(){const req={result:database};queueMicrotask(()=>{if(!bags.size&&req.onupgradeneeded)req.onupgradeneeded();if(req.onsuccess)req.onsuccess();});return req;}};
const window={indexedDB,ymmDeviceBackup:{write:async entries=>{archiveEntries=entries;return new Blob(['archive']);}}};
const document={body:{appendChild(){}},createElement:()=>({click(){},remove(){}})};
vm.runInNewContext(fs.readFileSync('public/js/local-audio.js','utf8'),{window,indexedDB,URL,Blob,navigator:{storage:{persist:async()=>true}},document,setTimeout:()=>0});
(async()=>{
const api=window.ymmLocalAudio;await api.init('42');
const file=Object.assign(new Blob(['audio'],{type:'audio/mpeg'}),{name:'test.mp3'});
await api.putUpload('local-one',file,{title:'Local',artistName:'Artist',durationMs:1000});
assert.equal(api.list()[0].uploaded,true);assert((await api.resolve('local-one')).startsWith('blob:'));
await api.setRename('local-one','Renamed');assert.equal(api.list()[0].title,'Renamed');
await api.setCover('local-one',Object.assign(new Blob(['image'],{type:'image/png'}),{name:'cover.png'}));
assert(api.list()[0].cover.startsWith('blob:'));
await api.exportBackup();assert(archiveEntries.some(e=>e.name==='audio/local-one.mp3'));
await api.put('123',file);assert(api.list().some(t=>t.id==='123'));assert(api.contains('123'));
const firstRevision=api.revision('123');
await api.put('123',file);assert.notEqual(api.revision('123'),firstRevision);
await api.setEnabled('123',false);assert.equal(api.has('123'),false);
await api.init('42');assert.equal(api.has('123'),false);assert(api.contains('123'));
await api.setEnabled('123',true);assert.equal(api.has('123'),true);
await api.deleteTrack('local-one');assert(!api.list().some(t=>t.id==='local-one'));
await api.init('43');assert.equal(api.list().length,0);
console.log('PASS: local upload/list/resolve, rename, cover, backup, replacement toggle, deletion, account isolation (in-memory IndexedDB fixture)');
})().catch(e=>{console.error(e);process.exit(1)});
