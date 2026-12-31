const assert=require('node:assert/strict');
const vm=require('node:vm');
const crypto=require('node:crypto');
const base='https://thetunix.github.io/ymm/t/',canonical=id=>base+id+'/',generic=id=>base+'?id='+id;
const hash=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
const actualId='91340238',newId='u900000000000001',localCollision='u1789457498633213',missingCover='u600000001000148';
const track=id=>({id,title:'LOCAL_PRIVATE_TITLE',artist:'LOCAL_PRIVATE_ARTIST',cover:'blob:private-cover',sourceUrl:'https://music.yandex.ru/track/'+id,sharedReplacement:!id.startsWith('u'),sharedUpload:id.startsWith('u'),uploaded:id.startsWith('u')});
const manifest=(ids,withCover=ids,incomplete={})=>({schema:2,catalogSha:'b'.repeat(40),ids,withCover,incomplete});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
module.exports=async function testColdShare(src){
  const body=src.slice(src.indexOf('function rememberPublicShareMetadata'),src.indexOf('let actTarget=null;'));
  const storage=new Map();
  function boot({network='offline',data=manifest([actualId]),wait=0,gate=null,local=false,publicCustom=true,store=storage}={}){
    const copies=[],notices=[],calls=[],writes=[];let aborted=0;
    const window={isSecureContext:true,localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>{store.set(k,v);writes.push(v);}},
      ymmLocalAudio:{hasUpload:()=>local},ymmSharedLibrary:{cachedChanges:id=>({uploaded:id.startsWith('u')&&publicCustom,replacement:false}),cachedShareOverrides:()=>false},
      ymmDesktop:{copyShareLink:async url=>{copies.push(url);return{ok:true}}}};
    const state={network,data,wait,gate};
    const scope={window,publicTrackShareMetadata:new Map(),setTimeout,clearTimeout,Date,Map,AbortController,toasts:notices,
      navigator:{clipboard:{writeText:async()=>{throw Error('Document is not focused');}}},toast:t=>notices.push(t),closeSheet(){},
      fetch:async(url,opt)=>{
        assert.equal(url,base+'known.json');assert.equal(opt.credentials,'omit');assert.equal(opt.referrerPolicy,'no-referrer');assert.equal(opt.body,undefined);
        calls.push(url);opt.signal?.addEventListener('abort',()=>aborted++);
        const config={...state};
        if(config.gate)await config.gate;
        if(config.wait)await delay(config.wait);
        if(config.network==='offline')throw Error('offline');
        return {ok:true,json:async()=>config.data};
      }};
    vm.createContext(scope);vm.runInContext(body,scope);
    return {scope,state,copies,notices,calls,writes,aborted:()=>aborted,expire:()=>vm.runInContext('shareKnownIds.until=0',scope),
      pending:()=>vm.runInContext('shareIndexPending||Promise.resolve()',scope),
      share:async t=>{scope.sheetTrack=t;await scope.act_share();}};
  }
  // Release snapshot matches the actual 440-ID schema-2 manifest reviewed at
  // gh-pages 019821fa, not an arbitrary list supplied by a clicked track.
  let releaseKnown;const knownGate=new Promise(r=>releaseKnown=r);
  let b=boot({network:'online',gate:knownGate,store:new Map()});
  const seed=vm.runInContext('shareBundledIndex',b.scope);
  assert.equal(seed.ids.length,440);assert.equal(seed.withCover.length,432);
  assert.equal(seed.catalogSha,'9f65d939e9711c0bba8ec5b23d6d43b5d6da361c');
  assert.equal(hash(seed.ids),'8f422fac78b4ace487d775506a423a38d9c86989655ae31a9967b604461049df');assert.equal(hash(seed.withCover),'b85b813f58cb234a71893416b419e93f371ef7a9de77dec1b4fa788297bcd6ef');
  let started=Date.now();await b.share(track(actualId));
  assert.equal(b.copies.at(-1),canonical(actualId));assert.ok(Date.now()-started<2500,'Known ID must not wait for the full fetch deadline');assert.equal(b.aborted(),0);assert.equal(b.writes.length,0);releaseKnown();
  await b.pending();assert.equal(b.writes.length,1);assert.equal(b.calls.length,1);
  // A new shared track not present in the release snapshot can await a
  // slower public index. Ordinary unknown Yandex tracks retain short delay.
  b=boot({network:'online',wait:900,data:manifest([actualId,newId]),store:new Map()});
  started=Date.now();await b.share(track(newId));assert.equal(b.copies.at(-1),canonical(newId));assert.equal(b.calls.length,1);
  let releaseOrdinary;const ordinaryGate=new Promise(r=>releaseOrdinary=r);
  b.expire();b.state.wait=0;b.state.gate=ordinaryGate;b.state.data=manifest([actualId,newId]);started=Date.now();
  await b.share({...track('76543211234567890'),sharedReplacement:false});assert.equal(b.copies.at(-1),generic('76543211234567890'));assert.ok(Date.now()-started<2500);assert.equal(b.aborted(),0);releaseOrdinary();await b.pending();
  // Verified removals replace the snapshot, including an authoritative
  // empty list. A stale/failed refresh and a full reload must not resurrect.
  b=boot({network:'online',data:manifest([newId]),store:storage});
  await b.share(track(actualId));assert.equal(b.copies.at(-1),generic(actualId));
  assert.equal(JSON.parse(storage.values().next().value).ids.includes(actualId),false);
  b.expire();b.state.network='offline';await b.share(track(actualId));assert.equal(b.copies.at(-1),generic(actualId));
  b=boot({network:'offline',store:storage});await b.share(track(actualId));assert.equal(b.copies.at(-1),generic(actualId));
  await b.share(track(newId));assert.equal(b.copies.at(-1),canonical(newId));assert.equal(b.writes.length,0);
  b.expire();b.state.network='online';b.state.data=manifest([]);await b.share(track(newId));assert.equal(b.copies.at(-1),generic(newId));assert.deepEqual(JSON.parse(storage.values().next().value).ids,[]);
  b=boot({network:'offline',store:storage});await b.share(track(actualId));assert.equal(b.copies.at(-1),generic(actualId));await b.share(track(newId));assert.equal(b.copies.at(-1),generic(newId));
  // Invalid/missing index preserves verified positive state, but no clicked
  // metadata or private IDs enter the public cache. Local/public collision
  // is rejected before even beginning the index lookup or clipboard write.
  b=boot({network:'online',data:{schema:1,ids:[]},store:new Map()});
  await b.share(track(actualId));assert.equal(b.copies.at(-1),canonical(actualId));assert.equal(b.writes.length,0);
  b.expire();b.state.data={...manifest([actualId]),withCover:[]};await b.share(track(actualId));assert.equal(b.copies.at(-1),canonical(actualId));assert.equal(b.writes.length,0);
  b.expire();b.state.data={...manifest([actualId]),catalogSha:['b'.repeat(40)]};await b.share(track(actualId));assert.equal(b.copies.at(-1),canonical(actualId));assert.equal(b.writes.length,0);
  const parse=b.scope.parseGithubShareIndex;
  for(const malformed of [manifest(['1','1']),manifest(['0']),manifest(['https://evil.example/x']),manifest(['u1'],['u2']),manifest(['1'],[],{}),manifest(['1'],['1'],{'1':['cover']}),manifest(['1'],['1'],{'2':['artist']}),manifest(['1'],['1'],JSON.parse('{"__proto__":["artist"]}'))])assert.equal(parse(malformed),null);
  // A slow deletion can arrive after the responsiveness deadline for a
  // previously known page. Its verified snapshot must replace the seed for
  // all subsequent clicks and reloads, not just for the current route.
  let releaseRemoval;const removalGate=new Promise(r=>releaseRemoval=r),removedStore=new Map();
  b=boot({network:'online',gate:removalGate,data:manifest([]),store:removedStore});
  await b.share(track(actualId));assert.equal(b.copies.at(-1),canonical(actualId));
  releaseRemoval();await b.pending();await b.share(track(actualId));assert.equal(b.copies.at(-1),generic(actualId));
  b=boot({network:'offline',store:removedStore});await b.share(track(actualId));assert.equal(b.copies.at(-1),generic(actualId));
  // The newer ordinary click wins while an earlier new public track is
  // waiting on the same live manifest.
  let releaseOverlap;const overlapGate=new Promise(r=>releaseOverlap=r);
  b=boot({network:'online',gate:overlapGate,data:manifest([newId]),store:new Map()});
  const older=b.share(track(newId));while(!b.calls.length)await new Promise(r=>setImmediate(r));
  const ordinaryId='76543211234567890';await b.share({...track(ordinaryId),sharedReplacement:false});assert.deepEqual(b.copies,[generic(ordinaryId)]);
  releaseOverlap();await older;await b.pending();assert.deepEqual(b.copies,[generic(ordinaryId)]);assert.equal(b.calls.length,1);

  b=boot({network:'offline',store:new Map()});await b.share(track(missingCover));assert.equal(b.copies.at(-1),canonical(missingCover));assert.match(b.notices.at(-1),/превью неполное/);
  b=boot({network:'online',local:true,store:new Map()});await b.share(track(localCollision));assert.equal(b.copies.length,0);assert.equal(b.calls.length,0);assert.equal(b.writes.length,0);
  b=boot({network:'online',publicCustom:false,store:new Map()});await b.share(track(newId));assert.equal(b.copies.length,0);assert.equal(b.calls.length,0);
  b=boot({network:'online',store:new Map()});await b.share(track(actualId));assert.equal(b.writes.length,1);assert.ok(!b.writes[0].includes('LOCAL_PRIVATE_TITLE')&&!b.writes[0].includes('LOCAL_PRIVATE_ARTIST')&&!b.writes[0].includes('blob:'));
  assert.deepEqual(Object.keys(JSON.parse(b.writes[0])).sort(),['catalogSha','ids','incomplete','schema','withCover']);
  console.log('Slow/cold/share seed, verified removal after reload, private guard and short ordinary fallback: passed');
};
