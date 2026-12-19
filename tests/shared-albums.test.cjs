'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const lib=require('../public/js/shared-library');
const artists=[{id:'12',name:'Ёлка'},{id:'34',name:'Guest'}];
const fixture=()=>lib.parse({
  tracks:{u1:{durationMs:1000},u2:{durationMs:2000},u3:{enabled:false},u4:{}},
  uploads:{u1:{artists},u2:{albumId:'a7',trackNumber:1},u3:{},u4:{albumId:'15',discNumber:2,trackNumber:1}},
  covers:{u2:'.jpg'},renames:{u1:'Песня'},
  albums:{a7:{title:'Новый мир',artists,cover:'.webp',type:'ep',releaseDate:'2026-03-10',
    trackIds:['u1',42,'u2','u1','u3','../x']},a8:{title:'Ещё',artists,releaseDate:'2022-01-02',cover:'/bad.png'}}
});
test('album view respects trackIds, inherits covers and isolates original metadata',async()=>{
  const c=fixture(),t={id:'42',albumId:'99',album:'Original',durationMs:3000};
  const {album,items}=await lib.albumView(c,'a7',async ids=>{assert.deepEqual(ids,['42']);return [t];});
  assert.deepEqual(items.map(t=>t.id),['u1','42','u2']);
  assert.equal(album.trackCount,3);assert.equal(album.totalDurationMs,6000);
  assert.equal(album.type,'ep');assert.equal(items[0].title,'Песня');
  assert.match(items[0].cover,/\/covers\/albums\/a7\.webp$/);
  assert.match(items[2].cover,/\/covers\/u2\.jpg$/);
  assert.equal(items[1].albumId,'a7');assert.equal(items[1].originalAlbumId,'99');
  assert.deepEqual(t,{id:'42',albumId:'99',album:'Original',durationMs:3000});
  assert.equal(c.albums.get('a8').cover,'');
  assert.equal(lib.decorate({ok:false},'/api/track?id=u1',c).track.albumId,'a7');
  assert.equal((await lib.albumView(c,'a999',assert.fail)).ok,false);
});
test('album search, artist credit and last release use the same metadata',()=>{
  const c=fixture();
  assert.equal(lib.decorate({},'/api/searchall?q=мир+елка+новый',c).albums[0].id,'a7');
  assert.equal(lib.decorate({},'/api/search?q=guest+мир&type=album',c).items[0].id,'a7');
  assert.equal(lib.decorate({items:[]},'/api/search?q=guest&type=album&page=1',c).items.length,0);
  const info={albums:[{id:'8',year:2025}]};
  lib.decorate({info},'/api/artist?id=34',c);
  assert.deepEqual(info.albums.map(a=>a.id),['a7','8','a8']);
  assert.equal(lib.decorate({},'/api/artist/tracks?id=12',c).items[0].albumId,'a7');
});
test('discography deduplicates pages before slicing and orders within a year',async()=>{
  const c=fixture(),read=async n=>({ok:true,hasMore:n===0,items:n===0?
    [{id:'1',year:2026,releaseDate:'2026-01-02'}]:
    [{id:'1',year:2026,releaseDate:'2026-01-02'},{id:'2',year:2026,releaseDate:'2026-12-01'}]});
  const pages=await Promise.all([0,1].map(n=>lib.discography(c,'12',n,2,read)));
  assert.deepEqual(pages.flatMap(p=>p.items.map(a=>a.id)),['2','a7','1','a8']);
  assert.equal(pages[1].hasMore,false);
  assert.equal(await lib.discography(c,'99',0,2,assert.fail),null);
});
test('original album positions, old catalogs and number-only batches',async()=>{
  const c=fixture(),data={album:{title:'Original',cover:'image'},items:[{id:1},{id:2,discNumber:2}]};
  lib.decorate(data,'/api/album?id=15',c);
  assert.deepEqual(data.items.map(t=>t.id),[1,'u4',2]);assert.equal(data.items[1].cover,'image');
  const old=lib.parse({tracks:{u9:{}},uploads:{u9:{title:'Legacy'}}});
  assert.equal(old.uploads.get('u9').album,'Загруженное');
  const ids=Array.from({length:53},(_,i)=>String(i+1)),sizes=[];
  const view=await lib.albumView(lib.parse({albums:{a1:{title:'B',trackIds:ids}}}),'a1',async keys=>{
    sizes.push(keys.length);return keys.reverse().map(id=>({id}));
  });
  assert.deepEqual(sizes,[50,3]);assert.deepEqual(view.items.map(t=>t.id),ids);
});
test('numeric parent cover is resolved once, including outside album views',async()=>{
  const c=fixture(),missing=[];
  const data=lib.decorate({items:[]},'/api/tracks?ids=u4',c,missing);
  let reads=0;
  await lib.fillParentCovers([...missing,...missing],async id=>{
    assert.equal(id,'15');reads++;return {title:'Title',cover:'image'};
  });
  assert.equal(reads,1);assert.equal(data.items[0].cover,'image');
  assert.equal(data.items[0].album,'Title');
  assert.equal(c.uploads.get('u4').cover,'');
});
test('image proxy accepts only trusted album paths and rejects redirects',async()=>{
  const vm=require('node:vm'),fs=require('node:fs'),requests=[],status=[];
  const context={module:{},Buffer,AbortSignal,require:name=>name==='../http'?
    {send:(_,code)=>status.push(code),imgType:()=> 'image/webp'}:{},
    fetch:async(url,opts)=>{requests.push([url,opts.redirect]);return new Response('image',{headers:{'content-type':'image/webp'}});}};
  vm.runInNewContext(fs.readFileSync(require.resolve('../src/routes/public'),'utf8'),context);
  const cover=fixture().albums.get('a7').cover;
  for(const src of [cover,cover+'?x',cover.replace('a7','u7'),cover.replace('thetunix','other'),cover.replace('.webp','.svg')]){
    const u=new URL('http://localhost/api/img');u.searchParams.set('u',src);
    await context.module.exports({req:{method:'GET'},res:{},u,p:u.pathname});
  }
  assert.deepEqual(status,[200,400,400,400,400]);assert.deepEqual(requests,[[cover,'error']]);
});
test('artist aliases and album art stay separate from track replacements',()=>{
 const c=lib.parse({artistRenames:{42:'Новое имя'},albumCovers:{55:'.jpeg',66:'.svg'},albumCoverVersions:{55:123},
   tracks:{u2:{}},uploads:{u2:{title:'Song',artists:[{id:'42',name:'Old'}]}},
   albums:{a1:{title:'Song',type:'single',artists:[{id:'42',name:'Old'}],trackIds:['u2'],cover:'.png'}}});
 const row={id:'55',artistList:[{id:'42',name:'Old'}],title:'Album',trackCount:1};
 const track={...row,id:'1',albumId:'55',durationMs:10};
 const data=lib.decorate({info:{artist:{id:42},albums:[row],popularTracks:[track]}},'/api/artist?id=42',c);
 assert.equal(data.info.artist.name,'Новое имя');
 assert.equal(track.artist,'Новое имя');
 assert.equal(track.renamed,undefined);assert.equal(track.customCover,undefined);
 assert.equal(track.cover,row.cover);assert.match(row.cover,/albums\/55\.jpeg\?v=123$/);
 assert.equal(c.albumCovers.has('66'),false);
 assert.equal(c.uploads.get('u2').albumId,'a1');
 assert.equal(lib.decorate({},'/api/searchall?q=новое',c).albums[0].type,'single');
});
test('album aliases affect album and player but never a same-ID track or playlist',async()=>{
 const raw={albumRenames:{15:'Зима',a7:'Снег'},albums:{a7:{title:'Лето',trackIds:[]}}};
 const c=lib.parse(raw);
 const data=lib.decorate({album:{id:15,title:'Old'},items:[{id:15,albumId:15,title:'Track',durationMs:100}]},'/api/album?id=15',c);
 assert.equal(data.album.title,'Зима');
 assert.equal(data.items[0].album,'Зима');
 assert.equal(data.items[0].title,'Track');
 assert.equal(data.items[0].renamed,undefined);
 assert.equal(lib.decorate({items:[{id:15,title:'Mix'}]},'/api/search?type=playlist',c).items[0].title,'Mix');
 assert.equal(lib.decorate({},'/api/searchall?q=зима',c).albums[0].id,'15');
 assert.equal(lib.decorate({},'/api/searchall?q=снег',c).albums[0].id,'a7');
 assert.equal((await lib.albumView(c,'a7')).album.title,'Снег');
 delete raw.albumRenames;
 assert.equal(lib.parse(raw).albums.get('a7').title,'Лето');
});

test('edited original artist, explicit and cover version work without changing audio',()=>{
  const lib=require('../public/js/shared-library.js');
  const c=lib.parse({trackMetadata:{42:{artists:[{id:2,name:'A'}],explicit:false}},covers:{42:'.jpg'},trackCoverVersions:{42:5}});
  const t={id:'42',durationMs:1,explicit:true};
  lib.decorate({items:[t]},'/api/library',c);
  assert.equal(t.artist,'A');
  assert.equal(t.explicit,false);
  assert.ok(t.cover.endsWith('/42.jpg?v=5'));
  assert.equal(t.replaced,undefined);
});
