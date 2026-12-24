'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const {officialWheelRows,createOfficialWheel,publicWheelRows,wheelImage}=require('../src/yandex/official-wave-wheel');
const uri='https://avatars.mds.yandex.net/get-music-misc/70850/img.example/%%';
const row=(seed,name='Название с сервера',url=uri)=>({type:'WAVE',id:'analytics-only',data:{wave:{name,seeds:[seed]},agent:{cover:{uri:url,color:'#F53700'}}}});
test('read-only wheel query uses the exact current context and no analytics/track requests; coalesces per session',async()=>{
 const calls=[],session={token:'session-fixture'},get=createOfficialWheel(async(t,path,opt)=>{calls.push({t,path,opt});return {wheelId:'fixture',items:[row('genre:test')]};});
 const [x,y]=await Promise.all([get(session),get(session)]);a.deepEqual(x,y);a.equal(calls.length,1);a.equal(calls[0].path,'/wheel/new');a.deepEqual(calls[0].opt.json,{context:{type:'WAVE',data:{seeds:['user:onyourwave']}},feedbacks:[]});a.equal(calls[0].opt.method,'POST');a.equal(calls[0].opt.allowUnwrapped,true);
 await get(session,'artist:123');a.deepEqual(calls[1].opt.json.context.data.seeds,['artist:123']);await get({token:'other'});a.equal(calls.length,3);session.token='new-owner';await get(session);a.equal(calls.length,4);
});
test('preserves actual ordering, seed, artist and exact glossy icon; no inferred genre mappings, unrelated entities, duplicate IDs or legacy imagery',()=>{
 const one=row('genre:test','Фраза из рекомендации'),artist=row('artist:123','Новый артист'),failed=row('genre:unknown','Электроника','');
 one.data.station={fullImageUrl:'https://avatars.yandex.net/get-music-content/old/radio.png'};artist.data.agent.entity={type:'ARTIST'};
 const multi=row('genre:x');multi.data.wave.seeds.push('mood:x');const bad=row('');const same=row('genre:test','Не менять название');
 const control={...row('genre:ignored'),type:'SETTING'};const rows=officialWheelRows({items:[one,artist,multi,bad,control,failed,same]});
 a.deepEqual(rows.map(x=>x.id),['genre:test','artist:123','combo:genre:x,mood:x','genre:unknown']);a.deepEqual(rows.map(x=>x.name),['Фраза из рекомендации','Новый артист','Название с сервера','Электроника']);a.deepEqual(rows[0].wheelArt,['200x200','100x100'].map(size=>({kind:'agent',url:uri.replace('%%',size)})));a.equal(rows[1].wheelArt[0].kind,'portrait');a.equal(rows[2].unavailable,true);a.deepEqual(rows[2].seeds,['genre:x','mood:x']);a.deepEqual(rows[3].wheelArt,[]);a.equal(rows[0].wheelSource,'official');
});
test('only allow image metadata from the canonical public Music CDN; genuine default entries are not legacy radio genres',async()=>{
 for(const bad of ['https://unrelated.example/get-music-misc/img','https://avatars.yandex.net.evil.example/get-music-misc/x','https://avatars.yandex.net/get-yapic/x','https://avatars.yandex.net:1234/get-music-misc/x','https://user:pass@avatars.yandex.net/get-music-misc/x','/img/radio.png'])a.equal(wheelImage(bad),'');
 const defaults=publicWheelRows();a.equal(defaults.length,8);a.ok(defaults.every(x=>x.wheelSource==='public-default'&&x.wheelArt[0].url.includes('/img.')));a.ok(!defaults.some(x=>x.id==='genre:pop'));
 const get=createOfficialWheel(async()=>{throw Error('offline');});a.deepEqual(await get({token:'x'}),defaults);
 const forbidden=createOfficialWheel(async()=>{throw Object.assign(Error('authentication'),{status:403});});await a.rejects(forbidden({token:'x'}),/authentication/);
});

test('all documented categories retain source order; controls, albums, settings and promo keep their own meaning',()=>{
 const shake=row('user:onyourwave','Встряхнуть Мою волны');shake.data.wave.name='Встряхнуть Мою волну';
 const back=row('user:onyourwave','Назад к привычному'),aStyle=row('artist:4','Исполнитель в стиле');aStyle.data.wave.description='Моя волна по артисту';aStyle.data.agent.entityType='artist';
 const aOnly=row('artistOnly:5','Треки артиста');aOnly.data.wave.description='Моя волна — треки исполнителя';aOnly.data.agent.entityType='artist';
 const rows=officialWheelRows({items:[back,shake,aStyle,aOnly,{type:'SETTING',id:'s',data:{title:'Настройки волны',cover:{uri}}},{type:'ALBUM',data:{album:{id:42,title:'Альбом',coverUri:uri}}},{type:'PROMO_LINK',id:'bad',data:{title:'Другое',action:{weblink:'https://unknown.example'},cover:{uri}}},{type:'PROMO_LINK',id:'safe',data:{title:'Альбом 2',action:{weblink:'https://music.yandex.ru/album/43'},cover:{uri}}}]});
 a.deepEqual(rows.map(x=>x.type),['return','action','artist','artist','setting','album','promo','promo']);a.equal(rows[2].artistCaption,'В стиле артиста');a.equal(rows[3].artistCaption,'Артист');a.equal(rows[5].albumId,'42');a.equal(rows[6].unavailable,true);a.equal(rows[7].target,'album:43');
});
