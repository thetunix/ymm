const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const text = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const android = text('android/web/android-bridge.js');
const activity = text('android/app/src/main/java/com/ymm/music/MainActivity.java');

function fixture() {
  const calls = [], notices = [], layers = new Set(), dialogs = [];
  const ctx = vm.createContext({
    setTimeout, clearTimeout, Event,
    window: {}, toast: message => notices.push(message),
    document: {
      querySelector: s => layers.has(s),
      querySelectorAll: s => s === 'dialog[open]' ? dialogs : [],
    },
  });
  vm.runInContext(android, ctx);
  ctx.window.ymmNativeAndroid = { postMessage(raw) {
    const message = JSON.parse(raw);
    calls.push(message);
    ctx.window.ymmAndroid.resolve(message.id, ctx.reply || {ok:true});
  }};
  return {ctx, calls, notices, layers, dialogs};
}

test('system Back consumes only the foreground layer before native history', () => {
  const {ctx, layers, dialogs} = fixture();
  const dismissed = [];
  const dispatch = activity.match(/active\.evaluateJavascript\("([^"]*handleBack[^"]*)"/);
  assert.ok(dispatch, 'execute the actual Java-to-WebView callback');
  const back = () => vm.runInContext(dispatch[1], ctx);
  assert.equal(back(), false);
  for (const [layer, handler] of [
    ['#full.on','closeFull'],['#sheet.on','closeSheet'],
    ['#uploadTrackDialog.on','closeOwnUpload'],['#artistPhotoPreview','artistPhotoClose'],
  ]) {
    layers.add(layer);
    ctx.window[handler] = () => { dismissed.push(layer); layers.delete(layer); };
  }
  let saving = true;
  dialogs.push({querySelector: () => ({click(){ if (!saving) dialogs.pop(); }})});
  assert.equal(back(), true); assert.equal(dialogs.length, 1, 'saving dialog consumes the gesture');
  saving = false; assert.equal(back(), true); assert.equal(dialogs.length, 0);
  for(let i=0;i<4;i++)assert.equal(back(), true);
  assert.deepEqual(dismissed,['#artistPhotoPreview','#uploadTrackDialog.on','#sheet.on','#full.on']);
  layers.add('#logoutConfirm.on');
  ctx.window.closeLogoutConfirm = () => layers.delete('#logoutConfirm.on');
  layers.add('#profileMenu.open');
  ctx.window.setProfileMenu = value => { assert.equal(value,false); layers.delete('#profileMenu.open'); };
  assert.equal(back(),true);assert.equal(back(),true);assert.equal(back(),false);
});

test('export reads its object URL once and reports the native destination', async () => {
  const {ctx, calls, notices} = fixture(); let fetched=0;
  ctx.fetch=async () => {
    if (++fetched>1)throw Error('object URL revoked');
    return {blob:async()=>({size:2,type:'application/json'})};
  };
  ctx.FileReader=class { readAsDataURL(){
    this.result='data:application/json;base64,e30='; this.onload();
  }};
  ctx.reply={ok:true,destination:'/Downloads/YMM-export-1.json'};
  await ctx.window.ymmAndroid.exportBlob('blob:fixture');
  assert.equal(fetched,1);
  assert.equal(calls.length,1);assert.equal(calls[0].command,'saveExport');
  assert.deepEqual(calls[0].data,{base64:'e30=',mime:'application/json'});
  assert.match(notices[0],/YMM-export-1\.json/);
  await ctx.window.ymmAndroid.exportBlob('blob:revoked');
  assert.equal(calls.length,1);assert.match(notices[1],/object URL revoked/);
});

test('Android saves a local audio file with its own name, not as a ZIP export', async () => {
  const {ctx,calls,notices}=fixture();
  ctx.FileReader=class { readAsDataURL(){ this.result='data:audio/wav;base64,AQI='; this.onload(); } };
  await ctx.window.ymmAndroid.saveLocalFile({size:2,type:'audio/wav'},'Мой трек.wav');
  assert.equal(calls[0].command,'saveExport');
  assert.deepEqual(calls[0].data,{base64:'AQI=',mime:'audio/wav',name:'Мой трек.wav'});
  assert.match(notices[0],/Файл сохранён/);
});

test('native iOS controls do not intercept taps over a fullscreen artist photo', () => {
  const sent=[], listeners={}; let photo=false;
  const artist={classList:{contains:()=>false},querySelector:()=>({})};
  const ctx=vm.createContext({
    window:{innerWidth:390,ymmIOS:{albumHeader:true,nativeGlass:true,chrome:value=>sent.push(value)},
      addEventListener:(name,f)=>listeners[name]=f},
    getSetting:name=>name==='liquidGlass',requestAnimationFrame:f=>f(),
    MutationObserver:class {observe(){}},
    document:{readyState:'complete',
      body:{classList:{contains:n=>n==='artist-preview-open'&&photo}},
      documentElement:{classList:{contains:()=>false,toggle(){}}},
      getElementById:id=>['bar','mobile-dock'].includes(id)?{}:null,
      querySelector:selector=>selector==='.artist-mobile-page'?artist:null,
      addEventListener(){}},
  });
  vm.runInContext(text('public/js/native-chrome.js'),ctx);
  assert.equal(sent.at(-1).albumHeader.visible,true);
  assert.equal(sent.at(-1).visible,true);
  photo=true;listeners['ymm-album-changed']();
  assert.equal(sent.at(-1).albumHeader.visible,false);
  assert.equal(sent.at(-1).visible,false);
  photo=false;listeners['ymm-album-changed']();
  assert.equal(sent.at(-1).albumHeader.visible,true);
  assert.equal(sent.at(-1).visible,true);
});
