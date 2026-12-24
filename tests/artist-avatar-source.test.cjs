'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const shared=require('../public/js/shared-library');
const artist={id:'123',name:'Artist'},cover=n=>`avatars.yandex.net/get-music-content/42/${n}/%%`;
const owned={albums:{a11:{title:'Custom album',artists:[artist],cover:'.png',trackIds:['u2']}},tracks:{u2:{title:'Local track'}},uploads:{u2:{artists:[artist]}},covers:{u2:'.jpg'},albumCovers:{123:'.webp'},albumRenames:{123:'Not an artist'}};
const tid='600000001123456',fork={sources:[{tracks:{[tid]:{title:'Other track',artists:[artist],coverUri:cover('inherited-track')}},tracksStorages:[{urlTemplate:'https://raw.githubusercontent.com/fcensor-data/FkCensorData_01/main/tracks/%%',trackIds:[tid]}]}]};
const profile=(c,a)=>shared.decorate({ok:!!a,info:a?{artist:a}:undefined},'/api/artist?id=123',c).info.artist;
const search=(c,artists=[])=>shared.decorate({ok:true,artists},'/api/searchall?q=Artist',c).artists;
test('an upload preserves its jacket and credits; neither an owner album, inherited track nor a colliding numeric album ID is an artist photo',async()=>{
 const c=shared.parse(owned,fork),card=c.artistCards.get(artist.id);assert.equal(card.trackCount,2);assert.equal(card.cover,'');
 assert.equal(search(c)[0].cover,'');assert.equal(profile(c).cover,'');assert.equal(profile(c).title,undefined);
 const a={...artist,cover:'real-portrait',listeners:72,photos:['gallery']};
 assert.deepEqual(profile(c,{...a}),a);assert.equal(search(c,[{...a,id:123}]).length,1);assert.equal(search(c,[{...a,id:123}])[0].cover,a.cover);
 const collection=shared.decorate({ok:true,items:[{...a,trackCount:7}]},'/api/collection/artists',c).items[0];assert.equal(collection.cover,a.cover);assert.equal(collection.title,undefined);
 const {album,items}=await shared.albumView(c,'a11',assert.fail);assert.equal(album.artistId,'123');assert.match(album.cover,/covers\/albums\/a11\.png$/);assert.match(items[0].cover,/covers\/u2\.jpg$/);
 assert.match(c.uploads.get('u'+tid).cover,/inherited-track/);
});
test('only explicit artist-level portraits qualify, with an upstream artist portrait preferred and an official offline fallback isolated by ID',()=>{
 const extra=structuredClone(fork);extra.sources.push({artists:{123:{coverUri:cover('profile')}},tracks:{}});
 const c=shared.parse(owned,extra),p=profile(c).cover;assert.match(p,/\/profile\/600x600$/);assert.equal(search(c)[0].cover,p);assert.equal(search(c)[0].libraryPortrait,true);
 assert.equal(search(c,[{...artist,cover:'official'}])[0].cover,'official');assert.equal(profile(c,{...artist,cover:'official'}).cover,'official');
 const explicit=shared.parse({...owned,artists:{123:{cover:{uri:cover('owner-photo')}},127:{coverUri:cover('someone-else')}}},extra);assert.match(profile(explicit).cover,/owner-photo/);
 const noMatch=shared.parse({...owned,artists:{127:{coverUri:cover('other')}}});assert.equal(profile(noMatch).cover,'');
 const stale=shared.parse({...owned,artists:{123:{coverUri:'https://unrelated.example/photo.jpg'}}});assert.equal(profile(stale).cover,'');
});
