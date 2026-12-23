'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const {artworkURL,stationRows,createLoader}=require('../src/yandex/desktop-wave-art');
const orig='https://avatars.mds.yandex.net/get-music-misc/34161/img.69d4d4be39235242ca959c22/orig';
const icon=n=>'https://avatars.yandex.net/get-music-misc/34161/'+n+'/200x200';
const block=items=>({waves:[{items}]}),contexts=items=>({blocks:[{type:'contexts',items}]});
test('public settings payload: real filter imagery is not a playable genre/station or an anonymous recommendation',()=>{
 const response={defaultStation:{stationId:'user:561231028',title:'Моя волна'},blocks:[{type:'contexts',items:[]}],settingRestrictions:{diversity:{type:'enum',possibleValues:[{value:'discover',name:'Незнакомое',imageUrl:orig,serializedSeed:'settingDiversity:discover'}]}}};
 a.equal(artworkURL(response.settingRestrictions.diversity.possibleValues[0].imageUrl),orig);
 a.deepEqual(stationRows(null,response),[]);
});
test('scope artwork and labels to the advertised station IDs; prefer agent art, never a scene or full radio tile',()=>{
 const item={stationId:'genre:rusrap',seeds:['genre:rusrap'],title:'Русский рэп',rupTitle:'Название в волне',agent:{cover:{uri:'avatars.yandex.net/get-music-misc/34161/agent/%%'}},compactImageUrl:icon('compact'),backgroundImageUrl:icon('background'),fullImageUrl:icon('legacy')};
 const rows=stationRows(block([item,{...item,stationId:'artist:42',seeds:['artist:43']},{...item,stationId:'settingDiversity:discover',seeds:[]},{...item,stationId:'genre:other',seeds:['genre:other','mood:fun']}]),contexts([{station:{id:{type:'genre',tag:'rusrap'},name:'Повтор',icon:{imageUrl:icon('context')}}}]));
 a.equal(rows.length,1);a.equal(rows[0].name,'Название в волне');a.deepEqual(rows[0].wheelArt,[{kind:'agent',url:icon('agent')},{kind:'compact',url:icon('compact')},{kind:'context',url:icon('context')}]);
});
test('artists use only portrait candidates, no cover borrowed from another picture',()=>{
 const rows=stationRows(block([{stationId:'artist:42',title:'A',agent:{entity:{type:'artist'},cover:{uri:icon('portrait')}},compactImageUrl:icon('badge')},{stationId:'artist:43',title:'B',agent:{entity:{type:'genre'},cover:{uri:icon('no')}}}]),null);
 a.deepEqual(rows.map(s=>s.wheelArt),[[{kind:'portrait',url:icon('portrait')}],[]]);
 for(const x of ['http://avatars.yandex.net/get-music-misc/x/y','https://avatars.yandex.net.evil.example/get-music-misc/x/y','https://example.net/x','file:///tmp/x'])a.equal(artworkURL(x),'');
});
test('keep playable directory station IDs/order as fallback, never its icon; dedupe, isolate auth accounts and token changes',async()=>{
 const sessions=[{token:'a'},{token:'b'}],calls=[],ids=[];
 const loader=createLoader(async(t,p)=>{calls.push([t,p]);return p.includes('landing')?block([{stationId:'genre:rap',title:'Сценарий',agent:{cover:{uri:icon('rap')}}}]):contexts([]);},async t=>{ids.push(t);return [{id:'genre:rap',type:'genre',name:'old rap',image:icon('old')},{id:'genre:electronic',type:'genre',tag:'electronic',name:'old name',image:icon('radio-tile')}];});
 const [x,y]=await Promise.all([loader(sessions[0]),loader(sessions[0])]);a.deepEqual(x,y);a.deepEqual(x.map(s=>s.name),['Сценарий','old name']);a.deepEqual(x[1].wheelArt,[]);a.equal('image' in x[1],false);a.equal(calls.length,2);
 await loader(sessions[1]);sessions[0].token='new';await loader(sessions[0]);a.deepEqual(ids,['a','b','new']);
 const only=await createLoader(()=>{throw Error('offline');},()=>[{id:'genre:rap',type:'genre',name:'Рэп',image:icon('old')}])({token:''});a.equal(only.length,1);a.deepEqual(only[0].wheelArt,[]);
});
test('eight genuine activity/mood artwork records match only their original public station IDs; prefer remote editorial art',async()=>{
 const {VERIFIED_ACTIVITY_ART:known}=require('../src/yandex/desktop-wave-art');
 const ids=Object.keys(known);a.equal(ids.length,8);
 for(const id of ids)a.match(known[id],new RegExp('/rotor-'+id.replace(':','-')+'-agent-cover-'));
 const modern=stationRows(block([{stationId:'activity:wake-up',title:'Проснуться',agent:{cover:{uri:icon('new-art')}}}]),null);
 a.deepEqual(modern[0].wheelArt,[{kind:'agent',url:icon('new-art')},{kind:'agent',url:known['activity:wake-up']}]);
 const legacy=[{id:'genre:electronics',type:'genre',name:'Электроника',image:icon('legacy')},...ids.map(id=>({id,type:id.split(':')[0],name:id})),{id:'activity:wakeup',type:'activity',name:'Другое'}];
 const rows=await createLoader(()=>null,()=>legacy)({token:'a'});
 a.deepEqual(rows.slice(0,8).map(s=>s.id),ids);
 a.deepEqual(rows[8].wheelArt,[]);a.deepEqual(rows[9].wheelArt,[]);a.equal(rows.length,legacy.length);
 for(const row of rows.slice(0,8))a.deepEqual(row.wheelArt,[{kind:'agent',url:known[row.id]}]);
});
