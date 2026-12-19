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
