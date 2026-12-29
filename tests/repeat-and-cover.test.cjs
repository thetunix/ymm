const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {normTrack, normAlbum} = require('../src/yandex/normalize');

test('repeat one restarts on natural end but advances on skip', () => {
  const app = fs.readFileSync(require.resolve('../public/js/app.js'), 'utf8');
  const played = [], advances = [];
  const ctx = vm.createContext({
    queue: [{id: '1'}, {id: '2'}], qi: 0, repeat: 2, waveMode: false,
    failedTrackIds: new Set(), playAt: index => advances.push(index),
    window:{ymmIOS:{audioSessionOwner:'webkit'}}, audioPlayEpoch:4, requestAudioPlay:()=>played.push(1),
    audio: {currentTime: 50},
    finishPlaybackEvent() {}, cancelPlayerFade() {},
  });
  vm.runInContext(app.slice(app.indexOf('function next(fromEnded'), app.indexOf('function finishQueue(')), ctx);
  ctx.next();
  ctx.next(false, true);
  assert.deepEqual(advances, [1, 1]);
  assert.equal(played.length, 0);
  ctx.next(true);
  assert.equal(ctx.audio.currentTime, 0);
  assert.equal(played.length, 1);
  assert.equal(ctx.audio._ymmHandoff.epoch,5);
});

test('track and album artwork use alternate catalog images if coverUri is missing', () => {
  const image = 'avatars.yandex.net/get-music-content/123/example/%%';
  assert.equal(normAlbum({id: 42, ogImage: image}).cover, 'https://' + image.replace('%%', '400x400'));
  assert.equal(normTrack({id: 7, coverUri: ' ', albums: [{coverUri: image}]}).coverHd,
    'https://' + image.replace('%%', '1000x1000'));
  assert.equal(normTrack({id: 7, albums: [{ogImage: image}]}).cover, normAlbum({ogImage: image}).cover);
});

const source = fs.readFileSync(require.resolve('../public/js/app.js'), 'utf8');
function load(start,end,ctx){
  vm.runInContext(source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start))),ctx);
}
test('cover retries stop, reset on a new song and leave local files local',()=>{
  const ctx=vm.createContext({window:{ymmDirect:false},plCoverUrl:url=>'/api/img?u='+url});
  load('var trackCoverFallback=', 'function trackRow(',ctx);
  const img={dataset:{},getAttribute(){return this.src;}};
  ctx.setTrackCover(img,'https://avatars.yandex.net/get-music-content/123/abc/400x400');
  img.onerror();assert.match(img.src,/avatars.mds/);
  img.onerror();assert.match(img.src,/200x200$/);
  img.onerror();assert.match(img.src,/^\/api\/img/);
  img.onerror();assert.equal(img.onerror,null);
  ctx.setTrackCover(img,'blob:local');img.onerror();
  assert.equal(img.src,ctx.trackCoverFallback);
  assert.equal(img.onerror,null);
});
test('long Wave keeps current track and advances after trimming at EOF',async()=>{
  let id=0;
  const ctx=vm.createContext({
    queue:[{id:0}],qi:0,waveMode:true,waveGeneration:1,waveBatchId:'',waveEndAttempts:0,queueNatural:[],waveStation:'test',
    waveFeedPromise:null,waveEndPromise:null,waveEndTimer:0,audioPlayEpoch:0,clearTimeout,failedTrackIds:new Set(),
    waveFetch:async()=>({items:[{id:++id}]}),$:()=>({classList:{contains:()=>false}}),
    playAt:i=>{ctx.qi=i;},saveLast(){},preloadNext(){}
  });
  load('function feedWave(','/* ============ PLAYER',ctx);
  for(let n=1;n<=2000;n++){
    assert.equal(await ctx.continueWaveAtEnd(),true);
    assert.equal(ctx.queue[ctx.qi].id,n);
    assert.ok(ctx.queue.length<=122);
  }
  assert.equal(ctx.queueNatural.length,122);
});
test('album detail cache evicts old cards',()=>{
  const ctx=vm.createContext({});
  load('function cacheCard(', 'var trackCardAlbumCache=',ctx);
  const cache=new Map();
  for(let i=0;i<1000;i++)ctx.cacheCard(cache,i,{i});
  assert.equal(cache.size,24);
  assert.ok(cache.has(999));
});
