'use strict';
// Entirely synthetic IDs/metadata. Both adapters run against an isolated mock; no account or audio traffic.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const {once}=require('node:events');
const pending={id:812345,title:'Тестовый анонс',type:'single',releaseDate:'2030-10-25T00:00:00+03:00',millisecondsUntilRelease:0,
  presaved:true,coverUri:'img.example/a/%%',artists:[{id:80321,name:'Тест'}],volumes:[[{id:789,title:'Must not leak'}]]};
let tmp,server,origin,upstream,desktopCall,directCall;
before(async()=>{
  tmp=await fs.mkdtemp(path.join(os.tmpdir(),'ymm-presave-test-'));
  process.env.YMM_DATA_DIR=tmp;process.env.YMM_DEBUG='0';
  require('../src/yandex/client').api=async(_,endpoint,o={})=>upstream(endpoint,o);
  const {db}=require('../src/store');db.sessions.psfixture={uid:'42',token:'not-a-real-credential',login:'fixture'};
  db.uploads.u77={id:'u77',albumId:String(pending.id),title:'local must not be merged'};
  ({server}=require('../src/router'));server.listen(0,'127.0.0.1');await once(server,'listening');
  origin='http://127.0.0.1:'+server.address().port;
  desktopCall=(p,method='GET',extra={})=>fetch(origin+p,{method,headers:{cookie:'ymm_sid=psfixture',...extra}});
  const direct={getToken:async()=>({token:'test-only'}),request:async(url,o)=>{
    const u=new URL(url);assert.equal(u.origin,'https://api.music.yandex.net');
    if(u.pathname==='/account/status')return {ok:true,status:200,body:JSON.stringify({result:{account:{uid:'42'}}})};
    try{
      const data=await upstream(u.pathname,{method:o.method,params:Object.fromEntries(u.searchParams),form:o.body?Object.fromEntries(new URLSearchParams(o.body)):undefined,headers:o.headers});
      return {ok:true,status:200,body:JSON.stringify({result:data})};
    }catch(e){if(!e.status)throw e;return {ok:false,status:e.status,body:JSON.stringify({error:{message:'untrusted upstream detail'}})};}
  }};
  const w={ymmDirect:direct,fetch(){throw Error('Unexpected non-fixture request');}};
  vm.runInNewContext(await fs.readFile(path.join(__dirname,'../public/js/ios-direct-api.js'),'utf8'),{window:w,URL,URLSearchParams,localStorage:{getItem:()=>null},location:{href:'https://test.invalid/app.html','origin':'https://test.invalid'}});
  directCall=(p,method='GET')=>w.ymmDirectApi(p,{method});
});
after(async()=>{if(server?.listening)await new Promise(r=>server.close(r));if(tmp)await fs.rm(tmp,{recursive:true,force:true});});
for(const platform of ['desktop','native-direct']){
 test(platform+': official metadata only and separate account-scoped add/remove/list routes',async()=>{
   const call=platform==='desktop'?desktopCall:directCall,seen=[];
   upstream=async(p,o)=>{
     seen.push(p);
     if(p==='/artists/80321/brief-info')return {artist:pending.artists[0],upcomingAlbum:pending,albums:[]};
     if(p==='/albums/812345/with-tracks')return pending;
     if(p==='/users/42/presaves'){assert.deepEqual({...o.params},{includeReleased:'true',includeUpcoming:'true'});return {upcomingAlbums:[pending,pending,{id:'bad',title:'bad'}],releasedAlbums:[{id:70,title:'Released',available:true,millisecondsUntilRelease:0},{id:71,title:'Restricted',available:false},{id:72,title:'No rights flag',millisecondsUntilRelease:0},{id:73,title:'Contradictory pending',millisecondsUntilRelease:12000},{id:74,title:'Explicit upcoming',upcoming:true}]};}
     assert.ok(p==='/users/42/presaves/add'||p==='/users/42/presaves/remove');assert.equal(o.method,'POST');if(o.headers)assert.equal(o.headers['Content-Type'],'application/x-www-form-urlencoded');
     assert.deepEqual({...o.form},p.endsWith('/add')?{albumId:'812345',likeAfterRelease:'true'}:{albumId:'812345'});return 'ok';
   };
   const info=(await(await call('/api/artist?id=80321')).json()).info;assert.equal(info.upcomingAlbum.id,'812345');assert.equal(info.upcomingAlbum.available,false);assert.equal(info.upcomingAlbum.presaved,true);assert.equal(info.upcomingAlbum.releaseDate,pending.releaseDate);assert.ok(!('volumes' in info.upcomingAlbum));
   assert.deepEqual(seen,['/artists/80321/brief-info']);
   const album=await(await call('/api/album?id=812345')).json();assert.deepEqual(Array.from(album.items),[]);assert.equal(album.album.upcoming,true);
   const res=await call('/api/presaves?account=42');assert.equal(res.status,200);if(platform==='desktop')assert.match(res.headers.get('cache-control'),/no-store/);
   const {upcoming,released}=await res.json();assert.equal(upcoming.length,1);assert.equal(upcoming[0].presaved,true);assert.deepEqual(Array.from(released,x=>x.available),[true,false,undefined]);
   for(const [method,selected] of [['POST',true],['DELETE',false]]){
     const result=await call('/api/presaves?id=812345&account=42',method);
     assert.equal(result.status,200);assert.deepEqual({...await result.json()},{ok:true,id:'812345',presaved:selected});
   }
   assert.deepEqual(seen,['/artists/80321/brief-info','/albums/812345/with-tracks','/users/42/presaves','/users/42/presaves/add','/users/42/presaves/remove']);
 });
 test(platform+': sparse official announcement joins metadata by exact ID only; never asks for media and respects a denied read',async()=>{
   const call=platform==='desktop'?desktopCall:directCall,seen=[],id=String(pending.id);
   let fromList=[],details=null,denial=0,restricted=false;
   upstream=async(p,o)=>{
     seen.push(p);
     if(/^\/artists\/\d+\/brief-info$/.test(p))return {artist:pending.artists[0],
       upcomingAlbum:{id:pending.id,presaved:true,releaseDate:'2030-10-24T21:00:00Z',available:false,...(restricted?{contentRestrictions:['denied']}:{})},
       albums:fromList,alsoAlbums:[]};
     assert.equal(p,'/albums','no second path, tracks or media');assert.equal(o.method,'POST');
     assert.deepEqual({...o.form},{'album-ids':id});if(denial)throw Object.assign(Error('restricted'),{status:denial});return details;
   };
   const summarize=async artistId=>{seen.length=0;const reply=await(await call('/api/artist?id='+artistId)).json();assert.ok(reply.ok);return reply.info.upcomingAlbum;};
   fromList=[{...pending,id:99,title:'Wrong-ID title'}];details=[{...pending,id:99,title:'Never copy me'},pending];
   let a=await summarize('81301');assert.deepEqual(seen,['/artists/81301/brief-info','/albums']);assert.equal(a.title,pending.title);assert.ok(a.cover.includes('/600x600'));
   assert.equal(a.presaved,true);assert.equal(a.available,false);assert.equal(a.releaseDate,'2030-10-24T21:00:00Z');assert.ok(!('volumes' in a));
   fromList=[pending];details=null;a=await summarize('81302');assert.deepEqual(seen,['/artists/81302/brief-info']);assert.equal(a.title,pending.title);
   fromList=[];details=[{...pending,id:99,title:'Wrong release'}];a=await summarize('81303');assert.equal(a.title,'');assert.equal(a.cover,null);assert.equal(a.id,id);
   for(const status of [401,403,451]){denial=status;a=await summarize(String(81400+status));assert.deepEqual(seen,['/artists/'+String(81400+status)+'/brief-info','/albums']);assert.equal(a.title,'');assert.equal(a.available,false);}
   restricted=true;denial=0;fromList=[pending];a=await summarize('81309');assert.deepEqual(seen,['/artists/81309/brief-info']);assert.equal(a.title,'');
 });
 test(platform+': denial, malformed acknowledgements, corrupt lists, account switches and invalid IDs cannot create successful state',async()=>{
   const call=platform==='desktop'?desktopCall:directCall;let roundtrips=0;
   upstream=async()=>{roundtrips++;return null;};
   for(const [p,m,status] of [['?id=99&account=42','PATCH',405],['?id=u1&account=42','POST',400],['?id=1&id=2&account=42','DELETE',400],['?id=1&account=55','POST',409],['?id=1','POST',409],['?account=55','GET',409]]){
     const r=await call('/api/presaves'+p,m);assert.equal(r.status,status,p);
   }
   assert.equal(roundtrips,0);
   for(const status of [401,403,404,429,451,503]){
     upstream=async()=>{roundtrips++;throw Object.assign(Error('upstream private detail'),{status});};
     const r=await call('/api/presaves?id=812345&account=42','POST');const body=await r.json();assert.equal(r.status,status);assert.equal(body.ok,false);assert.ok(!body.error.includes('upstream private detail'));
   }
   assert.equal(roundtrips,6);
   for(const value of [null,false,{},'accepted']){
     upstream=async()=>value;assert.equal((await call('/api/presaves?id=812345&account=42','POST')).status,502);
   }
   for(const value of [null,{},[],{upcomingAlbums:'invalid',releasedAlbums:[]}]){
     upstream=async()=>value;assert.equal((await call('/api/presaves?account=42')).status,502);
   }
 });
}
test('library writes require an authenticated same-site session',async()=>{
  const r=await fetch(origin+'/api/presaves?id=812345&account=42',{method:'POST'});assert.equal(r.status,401);
  const blocked=await desktopCall('/api/presaves?id=812345&account=42','POST',{'sec-fetch-site':'cross-site'});assert.equal(blocked.status,403);
});
test('unknown selected is not false; a past release date cannot unlock confirmed announcement',()=>{
 const {normAlbum,normUpcomingAlbum}=require('../src/yandex/normalize');
 assert.equal(normUpcomingAlbum({...pending,presaved:undefined}).presaved,null);
 assert.equal(normUpcomingAlbum({...pending,releaseDate:'2020-01-01'}).available,false);
 assert.equal(normUpcomingAlbum({...pending,releaseDate:'bad'}).releaseDate,'');
 assert.equal(normUpcomingAlbum({...pending,id:'undefined'}),null);
 assert.equal(normAlbum({id:42,title:'Published',available:true,releaseDate:'2019-10-10'}).upcoming,undefined);
 assert.ok(normAlbum({id:45,title:'Scheduled',releaseDate:'2099-12-25'}).upcoming);
});
