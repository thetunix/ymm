'use strict';
const fs=require('node:fs'),vm=require('node:vm');
const assert=require('node:assert/strict');
const test=require('node:test');
function fixture(){
  const rows=[];
  const disabled=new Set();
  const shared=new Map();
  let uncensored=true;
  const window={addEventListener(){},ymmSharedLibrary:{cachedChanges:id=>shared.get(id)}};
  const document={addEventListener(){},querySelectorAll:()=>rows,documentElement:{classList:{toggle(){}}}};
  vm.runInNewContext(fs.readFileSync('public/js/track-marks.js','utf8'),{
    document,window,esc:String,getSetting:key=>key==='uncensoredTracks'?uncensored:1,
    jget:async()=>({ids:['72','73']}),
    libraryOverridesAllowed:id=>!disabled.has(String(id)),
    usesUncensoredTrack:id=>uncensored&&!disabled.has(String(id)),
    trackFileSources:t=>({device:!!t.localReplacement,deviceOn:t.replacementEnabled!==false,
      server:!!t.serverReplacement,serverOn:t.serverReplacementEnabled!==false,shared:!!t.sharedReplacement})
  });
  const ui=window.ymmTrackMarks;
  ui.disabled=disabled;
  ui.shared=shared;
  ui.setUncensored=value=>{uncensored=value};
  ui.row=t=>{
    let rendered=ui.html(t);
    const row={get outerHTML(){return rendered},set outerHTML(value){rendered=value},get dataset(){
      const val=name=>rendered.match(new RegExp(name+'="([^"]*)"'))?.[1];
      return {markTrack:val('data-mark-track'),changes:val('data-changes'),offSources:val('data-off-sources')};
    }};
    rows.push(row);return row;
  };
  return ui;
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
  assert.match(local,/Локальная замена · выключена · Замена из библиотеки без цензуры · Замена названия · Замена обложки/);
  assert.equal(local.match(/replacement-mark/g).length,1);
  assert.doesNotMatch(ui.html({id:'10'}),/replacement-mark/);
});

test('library replacement flags never fabricate a local or server source',async()=>{
  const ui=fixture();
  ui.shared.set('42',{audio:true,renamed:true});
  const t={id:'42',replaced:true,replacementEnabled:true,sharedReplacement:true};
  const row=ui.row(t);
  assert.match(row.outerHTML,/Замена из библиотеки · Замена названия/);
  assert.doesNotMatch(row.outerHTML,/Локальная замена|Общая замена на сервере/);
  ui.disabled.add('42');ui.refreshLibrary();
  assert.match(row.outerHTML,/Замена из библиотеки · выключена · Замена названия/);
  assert.equal(row.dataset.offSources,'library');
  assert.match(ui.html(t),/Замена из библиотеки · выключена/);
  ui.disabled.delete('42');ui.refreshLibrary();
  assert.equal(row.dataset.offSources,'');
  assert.doesNotMatch(row.outerHTML,/выключена/);
  ui.setUncensored(false);await ui.settings();
  assert.match(row.outerHTML,/Замена из библиотеки · Замена названия/);
});
test('source statuses update independently and do not erase metadata labels',()=>{
  const ui=fixture();
  const t={id:'30',localReplacement:true,serverReplacement:true,sharedReplacement:true,
    replacementEnabled:false,renamed:true,customCover:true};
  const row=ui.row(t);
  assert.equal(row.dataset.offSources,'device');
  assert.equal(row.dataset.changes,'device server library name cover');
  ui.disabled.add('30');ui.refreshLibrary();
  assert.equal(row.dataset.offSources,'device library');
  ui.update('30',false,'server');
  assert.equal(row.dataset.offSources,'device server library');
  ui.update('30',true,'device');
  assert.equal(row.dataset.offSources,'server library');
  assert.match(row.outerHTML,/Локальная замена · Общая замена на сервере · выключена · Замена из библиотеки · выключена · Замена названия · Замена обложки/);
  ui.disabled.delete('30');ui.refreshLibrary();
  assert.equal(row.dataset.offSources,'server');
});
test('optional library status follows saved override on existing rows and does not erase real sources',async()=>{
  const ui=fixture();const row=ui.row({id:72,localReplacement:true});
  assert.equal(row.dataset.changes,'device');
  await ui.settings();
  assert.equal(row.dataset.changes,'device uncensored');
  ui.disabled.add('72');ui.refreshLibrary();
  assert.equal(row.dataset.offSources,'uncensored');
  ui.update('72',false,'device');
  assert.equal(row.dataset.offSources,'device uncensored');
  ui.setUncensored(false);await ui.settings();
  assert.equal(row.dataset.changes,'device');
  assert.equal(row.dataset.offSources,'device');
  ui.update('73',true); // Missing source must not fabricate an audio badge.
  assert.doesNotMatch(ui.html({id:73}),/Локальная замена|Общая замена на сервере/);
});
