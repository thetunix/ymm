'use strict';
// This is "Моя волна" -> recommendation wheel, not the general /rotor/stations/list directory.
// Public default entries observed in POST /wheel/new. Each tuple is one actual seed and its own
// wave.name + agent.cover. Never substitute a legacy genre badge or guess artwork by position.
const WHEEL_CDN='https://avatars.mds.yandex.net/get-music-misc/';
const DEFAULT_WAVES = [
  ['activity:wake-up','Просыпаюсь','2419084/img.69b6ebd042c3f64e268710e1','#F53700'],
  ['activity:road-trip','В дороге','34161/img.69b6e7e5ffa47214944f24d2','#2A9A32'],
  ['activity:work-background','Работаю','28052/img.69b6ec2633d3c63ac7a98474','#F53700'],
  ['activity:workout','Тренируюсь','70850/img.69b6ec4dd393446901403574','#4F6C9B'],
  ['activity:fall-asleep','Засыпаю','49997/img.69b6d1e733d3c63ac7a98416','#426DF5'],
  ['mood:energetic','Энергичное','49997/img.69b6d0f842c3f64e2687102b','#4F6C9B'],
  ['mood:happy','Радостное','69699/img.69b6d3cb179e1659eceb82b0','#F53700'],
  ['mood:sad','Грустное','70850/img.69b6e8aed9c33d21280a4b8f','#00B2CC'],
];
const validSeed=s=>typeof s==='string' && s.length<=180 && /^[a-z][a-z0-9_.-]*:[a-z0-9_:.\-]+$/i.test(s);
function wheelImage(uri){
  if(typeof uri!=='string'||uri.length>1400)return '';
  let u;try{u=new URL(uri.trim().replace(/%%/g,'200x200').replace(/^(?:https?:)?\/\//i,'https://').replace(/^avatars\./i,'https://avatars.'));}catch(_){return '';}
  return u.protocol==='https:' && !u.username && !u.password && !u.port && /^avatars\.(?:mds\.)?yandex\.(?:net|ru)$/i.test(u.hostname) && /^\/get-music-(?:misc|content|artist-pictures)\/[\w./-]+$/i.test(u.pathname) && !u.search && !u.hash ? u.href : '';
}
// A service thumbnail template offers multiple dimensions of the *same* image.
function wheelArtURLs(kind,url){
  if(!url)return [];
  const variants=[url];
  if(url.endsWith('/200x200'))variants.push(url.slice(0,-7)+'100x100');
  return variants.map(url=>({kind,url}));
}
function publicWheelRows(){
  return DEFAULT_WAVES.map(([id,name,path,color])=>({id,type:id.split(':')[0],tag:id.slice(id.indexOf(':')+1),name,color,wheelSource:'public-default',wheelArt:wheelArtURLs('agent',WHEEL_CDN+path+'/200x200')}));
}
// A service wheel card is not necessarily a station. Preserve its type, metadata,
// exact order, and (where supported) the real navigation/action target. Do not
// convert compound seeds, promotional links, albums or settings into another wave.
function officialWheelRows(response){
  const found=new Map(),builtin=new Map(publicWheelRows().map(r=>[r.id,r]));
  const colour=value=>/^#[0-9a-f]{6}$/i.test(value||'')?value:'';
  const label=value=>typeof value==='string'&&value.trim().length<=250?value.trim():'';
  function add(row){
    if(!row?.name)return;
    const prev=found.get(row.id);
    if(prev){for(const a of row.wheelArt||[])if(!prev.wheelArt.some(x=>x.url===a.url))prev.wheelArt.push(a);}
    else if(found.size<60)found.set(row.id,{...row,wheelSource:'official'});
  }
  for(const item of Array.isArray(response?.items)?response.items.slice(0,200):[]){
    const data=item?.data||{};
    if(item?.type==='SETTING'){
      add({id:'.settings:'+String(item.id||data.title||'wave').slice(0,140),name:label(data.title),type:'setting',wheelArt:wheelArtURLs('agent',wheelImage(data.cover?.uri)),color:colour(data.cover?.color)});
      continue;
    }
    if(item?.type==='ALBUM'){
      const album=data.album||{},id=String(album.id||'');
      if(/^\d{1,20}$/.test(id))add({id:'album:'+id,albumId:id,name:label(album.title),type:'album',color:colour(album.averageColor),wheelArt:wheelArtURLs('agent',wheelImage(album.coverUri||album.cover?.uri))});
      continue;
    }
    if(item?.type==='PROMO_LINK'){
      // An unknown promotional destination isn't safe to turn into a radio.
      // Keep the card visible; enable only known existing local navigation.
      let target='';try{const u=new URL(data.action?.weblink);if(u.protocol==='https:'&&u.hostname==='music.yandex.ru'&&!u.username&&!u.password&&!u.port){
        const m=u.pathname.match(/^\/(album|artist)\/(\d{1,20})\/?$/);
        if(m)target=m[1]+':'+m[2];
      }}catch(_){}
      add({id:'.promo:'+String(item.id||data.id||data.title||'link').slice(0,140),name:label(data.title),type:'promo',target,unavailable:!target,wheelArt:wheelArtURLs('agent',wheelImage(data.cover?.uri||data.cover)),color:colour(data.color)});
      continue;
    }
    if(item?.type!=='WAVE')continue;
    const {agent,wave}=data,seeds=wave?.seeds,name=label(wave?.name);
    if(!name||!Array.isArray(seeds)||!seeds.length||seeds.length>32||!seeds.every(validSeed))continue;
    const seed=seeds[0],rawType=seed.split(':')[0],tag=seed.slice(rawType.length+1),description=label(wave.description);
    const artist=rawType==='artist'||rawType==='artistOnly'||String(agent?.entityType||agent?.entity?.type||'').toLowerCase().includes('artist');
    const artistCaption=artist?(/по артисту|в стиле артиста/i.test(description)||/artist.?style/i.test(String(agent?.entityType||''))?'В стиле артиста':'Артист'):'';
    const nameKey=name.replace(/\s+/g,' ').toLowerCase(),isShake=nameKey==='встряхнуть мою волну',isReturn=nameKey==='назад к привычному';
    // The existing two local controls have the same explicit meaning as the
    // dedicated official WAVE controls; keep their location and image.
    const action=isShake||isReturn;
    const id=isShake?'.shake':isReturn?'user:onyourwave':seeds.length===1?seed:'combo:'+seeds.join(',');
    const type=isShake?'action':isReturn?'return':artist?'artist':rawType;
    const url=wheelImage(agent?.cover?.uri),wheelArt=wheelArtURLs(artist&&!action?'portrait':'agent',url);
    for(const a of seeds.length===1?builtin.get(seed)?.wheelArt||[]:[])if(!action&&!wheelArt.some(x=>x.url===a.url))wheelArt.push(a);
    // Compound waves require a different playback session API. Show their
    // actual artwork and description, but don't play a substitute single seed.
    const unavailable=!action&&(seeds.length!==1||/^(setting|action|return)$/i.test(rawType));
    add({id,type,tag,name,color:colour(agent?.cover?.color),wheelArt,seeds,artistCaption,unavailable});
  }
  return [...found.values()];
}
function createOfficialWheel(request){
  const sessions=new WeakMap();
  return async function wheel(session,currentSeed){
    const token=session.token,seed=validSeed(currentSeed)?currentSeed:'user:onyourwave';
    let entry=sessions.get(session);
    if(!entry||entry.token!==token){entry={token,contexts:new Map()};sessions.set(session,entry);}
    const now=Date.now(),old=entry.contexts.get(seed);
    if(old&&old.until>now)return old.value;
    if(entry.contexts.size>=12&&!old)entry.contexts.delete(entry.contexts.keys().next().value);
    const slot={until:now+15000,value:null,last:old?.last};entry.contexts.set(seed,slot);
    // This POST is a recommendation query. It contains NO feedback/playback events.
    slot.value=Promise.resolve().then(()=>request(token,'/wheel/new',{method:'POST',json:{context:{type:'WAVE',data:{seeds:[seed]}},feedbacks:[]},allowUnwrapped:true,timeout:6500,retry:false})).then(r=>{
      const rows=officialWheelRows(r);if(rows.length){slot.until=Date.now()+90000;slot.last=rows;return rows;}return slot.last||publicWheelRows();
    }).catch(err=>{if(err?.status===401||err?.status===403){entry.contexts.delete(seed);throw err;}return slot.last||publicWheelRows();});
    return slot.value;
  };
}
module.exports={createOfficialWheel,officialWheelRows,publicWheelRows,wheelImage};
