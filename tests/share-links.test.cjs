const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const src = fs.readFileSync(require('node:path').join(__dirname, '../public/js/app.js'), 'utf8');
const section = (start,end) => src.slice(src.indexOf(start),src.indexOf(end,src.indexOf(start)));
const official={id:'12345678901234567',title:'Fixture song',artist:'Fixture artist',albumId:'88',durationMs:1000,catalogAvailable:true,sourceUrl:'https://music.yandex.ru/track/12345678901234567',cover:'https://avatars.yandex.net/get-music-content/1/fixture/1000x1000'};
const custom={id:'u1789457498633213',title:'Fixture custom',artist:'Fixture',albumId:'a44',durationMs:1000,uploaded:true,sharedUpload:true};
let copied=[],toasts=[],opened=[],ack=[],localUpload=false,requestCount=0,closeCount=0,callback,lookupRequests=[],lookupMode=false;
const window={isSecureContext:true,ymmLocalAudio:{hasUpload:()=>localUpload},ymmSharedLibrary:{cachedChanges:id=>({uploaded:id===custom.id}),load:async()=>({uploads:new Map([[custom.id,custom]])})},ymmIOS:{onDeepLink:fn=>callback=fn,deepLinkConsumed:id=>ack.push(id)}};
const scope={window,URL,URLSearchParams,WeakSet,Map,AbortController,setTimeout,clearTimeout,fetch:async(url,opts)=>{lookupRequests.push([url,opts]);if(lookupMode==='hang')return new Promise(()=>{});if(lookupMode==='fail')throw Error('offline');return {ok:true,json:async()=>({id:new URL(url).searchParams.get('id'),complete:lookupMode})}},publicTrackShareMetadata:new Map(),navigator:{clipboard:{writeText:async text=>copied.push(text)}},matchMedia:()=>({matches:false}),toast:t=>toasts.push(t),closeSheet:()=>{},closeFull:()=>closeCount++,openTrackCard:t=>opened.push(t),openAlbum:id=>opened.push(id),jget:async path=>{requestCount++;const id=new URL(path,'https://fixture.invalid').searchParams.get('id');return {track:id===official.id?official:id===custom.id?custom:null}},yandexAlbumLink:()=>null,sit:(ic,label,fn)=>`<button onclick="${fn}()">${label}</button>`,sheetTrack:official,cur_track:()=>custom,me:null,_rowCtx:[]};
vm.createContext(scope);
vm.runInContext(section('function rememberPublicShareMetadata','let actTarget=null;')+section('var pendingDesktopDeepLink=null','/* ============ INIT ============ */')+section('function fmobShare()','function fmobWaveHtml'),scope);
(async()=>{
  assert.equal(scope.yandexTrackShareUrl(official),'https://music.yandex.ru/album/88/track/'+official.id);
  assert.match(scope.trackShareActions(official),/act_share_yandex/);assert.doesNotMatch(scope.trackShareActions(custom),/act_share_yandex/);
  scope.rememberPublicShareMetadata({items:[official,{...official,id:'890',sourceUrl:'https://music.yandex.ru/track/890',renamed:true,title:'SECRET'}]});
  scope.sheetTrack={...official,title:'PRIVATE RENAME',cover:'blob:private'};await scope.act_share();
  const url=new URL(copied.pop());assert.equal(url.hostname,'ymm-share.vercel.app');assert.equal(url.pathname,'/t/'+official.id);assert.equal(url.searchParams.get('n'),'Fixture song');assert.equal(url.searchParams.get('a'),'Fixture artist');assert.equal(url.searchParams.get('c'),'1/fixture/400x400');assert(!url.href.includes('PRIVATE'));
  assert(!scope.shareTrackUrl({...official,id:'890'}).includes('SECRET'));
  // New canonical snapshots survive both local and remote presentation overrides.
  const normalize=require('../src/yandex/normalize.js').normTrack;
  const raw={id:'789',title:'Original',version:'Radio edit',available:true,artists:[{id:1,name:'Original artist'}],albums:[{id:99,coverUri:'avatars.mds.yandex.net/get-music-content/1234/abc_def-42/%%'}],coverUri:'https://private.invalid/local',ogImage:'https://avatars.yandex.net/get-music-content/1/wrong/400x400'};
  const normalized=normalize(raw);assert(Object.isFrozen(normalized.publicShare));
  const edited={...normalized,title:'PRIVATE RENAME',artist:'PRIVATE ARTIST',cover:'blob:private',albumId:'a999',renamed:true,customCover:true};
  const original=new URL(scope.shareTrackUrl(edited,true));assert.equal(original.searchParams.get('n'),'Original (Radio edit)');assert.equal(original.searchParams.get('a'),'Original artist');assert.equal(original.searchParams.has('album'),false);assert.equal(original.searchParams.get('c'),'mds:1234/abc_def-42/400x400');assert(!original.href.includes('PRIVATE'));assert(!original.href.includes('wrong'));
  assert.equal(scope.yandexTrackShareUrl(edited),'https://music.yandex.ru/album/99/track/789');
  const unsafe=normalize({...raw,id:'790',coverUri:'https://avatars.yandex.net/get-music-content/1/../400x400',albums:[{id:99}],ogImage:'https://avatars.yandex.net/get-music-content/1/wrong/400x400'});
  assert.equal(new URL(scope.shareTrackUrl(unsafe,true)).searchParams.has('c'),false);
  const source=normalize({...raw,id:'791',coverUri:'avatars.yandex.net/get-music-content/5678/track_hash/%%'});
  assert.equal(new URL(scope.shareTrackUrl(source,true)).searchParams.get('c'),'5678/track_hash/400x400');
  // Public Yandex page 60441406 OG cover uses a dotted key and m-size.
  const known=normalize({id:'60441406',title:'Fixture',artists:[{id:1,name:'Fixture'}],coverUri:'https://avatars.yandex.net/get-music-content/9867886/aaff7034.a.9337689-2/m1000x1000'});
  assert.equal(new URL(scope.shareTrackUrl({...known,cover:'blob:private',customCover:true},true)).searchParams.get('c'),'9867886/aaff7034.a.9337689-2/400x400');


  const long=normalize({...raw,id:'792',title:'😀'.repeat(180),artists:[{id:1,name:'🚀'.repeat(180)}]});const bounded=scope.shareTrackUrl(long,true);assert(bounded.length<=1800);assert(!bounded.includes('%EF%BF%BD'));
  assert.equal(lookupRequests.length,1);assert.equal(new URL(lookupRequests[0][0]).searchParams.get('id'),official.id);assert.equal(lookupRequests[0][1].credentials,'omit');assert.equal(lookupRequests[0][1].referrerPolicy,'no-referrer');
  lookupMode=true;await scope.shareTrack(edited);assert.equal(copied.pop(),'https://ymm-share.vercel.app/t/789');
  const noMeta={id:'999',title:'Unknown'};await scope.shareTrack(noMeta);assert.equal(copied.pop(),'https://ymm-share.vercel.app/t/999');assert.equal(lookupRequests.length,2);
  lookupMode='hang';const before=Date.now();await scope.shareTrack(source);assert(Date.now()-before<1500);assert.equal(new URL(copied.pop()).searchParams.get('c'),'5678/track_hash/400x400');
  lookupMode='fail';await scope.shareTrack(known);assert.equal(new URL(copied.pop()).searchParams.get('c'),'9867886/aaff7034.a.9337689-2/400x400');
  assert.equal(lookupRequests.length,4);
  await scope.act_share_yandex();assert.equal(copied.pop(),scope.yandexTrackShareUrl(official));
  assert.equal(lookupRequests.length,4);
  await scope.fmobShare();assert.equal(copied.pop(),'https://ymm-share.vercel.app/t/'+custom.id);assert.equal(lookupRequests.length,4);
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
  console.log('share entrypoints, privacy, custom resolution and queued native links: passed');
})().catch(err=>{console.error(err);process.exitCode=1;});
