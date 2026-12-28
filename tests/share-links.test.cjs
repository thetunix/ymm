const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const src = fs.readFileSync(require('node:path').join(__dirname, '../public/js/app.js'), 'utf8');
const section = (start,end) => src.slice(src.indexOf(start),src.indexOf(end,src.indexOf(start)));
const official={id:'12345678901234567',title:'Fixture song',artist:'Fixture artist',albumId:'88',durationMs:1000,catalogAvailable:true,sourceUrl:'https://music.yandex.ru/track/12345678901234567',cover:'https://avatars.yandex.net/get-music-content/1/fixture/1000x1000'};
const custom={id:'u1789457498633213',title:'Fixture custom',artist:'Fixture',albumId:'a44',durationMs:1000,uploaded:true,sharedUpload:true};
let copied=[],toasts=[],opened=[],ack=[],localUpload=false,requestCount=0,closeCount=0,callback,lookupRequests=[],registerRequests=[],lookupMode=false,registerMode="short",service=0,githubRequests=0;
const window={isSecureContext:true,ymmLocalAudio:{hasUpload:()=>localUpload},ymmSharedLibrary:{cachedChanges:id=>({uploaded:id===custom.id}),load:async()=>({uploads:new Map([[custom.id,custom]])})},ymmIOS:{onDeepLink:fn=>callback=fn,deepLinkConsumed:id=>ack.push(id)}};
const stub=async(url,opts)=>{
 if(url.endsWith('/known.json')){githubRequests++;return {ok:true,json:async()=>({ids:['60441406',custom.id]})};}
 if(url.endsWith('/api/register')){
   const body=JSON.parse(opts.body);registerRequests.push({body,opts});
   if(registerMode==='fail')throw Error('offline');
   if(body.replacement)return {ok:true,json:async()=>({replacement:true,url:'https://ymm-share.vercel.app/t/'+body.id+'/Replacement1'})};
   if(registerMode==='quota')return {ok:false,status:429};
   const base='https://ymm-share.vercel.app/t/'+body.id;
   const val=registerMode==='bad'?'https://evil.example/t/'+body.id:registerMode==='bare'?base:base+'/A1b2C3d4E5_f';
   return {ok:true,json:async()=>({url:val})};
 }
 lookupRequests.push([url,opts]);const id=new URL(url).searchParams.get('id');return {ok:true,json:async()=>({id,complete:id===custom.id||lookupMode})};
};
const scope={window,URL,URLSearchParams,WeakSet,Map,AbortController,atob,btoa,setTimeout,clearTimeout,getSetting:()=>service,fetch:stub,publicTrackShareMetadata:new Map(),navigator:{clipboard:{writeText:async text=>copied.push(text)}},matchMedia:()=>({matches:false}),toast:t=>toasts.push(t),closeSheet:()=>{},closeFull:()=>closeCount++,openTrackCard:t=>opened.push(t),openAlbum:id=>opened.push(id),jget:async path=>{requestCount++;const id=new URL(path,'https://fixture.invalid').searchParams.get('id');return {track:id===official.id?official:id===custom.id?custom:null}},yandexAlbumLink:()=>null,sit:(ic,label,fn)=>`<button onclick="${fn}">${label}</button>`,sheetTrack:official,cur_track:()=>custom,me:null,_rowCtx:[]};
vm.createContext(scope);
vm.runInContext(section('function rememberPublicShareMetadata','let actTarget=null;')+section('var pendingDesktopDeepLink=null','/* ============ INIT ============ */')+section('function fmobShare()','function fmobWaveHtml'),scope);
(async()=>{
  const jpegPrefix='data:image/jpeg;base64,';
  const marker=(code,payload)=>Buffer.from([255,code,((payload.length+2)>>8)&255,(payload.length+2)&255,...payload]);
  const soi=Buffer.from([255,216]),eoi=Buffer.from([255,217]);
  const jfif=marker(224,[74,70,73,70,0,1,1,0,0,1,0,1,0,0]);
  const frame=marker(192,[8,0,32,0,32,3,1,17,0,2,17,0,3,17,0]);
  const scan=marker(218,[3,1,0,2,17,3,17,0,63,0]);
  const entropy=Buffer.from([18,255,0,209,255,210,52]);
  // APP2 payload contains an EOI byte pattern: marker lengths, not naive
  // byte matching, determine what is removed. Preserve stuffed/restart bytes.
  const chunks=[soi,jfif,marker(226,[255,217,65,66]),frame,marker(254,[65]),scan,entropy,marker(225,[67]),scan,entropy,eoi];
  const data=bytes=>jpegPrefix+Buffer.concat(bytes).toString('base64');
  assert.equal(scope.shareJpegWithoutMetadata(data(chunks)),data([soi,jfif,frame,scan,entropy,scan,entropy,eoi]));
  assert.equal(scope.shareJpegWithoutMetadata(data([...chunks,Buffer.from([1])])), '');
  assert.equal(scope.shareJpegWithoutMetadata(data([soi,Buffer.from([255,226,255,255]),frame,scan,entropy,eoi])), '');
  assert.equal(scope.shareJpegWithoutMetadata(data([soi,frame,scan,entropy])), '');
  assert.equal(scope.yandexTrackShareUrl(official),'https://music.yandex.ru/album/88/track/'+official.id);
  assert.match(scope.trackShareActions(official),/act_share_yandex/);assert.doesNotMatch(scope.trackShareActions(custom),/act_share_yandex/);
  scope.rememberPublicShareMetadata({items:[official,{...official,id:'890',sourceUrl:'https://music.yandex.ru/track/890',renamed:true,title:'SECRET'}]});
  scope.sheetTrack={...official,title:'PRIVATE RENAME',cover:'blob:private'};await scope.act_share();
  const url=new URL(copied.pop());assert.equal(url.hostname,'ymm-share.vercel.app');assert.equal(url.pathname,'/t/'+official.id+'/A1b2C3d4E5_f');assert.equal(url.search,'');
  assert.deepEqual(registerRequests.at(-1).body,{id:official.id,title:official.title,artist:official.artist,cover:official.cover.replace('1000x1000','400x400')});
  assert.equal(registerRequests.at(-1).opts.credentials,'omit');assert.equal(registerRequests.at(-1).opts.referrerPolicy,'no-referrer');assert(!JSON.stringify(registerRequests.at(-1).body).includes('PRIVATE'));
  const normalize=require('../src/yandex/normalize.js').normTrack;
  const raw={id:'789',title:'Original',version:'Radio edit',available:true,artists:[{id:1,name:'Original artist'}],albums:[{id:99,coverUri:'avatars.mds.yandex.net/get-music-content/1234/abc_def-42/%%'}]};
  const normalized=normalize(raw);assert(Object.isFrozen(normalized.publicShare));
  const edited={...normalized,title:'PRIVATE RENAME',artist:'PRIVATE ARTIST',cover:'blob:private',albumId:'a999',renamed:true,customCover:false};
  registerMode='bare';await scope.shareTrack(edited);assert.equal(copied.pop(),'https://ymm-share.vercel.app/t/789');assert.deepEqual(registerRequests.at(-1).body,{id:'789',title:'Original (Radio edit)',artist:'Original artist',cover:'https://avatars.mds.yandex.net/get-music-content/1234/abc_def-42/400x400'});
  assert.equal(scope.yandexTrackShareUrl(edited),'https://music.yandex.ru/album/99/track/789');
  const unsafe=normalize({...raw,id:'790',coverUri:'https://avatars.yandex.net/get-music-content/1/../400x400',albums:[{id:99}]});
  const count=registerRequests.length;lookupMode=true;await scope.shareTrack(unsafe);assert.equal(copied.pop(),'https://ymm-share.vercel.app/t/790');assert.equal(registerRequests.length,count);
  // New public custom tracks do not register sender metadata.
  service=1;await scope.fmobShare();assert.equal(copied.pop(),'https://ymm-share.vercel.app/t/'+custom.id);assert.equal(registerRequests.length,count);
  // Bad registration responses cannot replace a track link with arbitrary URL.
  registerMode='bad';lookupMode=false;await scope.shareTrack(edited);assert.equal(copied.pop(),'https://thetunix.github.io/ymm/t/?id=789');
  registerMode='quota';await scope.shareTrack({...edited,id:'791',sourceUrl:'https://music.yandex.ru/track/791',publicShare:{...normalized.publicShare,id:'791'}});assert.equal(copied.pop(),'https://thetunix.github.io/ymm/t/?id=791');
  registerMode='fail';await scope.shareTrack(edited);assert.equal(copied.pop(),'https://thetunix.github.io/ymm/t/?id=789');assert.match(toasts.at(-1),/без превью/);
  service=0;await scope.fmobShare();assert.equal(copied.pop(),'https://thetunix.github.io/ymm/t/'+custom.id+'/');
  await scope.act_share_yandex();assert.equal(copied.pop(),scope.yandexTrackShareUrl(official));
  // The replacement path bypasses both known-page and negative host caches,
  // submits only image pixels and canonical metadata, and never sender-local text.
  const realEncode=scope.encodeReplacementShareCover,encoded='data:image/jpeg;base64,fixture';
  scope.encodeReplacementShareCover=async(t,source)=>{assert.equal(source,t.cover);return encoded;};
  registerMode='short';const changed={...edited,customCover:true};
  await scope.shareTrack(changed);
  assert.equal(copied.pop(),'https://ymm-share.vercel.app/t/789/Replacement1');
  assert.deepEqual(registerRequests.at(-1).body,{id:'789',replacement:true,coverImage:encoded,title:'Original (Radio edit)',artist:'Original artist'});
  await scope.shareTrack({...custom,customCover:true,cover:'blob:private'});
  assert.equal(copied.pop(),'https://ymm-share.vercel.app/t/'+custom.id+'/Replacement1');
  assert.deepEqual(registerRequests.at(-1).body,{id:custom.id,replacement:true,coverImage:encoded});
  // Failed upload falls back with explicit warning, never a fake replacement success.
  registerMode='fail';await scope.shareTrack(changed);
  assert.equal(copied.pop(),'https://thetunix.github.io/ymm/t/?id=789');
  assert.match(toasts.at(-1),/заменённая обложка не передана/);
  scope.encodeReplacementShareCover=realEncode;
  const source='https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/refs/heads/main/covers/789.png?v=123';
  assert.equal(scope.sharedShareCoverPath(changed,source),true);
  assert.equal(scope.sharedShareCoverPath(changed,source.replace('789','790')),false);
  assert.equal(scope.sharedShareCoverPath(changed,source+'&secret=x'),false);
  assert.equal(scope.sharedShareCoverPath(changed,source.replace('raw.githubusercontent.com','evil.example')),false);
  assert.equal(scope.replacementShareCover({...changed,customCover:false,cover:'https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/refs/heads/main/covers/albums/a999.png?v=123'}).includes('/albums/'),true);
  const ownCustom='https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/refs/heads/main/covers/'+custom.id+'.png';
  assert.equal(scope.replacementShareCover({...custom,cover:ownCustom}), '');
  const replacedParent='https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/refs/heads/main/covers/albums/88.png';
  assert.equal(scope.replacementShareCover({...custom,cover:replacedParent,albumId:'88'}), replacedParent);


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
