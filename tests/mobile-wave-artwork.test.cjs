'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {waveCutout,normTrack}=require('../src/yandex/normalize.js');
const uri='avatars.yandex.net/get-music-content/123/example/%%';
test('cutout is an optional independent field; no avatar, background or ordinary cover is promoted',()=>{
  const face={id:1,name:'Артист',cover:{uri},backgroundImageUrl:uri};const t=normTrack({id:9,artists:[face],coverUri:uri,backgroundImageUrl:uri});
  assert.match(t.cover,/400x400$/);assert.match(t.artistCover,/400x400$/);assert.equal(t.cutoutCover,null);assert.equal(t.artistList[0].cutoutCover,null);
  assert.equal(waveCutout({uri:'https://example.net/avatar.png'}),null);assert.equal(waveCutout({uri:'https://avatars.yandex.net.example.net/wave.png'}),null);assert.equal(waveCutout({}),null);
});
test('track and artist cutouts survive normalization independently, at native size for the alpha silhouette',()=>{
  const t=normTrack({id:4,contentWarning:'explicit',cutoutCover:{uri},artists:[{id:1,name:'One',cutoutCover:{uri:uri.replace('/example','/different')}},{id:2,name:'Two'}]});
  assert.equal(t.cutoutCover,'https://avatars.yandex.net/get-music-content/123/example/orig');assert.equal(t.artistList[0].cutoutCover,'https://avatars.yandex.net/get-music-content/123/different/orig');assert.equal(t.artistList[1].cutoutCover,null);assert.equal(t.explicit,true);
});
