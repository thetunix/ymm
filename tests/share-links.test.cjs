const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const src = fs.readFileSync(require('node:path').join(__dirname, '../public/js/app.js'), 'utf8');
const section = (start,end) => src.slice(src.indexOf(start),src.indexOf(end,src.indexOf(start)));
const official={id:'12345678901234567',title:'Fixture song',artist:'Fixture artist',albumId:'88',durationMs:1000,catalogAvailable:true,sourceUrl:'https://music.yandex.ru/track/12345678901234567',cover:'https://avatars.yandex.net/get-music-content/1/fixture/1000x1000'};
const custom={id:'u1789457498633213',title:'Fixture custom',artist:'Fixture',albumId:'a44',durationMs:1000,uploaded:true,sharedUpload:true};
const base='https://thetunix.github.io/ymm/t/',canonical=id=>base+id+'/',generic=id=>base+'?id='+id;
const ym=id=>'https://music.yandex.ru/track/'+id;
const publicIds=[official.id,custom.id,'789','91340238','76711318','76711323','456'];
let copied=[],toasts=[],opened=[],ack=[],localUpload=false,requestCount=0,closeCount=0,callback,indexRequests=[],lookupMode='complete',service=0,overrides=false,waitIndex;
const window={isSecureContext:true,ymmLocalAudio:{hasUpload:()=>localUpload},ymmSharedLibrary:{cachedChanges:id=>({uploaded:id===custom.id,replacement:id==="456"}),cachedShareOverrides:()=>overrides,load:async()=>({uploads:new Map([[custom.id,custom]])})},ymmIOS:{onDeepLink:fn=>callback=fn,deepLinkConsumed:id=>ack.push(id)}};
const stub=async(url,opts)=>{
 assert.equal(url,base+'known.json');assert.equal(opts.method,'GET');assert.equal(opts.body,undefined);
 assert.equal(opts.credentials,'omit');assert.equal(opts.referrerPolicy,'no-referrer');assert.equal(opts.redirect,'error');
 indexRequests.push([url,opts]);
 if(lookupMode==='offline')throw Error('offline');
 if(lookupMode==='hang')return new Promise(()=>{});
 if(waitIndex)await waitIndex();
 return {ok:true,json:async()=>lookupMode==='old'?{ids:publicIds}:lookupMode==='malformed'?{schema:2,catalogSha:'not-a-sha',ids:publicIds,withCover:publicIds,incomplete:{}}:{schema:2,catalogSha:'a'.repeat(40),ids:lookupMode==='missing'?[]:publicIds,withCover:lookupMode==='missing'?[]:publicIds.filter(id=>id!=='789'),incomplete:lookupMode==='missing'?{}:{'789':['cover']}}};
};
const scope={window,URL,URLSearchParams,WeakSet,Map,AbortController,atob,btoa,setTimeout,clearTimeout,getSetting:()=>service,fetch:stub,publicTrackShareMetadata:new Map(),navigator:{clipboard:{writeText:async text=>copied.push(text)}},matchMedia:()=>({matches:false}),toast:t=>toasts.push(t),closeSheet:()=>{},closeFull:()=>closeCount++,openTrackCard:t=>opened.push(t),openAlbum:id=>opened.push(id),jget:async path=>{requestCount++;const id=new URL(path,'https://fixture.invalid').searchParams.get('id');return {track:id===official.id?official:id===custom.id?custom:null}},yandexAlbumLink:()=>null,sit:(ic,label,fn)=>`<button onclick="${fn}">${label}</button>`,sheetTrack:official,cur_track:()=>custom,me:null,_rowCtx:[]};
vm.createContext(scope);
vm.runInContext(section('function rememberPublicShareMetadata','let actTarget=null;')+section('var pendingDesktopDeepLink=null','/* ============ INIT ============ */')+section('function fmobShare()','function fmobWaveHtml'),scope);
(async()=>{
  assert.equal(scope.yandexTrackShareUrl(official),'https://music.yandex.ru/album/88/track/'+official.id);
  assert.match(scope.trackShareActions(official),/act_share_yandex/);assert.doesNotMatch(scope.trackShareActions(custom),/act_share_yandex/);
  const reset=()=>vm.runInContext('shareKnownIds={ids:new Set(),complete:new Set(),until:0};shareIndexPending=null',scope);
  const normalize=require('../src/yandex/normalize.js').normTrack;
  const raw={id:'789',title:'Original',version:'Radio edit',available:true,artists:[{id:1,name:'Original artist'}],albums:[{id:99,coverUri:'avatars.mds.yandex.net/get-music-content/1234/abc_def-42/%%'}]};
  const normalized=normalize(raw);assert(Object.isFrozen(normalized.publicShare));
  scope.rememberPublicShareMetadata({items:[official,normalized]});
  scope.sheetTrack={...official,title:'PRIVATE RENAME',cover:'blob:private'};await scope.act_share();
  const url=new URL(copied.pop());assert.equal(url.href,canonical(official.id));
  const edited={...normalized,title:'PRIVATE RENAME',artist:'PRIVATE ARTIST',cover:'blob:private',albumId:'a999',renamed:true,customCover:true};
  await scope.shareTrack(edited);assert.equal(copied.pop(),canonical('789'));assert.match(toasts.at(-1),/превью неполное/);
  assert.equal(scope.yandexTrackShareUrl(edited),'https://music.yandex.ru/album/99/track/789');
  for(const [id,cover,albumId] of [['91340238','https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/refs/heads/main/covers/91340238.png','88'],['76711318','https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/refs/heads/main/covers/albums/13554341.png?v=123','13554341'],['76711323','https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/refs/heads/main/covers/albums/13554341.png?v=123','13554341']]){
    const t={...official,id,sourceUrl:'https://music.yandex.ru/track/'+id,title:'Library renamed title',artist:'Library artist',cover,albumId,customCover:id==='91340238'};
    await scope.shareTrack(t);assert.equal(copied.pop(),canonical(id));
  }
  await scope.fmobShare();assert.equal(copied.pop(),canonical(custom.id));
  const publicReplacement={id:'456',title:'Fixture replacement',sharedReplacement:true,catalogMetadataMissing:true};
  assert.equal(scope.yandexTrackShareUrl(publicReplacement),'');
  await scope.shareTrack(publicReplacement);assert.equal(copied.pop(),canonical('456'));
  assert.equal(scope.shareTrackUrl({...publicReplacement,localMetadataPlaceholder:true}),'');
  assert.equal(scope.shareTrackUrl({...publicReplacement,id:'457'}),'');

  assert.equal(indexRequests.length,1,'known index serves all subsequent shares without a per-track probe');
  overrides=true;await scope.shareTrack(official);assert.equal(copied.pop(),canonical(official.id));
  overrides=null;await scope.shareTrack({...official,renamed:true});assert.equal(copied.pop(),canonical(official.id));overrides=false;
  reset();lookupMode='missing';await scope.shareTrack(edited);assert.equal(copied.pop(),ym('789'));assert.match(toasts.at(-1),/Яндекс/);
  reset();lookupMode='offline';await scope.shareTrack(official);assert.equal(copied.pop(),ym(official.id));
  await scope.fmobShare();assert.equal(copied.pop(),generic(custom.id));assert.match(toasts.at(-1),/без превью/);
  reset();lookupMode='malformed';await scope.shareTrack(official);assert.equal(copied.pop(),ym(official.id));
  reset();lookupMode='old';await scope.shareTrack(official);assert.equal(copied.pop(),ym(official.id));
  reset();lookupMode='hang';const started=Date.now();await scope.shareTrack(official);assert.equal(copied.pop(),ym(official.id));
  assert(Date.now()-started>=500&&Date.now()-started<3500,'unreachable Pages index should not delay sharing like the old dynamic lookup');
  // A fresh uncatalogued ordinary provider track uses the official landing
  // page, with only the verified public track ID, never local metadata.
  reset();lookupMode='missing';
  const ordinary={...official,id:'18669569',sourceUrl:'https://music.yandex.ru/track/18669569',albumId:'2077427'};
  scope.rememberPublicShareMetadata(ordinary);
  await scope.shareTrack({...ordinary,title:'PRIVATE RENAME',albumId:'999',cover:'blob:private'});
  assert.equal(copied.pop(),ym('18669569'));assert.match(toasts.at(-1),/\u042f\u043d\u0434\u0435\u043a\u0441/);
  // Provider-verified ordinary without an album can still use the official ID-only URL.
  const missingAlbum={...ordinary,id:'609',sourceUrl:'https://music.yandex.ru/track/609',albumId:''};
  scope.rememberPublicShareMetadata(missingAlbum);await scope.shareTrack(missingAlbum);assert.equal(copied.pop(),ym('609'));
  // An unverified track must retain the generic YMM fallback, not claim preview.
  await scope.shareTrack({...ordinary,id:'610',sourceUrl:'https://music.yandex.ru/track/610',albumId:'999'});assert.equal(copied.pop(),generic('610'));
  // Shared replacements remain YMM-only if no page is indexed yet.
  overrides=true;await scope.shareTrack(ordinary);assert.equal(copied.pop(),generic(ordinary.id));overrides=false;
  // Simultaneous cold clicks share one lookup; the newer click alone copies.
  reset();lookupMode='complete';let releaseIndex;waitIndex=()=>new Promise(r=>releaseIndex=r);
  const count=indexRequests.length,first=scope.shareTrack(official);
  while(!releaseIndex)await new Promise(r=>setImmediate(r));
  const second=scope.shareTrack(edited);releaseIndex();await Promise.all([first,second]);waitIndex=null;
  assert.equal(indexRequests.length,count+1);assert.equal(copied.pop(),canonical('789'));assert.equal(copied.length,0);
  const before=indexRequests.length;await scope.act_share_yandex();assert.equal(copied.pop(),scope.yandexTrackShareUrl(official));assert.equal(indexRequests.length,before);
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
  await require('./share-index-cold.fixture.cjs')(src);
  console.log('share entrypoints, privacy, custom resolution and queued native links: passed');
})().catch(err=>{console.error(err);process.exitCode=1;});
