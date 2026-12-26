const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
test('Electron validates native and legacy Yandex links without accepting arbitrary targets',()=>{
 const source=fs.readFileSync('electron/main.js','utf8');
 const start=source.indexOf('function parseMusicDeepLink('), end=source.indexOf('function deepLinkFromArgs(',start);
 const context=vm.createContext({URL,DEEP_LINK_PROTOCOL:'ymm'});
 vm.runInContext(source.slice(start,end),context);
 const parse=s=>JSON.parse(JSON.stringify(context.parseMusicDeepLink(s)));
 assert.deepEqual(parse('ymm://track/123?album=456'),{trackId:'123',albumId:'456'});
 assert.deepEqual(parse('ymm://track/u1789457498633213'),{trackId:'u1789457498633213',albumId:''});
 assert.equal(parse('https://music.yandex.ru/album/1/track/2').trackId,'2');
 for(const url of ['ymm://track/0','ymm://track/u0','ymm://track/123/456','ymm://track/123?album=0','ymm://track/123?album=456&album=7','ymm://track/123?url=https://example.com','ymm://track/123#x','ymm://track/123456789012345678901','ymm://track/%31','ymm://user@track/123','ymm://other/123','https://example.com/track/123']) assert.equal(parse(url),null,url);
});
