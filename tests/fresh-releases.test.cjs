'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const client = require('../src/yandex/client');
let request;
client.api = (...args) => request(...args);
const catalog = require('../src/yandex/catalog');
const album = { id: 45, title: 'Премьера', artists: [{id: 54, name: 'Артист'}], coverUri: 'avatars.yandex.net/get-music-1/foo/%%' };

test('incomplete album header recovers from matching track metadata', async () => {
  request = async (_, path) => {
    assert.equal(path, '/albums/45/with-tracks');
    return {volumes: [[{id: 5, title: 'Song', albums: [{id: 90, title:'Other'}, album]}]]};
  };
  const result = await catalog.albumWithTracks('fixture', '45');
  assert.equal(result.album.title, album.title);
  assert.equal(result.album.artist, 'Артист');
  assert.equal(result.album.incomplete, false);
  assert.equal(result.tracks[0].albumId, '90');
  assert.match(result.album.coverHd, /1000x1000/);
});
test('partial track list is marked for retry and uses separate album lookup', async () => {
  request = async (_, path) => path === '/albums' ? [{...album,trackCount: 2}] : {id:45,volumes:[[{id:1,title:'Song'}]]};
  const result = await catalog.albumWithTracks('fixture','45');
  assert.equal(result.tracks[0].cover, result.album.cover);
  assert.equal(result.album.incomplete, true);
  assert.equal(result.album.title, album.title);
});
test('feed refresh reads new releases even when landing already contains albums', async () => {
  let reads = 0;
  request = async (_, path) => {
    if (path === '/landing3') return {blocks:[{type:'new-releases',entities:[{type:'album',data:{...album,id:1,year:2024}}]}]};
    if (path === '/landing3/new-releases') {
      reads++;
      return {newReleases:reads === 1 ? [1] : [45, 1, 45]};
    }
    assert.equal(path, '/albums');
    return [{...album,releaseDate:'2026-12-18'}];
  };
  await catalog.feedBlocks('fixture');
  await catalog.feedBlocks('fixture');
  assert.equal(reads, 1);
  const updated = await catalog.feedBlocks('fixture',true);
  assert.equal(reads, 2);
  assert.deepEqual(updated[0].items.map(item => item.id), ['45','1']);
});

test('desktop shelves normalize nested likes and retain future releases',async()=>{
  request=async(_,path)=>({
    '/users/1/likes/albums':[{album:{...album,releaseDate:'2030-01-01'}},{album:{id:5,title:'Книга',metaType:'audiobook',trackCount:1}}],
    '/personal/top/artists/month':{artists:[
      {artist:{id:8,name:'B'},listenTimeSeconds:359,top:{position:2}},
      {artist:{id:9,name:'A',cover:{uri:'img.example/%%'}},listenTimeSeconds:3900,top:{position:1}},
      {artist:{id:9,name:'Duplicate'}},{artist:{id:'invalid'}}
    ]},
    '/users/1/likes/playlists':[{playlist:{owner:{uid:13},kind:3,title:'P'}}],
  })[path];
  const api=require('../src/yandex');
  const read=type=>api.collectionShelf('x','1',type);
  const items=await read('albums');
  assert.equal(items[0].releaseDate,'2030-01-01');
  assert.equal(items[1].type,'podcast');
  const ranked=await read('artists');
  assert.deepEqual(ranked.map(a=>[a.name,a.position,a.listenTimeSeconds]),[['A',1,3900],['B',2,359]]);
  assert.equal(ranked[0].cover,'https://img.example/400x400');
  assert.equal((await read('playlists'))[0].id,'13:3');
});
test('release shelf uses seven calendar days and ignores future, invalid and unknown dates',()=>{
  const js=require('node:fs').readFileSync(require.resolve('../public/js/app.js'),'utf8');
  const recent=Function(js.slice(js.indexOf('function calendarDay('),js.indexOf('function trackCountLabel('))+'return recentReleases')();
  const items=['2026-11-29','2026-12-13','2026-12-14','2026-12-20T00:00:00+03:00','2026-12-21','','2026-12-40'].map((releaseDate,id)=>({entityType:'album',releaseDate,id}));
  assert.deepEqual(recent(items,Date.UTC(2026,11,20)).map(a=>a.id),[3,2]);
});

test('recap follows the active collection layout, never a saved title',async()=>{
  let blocks=[];
  request=async(_,path,options)=>{
    assert.equal(path,'/landing/skeleton/web_collection');
    assert.equal(options.allowUnwrapped,true);
    return {blocks};
  };
  const read=()=>catalog.collectionShelf('x','1','recap');
  assert.deepEqual(await read(),[]);
  const recap={data:{title:'Мой 2027',source:{uri:'/users/7/playlists/8'}}};
  blocks=[{data:{tabs:[{blocks:[recap]}]}}];
  assert.equal((await read())[0].id,'7:8');
  recap.data.hidden=true;
  assert.deepEqual(await read(),[]);
  blocks=[{data:{title:'Мой 2027',source:{uri:'https://example.org/'}}}];
  assert.deepEqual(await read(),[]);
});

test('Russian track counts include teens, hundreds and zero',()=>{
  const js=require('node:fs').readFileSync(require.resolve('../public/js/app.js'),'utf8');
  const label=Function(js.slice(js.indexOf('function trackCountLabel('),js.indexOf('function artistListeningTime('))+
    js.slice(js.indexOf('function ruPlural('),js.indexOf('function nfmt('))+'return trackCountLabel')();
  const rules=new Intl.PluralRules('ru');
  for(let n=0;n<1200;n++){
    assert.equal(label(n),n+' '+({one:'трек',few:'трека',many:'треков'})[rules.select(n)]);
  }
});

test('monthly artist times use Russian decimal and unit forms',()=>{
  const js=require('node:fs').readFileSync(require.resolve('../public/js/app.js'),'utf8');
  const format=Function(js.slice(js.indexOf('function artistListeningTime('),js.indexOf('const collectionCrown='))+
    js.slice(js.indexOf('function ruPlural('),js.indexOf('function nfmt('))+'return artistListeningTime')();
  assert.deepEqual([0,31,60,120,660,2760,3600,7200,9000,18000].map(format),
    ['','Меньше минуты','1 минута','2 минуты','11 минут','46 минут','1 час','2 часа','2,5 часа','5 часов']);
});

test('fresh album combines matching information embedded in different tracks', async () => {
  request = async (_, path) => {
    if (path === '/albums') throw Error('metadata temporarily unavailable');
    return { volumes: [[
      { id: 1, title: 'One', albums: [{ id: 45, title: album.title }] },
      { id: 2, title: 'Two', albums: [{ id: 45, artists: album.artists, coverUri: album.coverUri }] }
    ]] };
  };
  const page = await catalog.albumWithTracks('fixture', '45');
  assert.equal(page.album.artist, 'Артист');
  assert.equal(page.album.incomplete, false);
  assert.match(page.album.cover, /400x400/);
});

test('sparse releases index adds a date without erasing landing artwork or artist', async () => {
  request = async (_, path) => {
    if (path === '/landing3') return {blocks:[{type:'new-releases',entities:[{type:'album',data:album}]}]};
    if (path === '/landing3/new-releases') return {newReleases:[{id:45, title:album.title, releaseDate:'2026-12-22'}]};
    throw Error('no additional metadata');
  };
  const shelf = (await catalog.feedBlocks('fixture', true))[0];
  assert.equal(shelf.items[0].releaseDate, '2026-12-22');
  assert.equal(shelf.items[0].artist, 'Артист');
  assert.match(shelf.items[0].cover, /400x400/);
});

test('new releases still load when the personalized landing is unavailable', async () => {
  request = async (_, path) => {
    if (path === '/landing3') throw Error('temporary landing outage');
    if (path === '/landing3/new-releases') return {newReleases:[45]};
    assert.equal(path, '/albums');
    return [{ ...album, releaseDate:'2026-12-22' }];
  };
  const shelf = (await catalog.feedBlocks('fixture', true))[0];
  assert.equal(shelf.type, 'new-releases');
  assert.equal(shelf.items[0].title, album.title);
});
