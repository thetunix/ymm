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
function officialWheelRows(response){
  const found=new Map(),builtin=new Map(publicWheelRows().map(r=>[r.id,r]));
  for(const item of Array.isArray(response?.items)?response.items.slice(0,200):[]){
    if(item?.type!=='WAVE')continue;  // A setting, promo link or album is not a playable station.
    const {agent,wave}=item.data||{},seeds=wave?.seeds;
    // The existing player accepts one station seed. item.id is a wheel analytics ID, not a station.
    if(!Array.isArray(seeds)||seeds.length!==1||!validSeed(seeds[0]))continue;
    const id=seeds[0],name=typeof wave.name==='string'?wave.name.trim():'',rawType=id.split(':')[0],tag=id.slice(rawType.length+1);
    if(!name||name.length>250||id==='user:onyourwave'||/^(setting|action|return)$/i.test(rawType))continue;
    const artist=rawType==='artist'||rawType==='artistOnly'||String(agent?.entity?.type||'').toLowerCase()==='artist';
    const url=wheelImage(agent?.cover?.uri),color=/^#[0-9a-f]{6}$/i.test(agent?.cover?.color||'')?agent.cover.color:'';
    const previous=found.get(id);
    const wheelArt=wheelArtURLs(artist?'portrait':'agent',url);
    if(previous){for(const a of wheelArt)if(!previous.wheelArt.some(x=>x.url===a.url))previous.wheelArt.push(a);continue;}
    for(const a of builtin.get(id)?.wheelArt||[])if(!wheelArt.some(x=>x.url===a.url))wheelArt.push(a);
    found.set(id,{id,type:artist?'artist':rawType,tag,name,color,wheelSource:'official',wheelArt});
    if(found.size>=60)break;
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
