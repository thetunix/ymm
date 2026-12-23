'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const lib=require('../public/js/shared-library'),fixture=require('./fixtures/face-ranked-metadata.json');
const id='5330511',url='/api/artist?id='+id,spotify='https://open.spotify.com/artist/2z20q6EEfm6w6PiIKsgtb3';
const suffix=['064','046','085','091','049'],ids=suffix.map(n=>'u600000001000'+n);
const counts=[74015805,41655574,22924779,58242094,48684720];
const api=(listeners,tracks=[],name='FACE',artistId=id)=>({ok:true,info:{artist:{id:artistId,name,listeners,cover:'ym-portrait'},popularTracks:tracks}});
const parse=raw=>lib.parse({},raw||fixture);
test('archived FACE profile keeps its portrait, sources exact stats and ranks only confirmed playable library IDs',()=>{
 const catalog=parse(),{info}=lib.decorate(api(1),url,catalog);
 assert.equal(info.artist.cover,'ym-portrait');assert.equal(info.artist.listeners,1,'never overwrite historical upstream data');
 assert.deepEqual(info.artist.audienceSnapshot,{source:'Spotify',url:spotify,checkedOn:'2026-12-23',count:1584305});
 assert.equal(info.libraryChart.url,spotify);assert.equal(info.libraryChart.checkedOn,'2026-12-23');
 assert.deepEqual(info.libraryChart.tracks.map(t=>t.id),ids);assert.deepEqual(info.libraryChart.tracks.map(t=>t.spotifyPlays),counts);
 assert(info.libraryChart.tracks.every(t=>t.uploaded&&t.sharedUpload&&t.inheritedUpload&&t.available&&t.artistId===id));
 assert(info.libraryChart.tracks.every(t=>!Object.hasOwn(catalog.uploads.get(t.id),'spotifyPlays')));
 const missing=lib.decorate({ok:false,error:'not found'},url,catalog).info;
 assert.equal(missing.artist.audienceSnapshot.count,1584305);assert.deepEqual(missing.libraryChart.tracks.map(t=>t.id),ids);
 assert(!lib.decorate({ok:false,error:'auth'},url,catalog).info,'never bypass authentication');
});
test('upstream YM popularity and audience take priority independently; never reuse an artist name alone',()=>{
 const genuine={id:'91',title:'YM',available:true};
 for(const val of [1,514]){
  const {info}=lib.decorate(api(val,[genuine]),url,parse());assert(!info.artist.audienceSnapshot);assert(!info.libraryChart);
  assert(info.popularTracks.some(t=>t.id===genuine.id));
 }
 assert.equal(lib.decorate(api(0,[genuine]),url,parse()).info.artist.audienceSnapshot.count,1584305);
 const knownListeners=lib.decorate(api(500),url,parse()).info;assert(!knownListeners.artist.audienceSnapshot);assert.equal(knownListeners.libraryChart.tracks.length,5);
 assert(!lib.decorate(api(1,[],'Different artist'),url,parse()).info.libraryChart);
 assert(!lib.decorate(api(1,[],'FACE','150'),'/api/artist?id=150',parse()).info.artist.audienceSnapshot);
});
test('missing files, reused IDs, incorrect artist/recording and unavailable durations never enter the popular list',()=>{
 const f=structuredClone(fixture),s=f.sources[0];delete s.tracks[ids[0].slice(1)];s.tracks[ids[1].slice(1)].title+=' (live)';s.tracks[ids[2].slice(1)].artists=[{name:'FACE',id:111}];
 for(const st of s.tracksStorages)for(const t of st.trackIds)if(String(t.id)===ids[3].slice(1))t.durationMs=442000;
 assert.deepEqual(lib.decorate(api(undefined),url,parse(f)).info.libraryChart.tracks.map(t=>t.id),[ids[4]]);
 assert.deepEqual(lib.decorate(api(1),url,lib.parse({},{})).info.libraryChart.tracks,[]);
});
test('historical and unknown dates are never called new releases',()=>{
 const s=fs.readFileSync(require.resolve('../public/js/app.js'),'utf8'),ctx=vm.createContext({});
 vm.runInContext(s.slice(s.indexOf('function artistReleaseHeading('),s.indexOf('function artistReleaseCard(')),ctx);
 const now=Date.parse('2026-12-23T12:00:00Z');
 assert.equal(ctx.artistReleaseHeading({releaseDate:'2019-02-01',inheritedAlbum:true},now),'Последний релиз в библиотеке');
 assert.equal(ctx.artistReleaseHeading({year:'2026'},now),'Последний релиз');
 assert.equal(ctx.artistReleaseHeading({releaseDate:'2026-12-20'},now),'Новый релиз');
 assert.equal(ctx.artistReleaseHeading({releaseDate:'2027-01-03'},now),'Предстоящий релиз');
});
