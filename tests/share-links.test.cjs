const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const src = fs.readFileSync(require('node:path').join(__dirname, '../public/js/app.js'), 'utf8');
const section = (start,end) => src.slice(src.indexOf(start),src.indexOf(end,src.indexOf(start)));
const official={id:'12345678901234567',title:'Fixture song',artist:'Fixture artist',albumId:'88',durationMs:1000,catalogAvailable:true,sourceUrl:'https://music.yandex.ru/track/12345678901234567',cover:'https://avatars.yandex.net/get-music-content/1/fixture/1000x1000'};
const custom={id:'u1789457498633213',title:'Fixture custom',artist:'Fixture',albumId:'a44',durationMs:1000,uploaded:true,sharedUpload:true};
let copied=[],toasts=[],opened=[],ack=[],localUpload=false,requestCount=0,closeCount=0,callback,lookupRequests=[],registerRequests=[],lookupMode='complete',service=0,githubRequests=0,overrides=false;
const window={isSecureContext:true,ymmLocalAudio:{hasUpload:()=>localUpload},ymmSharedLibrary:{cachedChanges:id=>({uploaded:id===custom.id}),cachedShareOverrides:()=>overrides,load:async()=>({uploads:new Map([[custom.id,custom]])})},ymmIOS:{onDeepLink:fn=>callback=fn,deepLinkConsumed:id=>ack.push(id)}};
const stub=async(url,opts)=>{
 if(url.endsWith('/known.json')){githubRequests++;return {ok:true,json:async()=>({ids:['60441406',official.id,'76711318',custom.id]})};}
 if(url.endsWith('/api/register')||opts.method==='POST'){registerRequests.push({url,opts});throw Error('Unexpected metadata registration');}
 assert.equal(opts.body,undefined);assert.equal(opts.credentials,'omit');assert.equal(opts.referrerPolicy,'no-referrer');
 lookupRequests.push([url,opts]);const id=new URL(url).searchParams.get('id');
 if(lookupMode==='offline')throw Error('offline');
 return {ok:true,json:async()=>({id,complete:lookupMode==='complete'})};
};
const scope={window,URL,URLSearchParams,WeakSet,Map,AbortController,atob,btoa,setTimeout,clearTimeout,getSetting:()=>service,fetch:stub,publicTrackShareMetadata:new Map(),navigator:{clipboard:{writeText:async text=>copied.push(text)}},matchMedia:()=>({matches:false}),toast:t=>toasts.push(t),closeSheet:()=>{},closeFull:()=>closeCount++,openTrackCard:t=>opened.push(t),openAlbum:id=>opened.push(id),jget:async path=>{requestCount++;const id=new URL(path,'https://fixture.invalid').searchParams.get('id');return {track:id===official.id?official:id===custom.id?custom:null}},yandexAlbumLink:()=>null,sit:(ic,label,fn)=>`<button onclick="${fn}">${label}</button>`,sheetTrack:official,cur_track:()=>custom,me:null,_rowCtx:[]};
vm.createContext(scope);
vm.runInContext(section('function rememberPublicShareMetadata','let actTarget=null;')+section('var pendingDesktopDeepLink=null','/* ============ INIT ============ */')+section('function fmobShare()','function fmobWaveHtml'),scope);
(async()=>{
  assert.equal(scope.yandexTrackShareUrl(official),'https://music.yandex.ru/album/88/track/'+official.id);
  assert.match(scope.trackShareActions(official),/act_share_yandex/);assert.doesNotMatch(scope.trackShareActions(custom),/act_share_yandex/);
  const reset=()=>vm.runInContext('shareHostStatus=null;shareLookupCache.clear();shareKnownIds={ids:new Set(),until:0}',scope);
  const normalize=require('../src/yandex/normalize.js').normTrack;
  const raw={id:'789',title:'Original',version:'Radio edit',available:true,artists:[{id:1,name:'Original artist'}],albums:[{id:99,coverUri:'avatars.mds.yandex.net/get-music-content/1234/abc_def-42/%%'}]};
  const normalized=normalize(raw);assert(Object.isFrozen(normalized.publicShare));
  scope.rememberPublicShareMetadata({items:[official,normalized]});
  scope.sheetTrack={...official,title:'PRIVATE RENAME',cover:'blob:private'};await scope.act_share();
  const url=new URL(copied.pop());assert.equal(url.href,'https://ymm-share.vercel.app/t/'+official.id);
  const edited={...normalized,title:'PRIVATE RENAME',artist:'PRIVATE ARTIST',cover:'blob:private',albumId:'a999',renamed:true,customCover:true};
  await scope.shareTrack(edited);assert.equal(copied.pop(),'https://ymm-share.vercel.app/t/789');
  assert.equal(scope.yandexTrackShareUrl(edited),'https://music.yandex.ru/album/99/track/789');
  for(const [id,cover,albumId] of [['91340238','https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/refs/heads/main/covers/91340238.png','88'],['76711318','https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/refs/heads/main/covers/albums/13554341.png?v=123','13554341'],['76711323','https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/refs/heads/main/covers/albums/13554341.png?v=123','13554341']]){
    const t={...official,id,sourceUrl:'https://music.yandex.ru/track/'+id,title:'Library renamed title',artist:'Library artist',cover,albumId,customCover:id==='91340238'};
    await scope.shareTrack(t);assert.equal(copied.pop(),'https://ymm-share.vercel.app/t/'+id);
  }
  await scope.fmobShare();assert.equal(copied.pop(),'https://ymm-share.vercel.app/t/'+custom.id);
  reset();lookupMode='incomplete';await scope.shareTrack(edited);assert.equal(copied.pop(),'https://ymm-share.vercel.app/t/789');assert.match(toasts.at(-1),/превью пока недоступно/);
  reset();lookupMode='offline';await scope.shareTrack(official);assert.equal(copied.pop(),'https://thetunix.github.io/ymm/t/'+official.id+'/');
  await scope.shareTrack({...official,renamed:true});assert.equal(copied.pop(),'https://thetunix.github.io/ymm/t/?id='+official.id);assert.match(toasts.at(-1),/без превью/);
  overrides=true;await scope.shareTrack(official);assert.equal(copied.pop(),'https://thetunix.github.io/ymm/t/?id='+official.id);overrides=null;await scope.shareTrack(official);assert.equal(copied.pop(),'https://thetunix.github.io/ymm/t/?id='+official.id);overrides=false;
  await scope.fmobShare();assert.equal(copied.pop(),'https://thetunix.github.io/ymm/t/?id='+custom.id);
  const before=lookupRequests.length;await scope.act_share_yandex();assert.equal(copied.pop(),scope.yandexTrackShareUrl(official));assert.equal(lookupRequests.length,before);
  assert.deepEqual(registerRequests,[]);assert(lookupRequests.every(([url])=>/^https:\/\/ymm-share\.vercel\.app\/api\/lookup\?id=u?[1-9][0-9]{0,19}$/.test(url)));
  assert.equal(scope.normalizeDesktopDeepLink('https://thetunix.github.io/ymm/t/?id=999').trackId,'999');
  assert.equal(scope.normalizeDesktopDeepLink('https://thetunix.github.io/ymm/t/'+custom.id+'/').trackId,custom.id);
  assert.equal(scope.normalizeDesktopDeepLink('https://thetunix.github.io/OTHER/t/123/'),null);
  assert.equal(scope.normalizeDesktopDeepLink('https://thetunix.github.io/ymm/t/?id=999&url=https://evil.example'),null);
  assert.equal(scope.normalizeDesktopDeepLink('https://ymm-share.vercel.app/t/789/A1b2C3d4E5_f').trackId,'789');
  assert.equal(scope.normalizeDesktopDeepLink('https://ymm-share.vercel.app/t/u789/A1b2C3d4E5_f').trackId,'u789');
  localUpload=true;await scope.fmobShare();assert.equal(copied.length,0);assert.match(toasts.at(-1),/Локальные/);localUpload=false;
  for(const id of ['u23','../a','001','1/2','http://example.test','123456789012345678901'])assert.equal(scope.shareTrackUrl({...custom,id}), '');
  for(const link of ['ymm://track/123/456','ymm://evil/123','ymm://user@track/123','ymm://track/123?url=https://example.test','ymm://track/123?album=1&album=2','ymm://track/123#x','https://evil.example/t/123'])assert.equal(scope.normalizeDesktopDeepLink(link),null);
  assert.equal(scope.normalizeDesktopDeepLink(url.href).trackId,official.id);
  callback({trackId:official.id,albumId:'88'});assert.equal(requestCount,0);assert.equal(ack.length,0);
  scope.me={uid:'fixture'};scope.deepLinkReady=true;await scope.handleDesktopDeepLink(scope.pendingDesktopDeepLink.link,scope.pendingDesktopDeepLink.bridge);
  assert.equal(opened[0].id,official.id);assert.deepEqual(ack,[official.id]);assert.equal(closeCount,1);
  await scope.handleDesktopDeepLink('ymm://track/'+custom.id,window.ymmIOS);assert.equal(opened[1].id,custom.id);assert.equal(ack.at(-1),custom.id);
  await scope.handleDesktopDeepLink({trackId:'u666'},window.ymmIOS);assert.equal(opened.length,2);assert.equal(ack.at(-1),'u666');assert.match(toasts.at(-1),/Трек недоступен/);
  localUpload=true;await scope.handleDesktopDeepLink({trackId:custom.id},window.ymmIOS);assert.equal(opened.length,2);assert.match(toasts.at(-1),/Трек недоступен/);
  let nativeCopies=[],fallbackCopies=[],releaseOld;
  window.ymmDesktop={copyShareLink:async url=>{
    nativeCopies.push(url);
    if(url.endsWith('/777')){await new Promise(r=>releaseOld=r);return {ok:false};}
    return {ok:true};
  }};
  scope.navigator.clipboard.writeText=async url=>fallbackCopies.push(url);
  const old=scope.shareTrack({...official,id:'777',albumId:''},true);
  while(!releaseOld)await new Promise(r=>setImmediate(r));
  const latest=scope.shareTrack({...official,id:'778',albumId:''},true);releaseOld();
  await Promise.all([old,latest]);
  assert.deepEqual(nativeCopies,['https://music.yandex.ru/track/777','https://music.yandex.ru/track/778']);
  assert.deepEqual(fallbackCopies,[]);
  window.ymmDesktop.copyShareLink=async()=>({ok:false});
  await scope.shareTrack({...official,id:'779',albumId:''},true);
  assert.deepEqual(fallbackCopies,['https://music.yandex.ru/track/779']);
  console.log('share entrypoints, privacy, custom resolution and queued native links: passed');
})().catch(err=>{console.error(err);process.exitCode=1;});
