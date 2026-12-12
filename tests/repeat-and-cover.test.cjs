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
    audio: {currentTime: 50, play: () => played.push(1)},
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
});

test('track and album artwork use alternate catalog images if coverUri is missing', () => {
  const image = 'avatars.yandex.net/get-music-content/123/example/%%';
  assert.equal(normAlbum({id: 42, ogImage: image}).cover, 'https://' + image.replace('%%', '400x400'));
  assert.equal(normTrack({id: 7, coverUri: ' ', albums: [{coverUri: image}]}).coverHd,
    'https://' + image.replace('%%', '1000x1000'));
  assert.equal(normTrack({id: 7, albums: [{ogImage: image}]}).cover, normAlbum({ogImage: image}).cover);
});
