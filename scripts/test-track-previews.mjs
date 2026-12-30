import assert from 'node:assert/strict';
import test from 'node:test';
import {normalizePreview,normalizeInherited,renderPage,og,safeCover} from './generate-track-pages.mjs';
import {inheritedPreviewRecords} from './inherited-preview.mjs';
const direct='https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/main/covers/123.png',album='https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/main/covers/albums/45.jpg?v=5',official='https://music-avatars.music.yandex.net/get-music-content/1234/cover.a.45-1/m1000x1000';
const source={title:'Original',artist:'Original artist',cover:official,provenance:'https://music.yandex.ru/track/123'};
const lib={tracks:{123:{title:'Fallback',artist:'Fallback artist'}},uploads:{},renames:{123:'Renamed'},covers:{123:'.png'},artistRenames:{9:'New artist'},trackMetadata:{123:{artists:[{id:'9',name:'Old artist'}]}},albumCovers:{45:'.jpg'},albumCoverVersions:{45:5}};
test('explicit shared rename/artist/cover precede provider; exact album artwork inherits when direct absent',()=>{
 const m=normalizePreview(lib,{}, {123:source},'123',false);assert.deepEqual(m,{title:'Renamed',artist:'New artist',cover:direct});
 const alt=structuredClone(lib);delete alt.covers['123'];assert.equal(normalizePreview(alt,{}, {123:source},'123',false).cover,album);
 assert.equal(normalizePreview(lib,{}, {123:source},'u123',false),null);
});
test('inherited membership, public metadata, exact parent and owner aliases only',()=>{
 const id='600000001000000',orphan='600000001000001';
 const raw={sources:[{tracks:{[id]:{title:'Track',artists:[{id:9,name:'Old'}]},[orphan]:{title:'Not exposed',artists:[{id:9,name:'Old'}]}},tracksStorages:[{urlTemplate:'https://raw.githubusercontent.com/fcensor-data/FkCensorData_01/main/tracks/%%',trackIds:[id]}],albums:{45:{title:'Album',artists:[{id:9,name:'Old'}],volumes:[[{id}]]}}}]};
 const result=inheritedPreviewRecords(lib,raw);assert.deepEqual([...result.tracks.keys()],['u'+id]);
 const t=result.tracks.get('u'+id);assert.deepEqual(normalizeInherited(lib,t,{45:{cover:official,provenance:'https://music.yandex.ru/album/45'}}),{title:'Track',artist:'New artist',cover:album});
 const noOverride={...lib,albumCovers:{}};assert.equal(normalizeInherited(noOverride,t,{45:{cover:official,provenance:'https://music.yandex.ru/album/45'}}).cover,official);
 assert.equal(normalizeInherited(noOverride,t,{45:{cover:official,provenance:'https://music.yandex.ru/album/46'}}).cover,'');
});
test('crawler-safe static page escapes title and uses true cover only; custom has no Yandex link',()=>{
 for(const bad of ['https://evil.invalid/image.png','https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/main/tracks/123','javascript:alert(1)'])assert.equal(safeCover(bad),'');
 const h=renderPage('u123',{title:'A < B & "C"',artist:'Artist',cover:''});assert.equal(og(h)['og:title'],'A < B & "C"');assert.equal(og(h)['og:image'],undefined);assert.ok(h.includes('href="ymm://track/u123"'));assert.ok(!h.includes('id="official"'));
});
