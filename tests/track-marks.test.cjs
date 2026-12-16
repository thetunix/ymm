'use strict';
const fs=require('node:fs'),vm=require('node:vm');
const assert=require('node:assert/strict');
const test=require('node:test');
function fixture(){
  const window={addEventListener(){}};
  const document={addEventListener(){},querySelectorAll:()=>[],documentElement:{classList:{toggle(){}}}};
  vm.runInNewContext(fs.readFileSync('public/js/track-marks.js','utf8'),{
    document,window,esc:String,getSetting:()=>1,jget:async()=>({ids:['72']}),usesUncensoredTrack:()=>true
  });
  return window.ymmTrackMarks;
}
test('uploads take precedence over audio and cover flags',()=>{
  const {html}=fixture();
  const upload=html({id:'u3',uploaded:true,replaced:true,customCover:true,renamed:true});
  assert.match(upload,/Загруженный трек/);
  assert.doesNotMatch(upload,/Замена| title=/);
  assert.match(html({id:'u1',sharedUpload:true,sharedReplacement:true}),/Загруженный трек из библиотеки/);
});
test('one mark per track, with the correct source and a separate optional catalog',async()=>{
  const ui=fixture();
  assert.doesNotMatch(ui.html({id:'72'}),/replacement-mark/);
  await ui.settings();
  assert.match(ui.html({id:'72'}),/из библиотеки без цензуры/);
  const local=ui.html({id:'72',localReplacement:true,replacementEnabled:false,renamed:true,customCover:true});
  assert.match(local,/Замена аудио · выключена · Замена названия · Замена обложки/);
  assert.equal(local.match(/replacement-mark/g).length,1);
  assert.doesNotMatch(ui.html({id:'10'}),/replacement-mark/);
});
