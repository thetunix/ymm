'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const path=require('node:path'),root=path.join(__dirname,'..');
const app=fs.readFileSync(path.join(root,'public/js/app.js'),'utf8'),html=fs.readFileSync(path.join(root,'public/app.html'),'utf8');
function section(start,end){let i=app.indexOf(start),j=app.indexOf(end,i+1);assert(i>=0&&j>i);return app.slice(i,j);}
function el(){const handlers={},classes=new Set(),styles=new Map();return {handlers,classes,styles,isConnected:true,classList:{contains:c=>classes.has(c),toggle:(c,on)=>{if(on)classes.add(c);else classes.delete(c);},add:(...cs)=>cs.forEach(c=>classes.add(c)),remove:(...cs)=>cs.forEach(c=>classes.delete(c))},style:{setProperty:(k,v)=>styles.set(k,v),removeProperty:k=>styles.delete(k)},addEventListener:(k,fn)=>handlers[k]=fn,setPointerCapture(){},animate(){},removeAttribute(){},setAttribute(){}};}
function touchGestureContext(width=390,mobileCoverGestures=true){const full=el(),cover=el(),img=el(),sheet=el(),doc=el(),win=el();full.classes.add('on');win.innerWidth=width;doc.hidden=false;
  const controls={closest(sel){return sel==='button,a,input'?{}:sel==='#fcover'?cover:sel.includes('#full .f-cover')?cover:null;}};
  const surface={closest(sel){return sel==='#fcover'?cover:sel.includes('#full .f-cover')?cover:null;}};
  const calls=[],tracks=[{id:'a'},{id:'b'},{id:'c'}],frames=new Map();let track=tracks[1],t=10,frameId=0,reduced=false;doc.baseURI='https://ymm.test/';
  const ctx=vm.createContext({mobileCoverGestures,window:win,document:doc,$:id=>({full,fcov:img,fcover:cover,sheet}[id]),performance:{now:()=>t},matchMedia:()=>({matches:reduced}),URL,requestAnimationFrame:fn=>{frames.set(++frameId,fn);return frameId;},cancelAnimationFrame:id=>frames.delete(id),dockDrag:null,fullCloseTimer:null,cur_track:()=>track,queue:tracks,failedTrackIds:new Set(),qi:1,next:()=>calls.push('next'),playAt:idx=>calls.push('play:'+idx),closeFull:()=>calls.push('close'),returnFullPlayer:()=>calls.push('return'),finishDockDrag(){}});
  vm.runInContext(section('// A horizontal drag on the artwork skips tracks;','function cancelPlayerDrag()'),ctx);
  function ev(kind,x,y,target=surface){const p={identifier:1,clientX:x,clientY:y};doc.handlers[kind]({type:kind,target,touches:kind==='touchend'||kind==='touchcancel'?[]:[p],changedTouches:[p],timeStamp:t+=30,cancelable:true,preventDefault(){},stopPropagation(){}});}
  function drag(dx,dy,kind='touchend',target=surface){ev('touchstart',200,200,target);ev('touchmove',200+dx,200+dy,target);ev(kind,200+dx,200+dy,target);}
  function mouse(kind,x,y,target=surface){(kind==='pointerdown'?cover:win).handlers[kind]?.({type:kind,button:0,pointerType:'mouse',pointerId:1,isPrimary:true,target,clientX:x,clientY:y,cancelable:true,preventDefault(){}});}
  return {ctx,full,cover,img,sheet,calls,drag,ev,mouse,controls,surface,frames,flush(){const pending=Array.from(frames.values());frames.clear();pending.forEach(fn=>fn());},advance:ms=>{t+=ms;},reduce:()=>{reduced=true;},change:()=>track=tracks[2],track:()=>track};}

test('mobile cover drag routes one next or actual previous; small/cancelled/vertical and controls do not skip',()=>{
  const f=touchGestureContext();f.drag(-100,0);f.drag(100,0);f.drag(30,0);f.drag(-100,0,'touchcancel');f.drag(0,140);f.drag(-100,0,'touchend',f.controls);
  assert.deepEqual(f.calls,['next','play:0','close']);assert(!f.img.styles.has('--swipe-x'));
  f.ev('touchstart',200,200);f.ev('touchmove',100,200);f.change();f.ev('touchend',100,200);assert.deepEqual(f.calls,['next','play:0','close']);
  f.drag(-100,0);assert.equal(f.calls.at(-1),'next');f.ctx.qi=0;f.drag(100,0);assert.equal(f.calls.at(-1),'next');
});
test('cover drag coalesces rapidly delivered touch moves into one animation frame; release cancels pending paint',()=>{
  const f=touchGestureContext();f.ev('touchstart',200,200);f.ev('touchmove',180,200);f.ev('touchmove',125,200);f.ev('touchmove',100,200);
  assert.equal(f.frames.size,1);assert(!f.img.styles.has('--swipe-x'));f.flush();assert(Math.abs(parseFloat(f.img.styles.get('--swipe-x'))+55)<.001);
  assert(f.img.classes.has('cover-swipe-drag'));f.ev('touchmove',90,200);assert.equal(f.frames.size,1);
  f.ev('touchend',90,200);assert.equal(f.frames.size,0);assert(!f.img.styles.has('--swipe-x'));assert(!f.img.classes.has('cover-swipe-drag'));assert.deepEqual(f.calls,['next']);
});
test('accepted swipe commits transport immediately, only animate fresh ready cover within the 250ms deadline',()=>{
  const f=touchGestureContext();f.img.currentSrc='https://ymm.test/old.svg';f.img.complete=true;f.img.naturalWidth=512;
  f.drag(-100,0);assert.deepEqual(f.calls,['next']);assert(!f.img.classes.has('cover-swipe-enter-right'));
  f.change();f.ctx.prepareCoverSwipeArrival(f.track(),'/new.svg');assert(!f.img.classes.has('cover-swipe-enter-right'),'old image must not animate');
  f.img.currentSrc=f.img.src='https://ymm.test/new.svg';assert(f.cover.classes.has('cover-swipe-loading'));f.img.handlers.load();assert(!f.cover.classes.has('cover-swipe-loading'));assert(f.img.classes.has('cover-swipe-enter-right'));assert.deepEqual(f.calls,['next']);
  f.ev('touchstart',200,200);assert(!f.img.classes.has('cover-swipe-enter-right'));
  const cold=touchGestureContext();cold.img.currentSrc='https://ymm.test/old.svg';cold.img.complete=true;cold.img.naturalWidth=512;cold.drag(-100,0);cold.change();cold.ctx.prepareCoverSwipeArrival(cold.track(),'/cold.svg');cold.advance(700);cold.img.currentSrc=cold.img.src='https://ymm.test/cold.svg';cold.img.handlers.load();assert(!cold.cover.classes.has('cover-swipe-loading'));assert(!cold.img.classes.has('cover-swipe-enter-right'),'late image must not replay transition');
  const reduced=touchGestureContext();reduced.reduce();reduced.drag(-100,0);reduced.change();reduced.img.currentSrc='https://ymm.test/new.svg';reduced.img.complete=true;reduced.img.naturalWidth=512;reduced.ctx.prepareCoverSwipeArrival(reduced.track(),'/new.svg');assert.deepEqual(reduced.calls,['next']);assert.equal(reduced.frames.size,0);assert(!reduced.img.classes.has('cover-swipe-enter-right'));
});
test('new mobile marquee measurements are deduplicated and all reads precede writes',()=>{
  const frames=[],events=[],ctx=vm.createContext({mobileCoverGestures:true,matchMedia:()=>({matches:false}),requestAnimationFrame:fn=>{frames.push(fn);return frames.length;}});
  vm.runInContext(section('let playerNameObserver;','function setPlayerName('),ctx);
  function label(name,width){const n=el();let available=100;Object.defineProperty(n,'clientWidth',{get(){events.push('read:'+name);return available;}});const first={};Object.defineProperty(first,'offsetWidth',{get(){events.push('read:'+name);return width;}});n.querySelector=()=>({firstElementChild:first});n.style.getPropertyValue=k=>n.styles.get(k)||'';const toggle=n.classList.toggle;n.classList.toggle=(...args)=>{events.push('write:'+name);toggle(...args);};const set=n.style.setProperty;n.style.setProperty=(...args)=>{events.push('write:'+name);set(...args);};return n;}
  const title=label('title',240),artist=label('artist',220);
  for(let i=0;i<5;i++){ctx.measurePlayerName(title);ctx.measurePlayerName(artist);}
  assert.equal(frames.length,1);assert.deepEqual(events,[]);frames.shift()();
  assert.deepEqual(events.slice(0,4),['read:title','read:title','read:artist','read:artist']);assert(events.slice(4).every(x=>x.startsWith('write:')));
});
test('wide mobile touch remains enabled, but desktop touch and mouse never skip tracks',()=>{
  const wide=touchGestureContext(1100,true);wide.drag(100,0);wide.drag(0,140);assert.deepEqual(wide.calls,['play:0']);
  for(const width of [1440,390]){
    const f=touchGestureContext(width,false);f.drag(100,0);f.drag(-100,0);f.mouse('pointerdown',200,200);f.mouse('pointermove',90,200);f.mouse('pointerup',90,200);
    assert.deepEqual(f.calls,[]);assert.equal(f.cover.handlers.click,undefined);assert.equal(f.img.draggable,undefined);assert(!f.img.styles.has('--swipe-x'));
    f.drag(0,140);assert.deepEqual(f.calls,width<900?['close']:[]);
  }
  assert.equal(wide.img.draggable,false);
  // Mouse/pen pointer drag isn't registered even on a mobile platform.
  wide.mouse('pointerdown',200,200);wide.mouse('pointermove',100,200);wide.mouse('pointerup',100,200);assert.deepEqual(wide.calls,['play:0']);
});
test('native desktop wins even if touchscreen or mobile UA; native mobile and real mobile UA qualify',()=>{
  const source=section('function supportsMobileCoverGestures(){','const mobileCoverGestures=');
  const c=vm.createContext({desktopPlayer:false,window:{},navigator:{userAgent:'Mozilla Windows',maxTouchPoints:10},IS_IOS:false});
  vm.runInContext(source,c);assert.equal(c.supportsMobileCoverGestures(),false);
  c.navigator.userAgent='Android';assert.equal(c.supportsMobileCoverGestures(),true);
  c.desktopPlayer=true;assert.equal(c.supportsMobileCoverGestures(),false);
  c.desktopPlayer=false;c.navigator.userAgent='Safari';c.IS_IOS=true;assert.equal(c.supportsMobileCoverGestures(),true);
  c.IS_IOS=false;c.window.ymmAndroid={};assert.equal(c.supportsMobileCoverGestures(),true);
});
test('avatar is a native button bound to the current artist, including async portrait races',async()=>{
  assert.match(html,/<button[^>]*id="favatarLink"[^>]*onclick="faClick\(event\)"/);
  const img=el(),link=el(),placeholder=el();let current={id:'1',artistId:'51'},settle;let requests=0;
  const ctx=vm.createContext({mobileCoverGestures:true,$:id=>({favatar:img,favatarLink:link,favatarPlaceholder:placeholder}[id]),cur_track:()=>current,currentArtistId:t=>t.artistId,jget:()=>{requests++;return new Promise(ok=>settle=ok);}});
  vm.runInContext(section('const artistAvatarCache=','function isLocalCover('),ctx);
  const old=ctx.updateFullArtistAvatar(current);assert(!link.hidden);current={id:'2',artistId:'52',artistCover:'/fixture-two'};await ctx.updateFullArtistAvatar(current);assert.equal(img.src,'/fixture-two');assert.equal(link.hidden,false);assert.equal(link.disabled,false);
  settle({info:{artist:{id:'51',cover:'/old'}}});await old;assert.equal(img.src,'/fixture-two');assert.equal(requests,1);
  current={id:'3',artistId:'',artistCover:'/unlinked'};await ctx.updateFullArtistAvatar(current);assert(link.disabled);assert.equal(link.hidden,true);
  ctx.mobileCoverGestures=false;current={id:'4',artistId:'51',artist:'Artist'};await ctx.updateFullArtistAvatar(current);assert(link.hidden&&link.disabled);assert.equal(requests,1);
});
test('About menu shows a real metadata sheet, including loading, empty, retry and stale responses',async()=>{
  const s=el(),veil=el(),profile=el(),photo=el(),name=el(),stat=el(),body=el(),view=el();const artist={id:'51',name:'Artist',cover:'/portrait'};
  profile.querySelector=k=>({img:photo,h3:name,p:stat}[k]);s.querySelector=k=>({'.artist-about-details':body,'.artist-about-profile':profile,'.artist-about-open':view}[k]);
  Object.defineProperty(s,'className',{set(v){s.classes=new Set(v.split(' '));if(v.includes('on'))s.classList.add('on');}});
  body.append=child=>body.child=child;const wait=[];const calls=[];
  const ctx=vm.createContext({sheetArtist:artist,closeSheet(){s.classList.remove('on');},$:id=>({sheet:s,veil}[id]),svg:()=>'',artistAudience:()=> '1200 listeners',rememberArtist(){},openArtist:id=>calls.push(id),jget:()=>new Promise((resolve,reject)=>wait.push({resolve,reject})),document:{createElement:()=>el()}});
  vm.runInContext(section('function act_artist_info(){','async function act_artist_dislike'),ctx);
  ctx.act_artist_info();assert.match(body.textContent,/Загрузка/);assert.match(s.innerHTML,/Об исполнителе/);assert.equal(name.textContent,'Artist');
  wait.shift().resolve({info:{artist,description:'Fixture bio <b>safe</b>'}});await new Promise(setImmediate);assert.equal(body.textContent,'Fixture bio <b>safe</b>');view.onclick();assert.deepEqual(calls,['51']);
  ctx.act_artist_info();wait.shift().resolve({info:{artist}});await new Promise(setImmediate);assert.match(body.textContent,/пока недоступно/);
  ctx.act_artist_info();wait.shift().reject(Error('offline'));await new Promise(setImmediate);assert.match(body.textContent,/Не удалось/);assert.equal(body.child.textContent,'Повторить');body.child.onclick();assert.match(body.textContent,/Загрузка/);
  ctx.closeSheet();wait.shift().resolve({info:{artist,description:'stale'}});await new Promise(setImmediate);assert.notEqual(body.textContent,'stale');
});


test('artist credits retain unique IDs, equal names, unresolved credits and unsplit legacy text',()=>{
  const ctx=vm.createContext({});vm.runInContext(section('function usableArtistId(','function directArtistAvatar('),ctx);
  const result=ctx.fullArtistCredits({artistId:'undefined',artist:'wrong',artistList:[{id:12,name:'Same'},{id:'12',name:'Duplicate'},{id:'13',name:'Same'},{id:'null',name:'Unknown'},{id:'undefined',name:'Also unknown'}]});
  assert.deepEqual(JSON.parse(JSON.stringify(result.map(a=>[a.id,a.name]))),[['12','Same'],['13','Same'],['','Unknown'],['','Also unknown']]);
  const legacy=ctx.fullArtistCredits({artistId:'44',artist:'A, B'});assert.equal(legacy.length,1);assert.equal(legacy[0].name,'A, B');
});
