'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
test('the browser menu follows track targets, not the page hosting the link',()=>{
  let menu,clicked;const opened=[];
  const chrome={runtime:{onInstalled:{addListener:fn=>fn()}},contextMenus:{
    create:m=>{menu=m;},onClicked:{addListener:fn=>{clicked=fn;}}},
    tabs:{create:({url})=>opened.push(url)}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../browser-extension/background.js'),'utf8'),{chrome,URL});
  assert.equal(menu.documentUrlPatterns,undefined);
  assert.deepEqual([...menu.targetUrlPatterns].sort(),['ru','com'].flatMap(tld=>['track/*','album/*/track/*'].map(p=>'https://music.yandex.'+tld+'/'+p)).sort());
  for(const linkUrl of ['https://music.yandex.ru/album/11/track/22','https://music.yandex.com/track/33',
    'https://music.yandex.ru/other','https://other.invalid/track/44','ftp://music.yandex.ru/track/44']){
    clicked({menuItemId:'open-in-ymm',linkUrl});
  }
  assert.deepEqual(opened,['ymm://track/22?album=11','ymm://track/33']);
});
