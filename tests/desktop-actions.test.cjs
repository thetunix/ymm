// Exercise production dialog/actions without changing a user's library.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../public/js/app.js'),'utf8');
const css=fs.readFileSync(path.join(__dirname,'../public/css/app.css'),'utf8');
function extract(start,end){return source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start)));}
function makeContext(){
  const input={value:'',focus(){this.focused=true;},select(){}},error={},submit={},cancel={},form={},handlers={};
  const previous={isConnected:true,focus(){this.restored=true;}};
  const dialog={open:false,querySelector(s){return {'input':input,'[role="alert"]':error,'[type="submit"]':submit,'[type="button"]':cancel,'form':form}[s];},setAttribute(){},addEventListener(type,handler){handlers[type]=handler;},showModal(){this.open=true;},close(){this.open=false;handlers.close();},remove(){this.removed=true;}};
  const c={document:{activeElement:previous,createElement:()=>dialog,body:{appendChild(){}}},esc:s=>String(s),queue:[{id:'42',title:'Old'}],_rowCtx:[{id:'42',title:'Old'},{id:'99',title:'Other'}],window:{_liked:[{id:'42',title:'Old'}]},sheetTrack:{id:'42',title:'Old',artist:'Artist'},closeSheet(){},updates:0,saves:0,refreshes:0,updateNow(){c.updates++;},saveLast(){c.saves++;},refreshView(){c.refreshes++;},cur_track(){return c.queue[0];},toast(s){c.message=s;}};
  vm.createContext(c);
  vm.runInContext(extract('function askText(','function cur_track('),c);
  vm.runInContext(extract('function applyTrackTitle(','async function act_reset('),c);
  return {c,input,error,submit,cancel,form,handlers,dialog,previous};
}
async function submit(f){await f.form.onsubmit({preventDefault(){}});}
(async()=>{
  assert.doesNotMatch(source,/\bprompt\(/);
  let f=makeContext(),calls=0;
  let pending=f.c.askText('Rename','Original',async title=>{calls++;return {ok:true,title};});
  f.input.value='   ';await submit(f);assert.equal(calls,0);assert.equal(f.error.hidden,false);assert.equal(f.dialog.open,true);
  f.input.value='  New title  ';await submit(f);let result=await pending;
  assert.equal(result.value,'New title');assert.equal(calls,1);assert.equal(f.previous.restored,true);
  f=makeContext();pending=f.c.askText('Rename','Original',async()=>{throw Error('Server failed');});
  f.input.value='Keep my input';await submit(f);assert.equal(f.error.textContent,'Server failed');assert.equal(f.input.value,'Keep my input');assert.equal(f.dialog.open,true);assert.equal(f.submit.disabled,false);f.cancel.onclick();assert.equal(await pending,null);
  f=makeContext();let release;pending=f.c.askText('Rename','Original',()=>new Promise(r=>{release=r;}));let request=submit(f);assert.equal(f.submit.disabled,true);let prevented=false;f.handlers.cancel({preventDefault(){prevented=true;}});assert.equal(prevented,true);await submit(f);release({ok:true});await request;await pending;
  for(const moderated of [false,true]){
    f=makeContext();f.c.jaction=async(url,method,body)=>{assert.equal(url,'/api/rename/42');assert.equal(method,'POST');assert.equal(body.title,'Renamed');return {ok:true,pending:moderated,title:'Renamed'};};
    pending=f.c.act_rename();f.input.value='Renamed';await submit(f);await pending;
    assert.equal(f.c.queue[0].title,moderated?'Old':'Renamed');assert.equal(f.c.window._liked[0].title,moderated?'Old':'Renamed');assert.equal(f.c._rowCtx[1].title,'Other');assert.equal(f.c.updates,moderated?0:1);assert.equal(f.c.saves,moderated?0:1);
  }
  f=makeContext();f.c.jaction=async()=>{throw Error('HTTP 500');};pending=f.c.act_rename();f.input.value='Retry title';await submit(f);assert.equal(f.c.queue[0].title,'Old');assert.equal(f.c.refreshes,0);assert.equal(f.error.textContent,'HTTP 500');f.cancel.onclick();await pending;
  const desktop=css.slice(css.indexOf('/* Desktop fullscreen player:'),css.indexOf('/* Desktop glow mode:'));
  const animatedBackground=desktop.match(/#full:not\(\.fs-glow-mode\) #fullbg\{([^}]+)}/)[1];
  assert.doesNotMatch(animatedBackground,/transform:[^;]+!important/);
  assert.match(desktop,/opacity:var\(--fopacity/);
  assert.match(css,/#full\.fs-glow-mode \.f-cover-glow\{animation:fcoverdrift/);
  assert.match(css,/#full\.noanim\.fs-glow-mode \.f-cover-glow\{animation:none/);
  assert.match(css,/html\.ymm-full-translucent:not\(\.ymm-solid-mode\) \.artist-desktop-card \.art-cols\{\s*background: transparent !important/);
  const translucentTint=css.match(/html\.ymm-full-translucent:not\(\.ymm-solid-mode\) \.artist-desktop-card::before\{([^}]+)}/)[1];
  assert.match(translucentTint,/transparent 100%/);
  assert.doesNotMatch(translucentTint,/rgb\(12,12,12\)/);
  console.log('Desktop actions: dialog validation/cancel/retry/busy, rename success/moderation/error and animation CSS passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
