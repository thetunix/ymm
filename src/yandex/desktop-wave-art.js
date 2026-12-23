'use strict';
// The desktop wheel is a different editorial surface from the old radio directory.
// Keep those contracts separate. A radio's fullImageUrl is often the coloured
// "Яндекс Радио" badge, not the transparent agent seen in the My Wave wheel.
const { api } = require('./client');
const { rotorStations } = require('./catalog');

// Exact public station IDs and direct official CDN illustration URLs from the
// installed app's static station metadata. Each image downloaded and checked.
// No inference from position, tag synonyms, matching colors or generic icons.
const VERIFIED_ACTIVITY_ART=Object.freeze({
  'activity:wake-up':'https://avatars.mds.yandex.net/get-music-misc/28592/rotor-activity-wake-up-agent-cover-RSUMc/200x200',
  'activity:road-trip':'https://avatars.mds.yandex.net/get-music-misc/70683/rotor-activity-road-trip-agent-cover-S1vPp/200x200',
  'activity:work-background':'https://avatars.mds.yandex.net/get-music-misc/2413828/rotor-activity-work-background-agent-cover-5t6qb/200x200',
  'activity:workout':'https://avatars.mds.yandex.net/get-music-misc/2413828/rotor-activity-workout-agent-cover-Wcrjo/200x200',
  'activity:fall-asleep':'https://avatars.mds.yandex.net/get-music-misc/28592/rotor-activity-fall-asleep-agent-cover-XaOnj/200x200',
  'mood:energetic':'https://avatars.mds.yandex.net/get-music-misc/70683/rotor-mood-energetic-agent-cover-NrJtV/200x200',
  'mood:happy':'https://avatars.mds.yandex.net/get-music-misc/70683/rotor-mood-happy-agent-cover-JWFjr/200x200',
  'mood:sad':'https://avatars.mds.yandex.net/get-music-misc/30221/rotor-mood-sad-agent-cover-IN0O6/200x200',
});
function addVerifiedArt(row) {
  const url=Object.hasOwn(VERIFIED_ACTIVITY_ART,row.id)?VERIFIED_ACTIVITY_ART[row.id]:'';
  if(url && !row.wheelArt.some(a=>a.url===url)) row.wheelArt.push({kind:'agent',url});
  return row;
}

function artworkURL(v) {
  const raw = typeof v === 'string' ? v : v?.uri;
  if (!raw || typeof raw !== 'string') return '';
  const src = raw.trim().replace(/%%/g, '200x200');
  const url = src.startsWith('//') ? 'https:' + src : /^avatars\./i.test(src) ? 'https://' + src : src;
  return /^https:\/\/avatars\.(?:mds\.)?yandex\.(?:net|ru)\/get-music-[^\s?#]+(?:\?[^\s#]*)?$/i.test(url) ? url : '';
}
function list(v) { return Array.isArray(v) ? v : []; }
function stationRows(waves, settings) {
  const found = new Map();
  function add(data, context) {
    if (!data || typeof data !== 'object') return;
    const item = data.station || data, sid = item.id;
    const id = item.stationId || (sid?.type && sid.tag ? sid.type + ':' + sid.tag : '');
    if (typeof id !== 'string' || !/^[a-z][a-z\d_.-]*:[a-z\d_.:-]+$/i.test(id) || id === 'user:onyourwave') return;
    const type = id.split(':')[0], tag = id.slice(type.length+1), seeds = list(item.seeds);
    // The existing player accepts a *station*, not a multi-seed session. Never
    // relabel another playback target as this personalised combination.
    if (['track','user','action','return'].includes(type) || /^setting/i.test(type) || (seeds.length && (seeds.length !== 1 || seeds[0] !== id))) return;
    const name = [data.rupTitle,item.rupTitle,item.title,item.name].find(v=>typeof v==='string' && v.trim())?.trim();
    if (!name) return;
    const candidates = [];
    function picture(kind, raw) {
      const url = artworkURL(raw);
      if (url && !candidates.some(v=>v.url===url)) candidates.push({kind,url});
    }
    const artist = type === 'artist';
    if (artist) {
      // Only a photo attached to this artist, never an animation or a scene background.
      picture('portrait',item.artist?.cover || item.cover);
      if (String(item.agent?.entity?.type || '').toLowerCase()==='artist') picture('portrait',item.agent?.cover);
    } else {
      picture('agent',item.agent?.cover);
      picture('compact',item.compactImageUrl);
      if (context) picture('context', item.icon?.imageUrl);
    }
    const existing = found.get(id);
    if (existing) {
      for (const art of candidates) if (!existing.wheelArt.some(a=>a.url===art.url)) existing.wheelArt.push(art);
      return;
    }
    if (found.size<100) found.set(id,{id,type,tag,name,color:item.colors?.average || item.icon?.backgroundColor || '',wheelArt:candidates});
  }
  for(const block of list(waves?.waves)) for(const item of list(block?.items)) add(item,false);
  for(const block of list(settings?.blocks)) if(block?.type==='contexts') for(const item of list(block.items)) add(item,true);
  return [...found.values()].map(addVerifiedArt);
}
function createLoader(request = api, legacy = rotorStations) {
  // Session objects belong to an authenticated account. Weak keys cannot keep logged-out accounts alive.
  const cache = new WeakMap();
  return async function desktopWaveStations(session) {
    const now = Date.now(), old=cache.get(session), token=session.token;
    if (old && old.token===token && old.until>now) return old.value;
    const entry = {token,until:now+60000,value:null};
    const get = path => Promise.resolve().then(()=>request(token,path,{timeout:3500})).catch(()=>null);
    entry.value = (async()=>{
      // Existing /rotor/stations/list is cached at the catalog level. Start it
      // concurrently, but do not make editorial rows wait for its 12s timeout.
      const legacyResult=Promise.resolve().then(()=>legacy(token)).then(items=>({items}),error=>({error}));
      const [waves,settings] = await Promise.all([get('/landing-blocks/waves'),get('/rotor/wave/settings')]);
      const rows = stationRows(waves,settings);
      if (rows.some(s=>s.wheelArt.length)) entry.until=Date.now()+600000;
      if (rows.length>=28) return rows;
      let result,timer;
      try {
        result=rows.length ? await Promise.race([legacyResult,new Promise(resolve=>{timer=setTimeout(()=>resolve({}),300);})]) : await legacyResult;
      } finally {clearTimeout(timer);}
      if (!rows.length && result.error) throw result.error;
      const directory=list(result.items);
      const seen = new Set(rows.map(s=>s.id));
      const fallback=[];
      for (const s of directory) {
        if (!s?.id || !s.name || seen.has(s.id) || ['user','track','action','return'].includes(s.type)) continue;
        seen.add(s.id);
        const candidate={id:s.id,type:s.type,tag:s.tag,name:s.name,color:s.color,wheelArt:[]};
        // Catalog artist covers are attached to a real artist ID, rather than inheriting the genre radio badge.
        const photo=s.type==='artist'&&artworkURL(s.image);
        if(photo&&photo.includes('/get-music-content/'))candidate.wheelArt.push({kind:'portrait',url:photo});
        fallback.push(addVerifiedArt(candidate));
      }
      // Editorial order is authoritative. When falling back to the old directory,
      // surface rows with verified artwork ahead of the unillustrated legacy rows.
      // All input station IDs remain available with their original data and playback target.
      const illustrated=s=>Number(s.wheelArt.length>0 || s.id==='genre:rap' || s.id==='genre:hyperpopgenre');
      fallback.sort((a,b)=>illustrated(b)-illustrated(a));
      return rows.concat(fallback);
    })();
    cache.set(session,entry);
    try {return await entry.value;} catch(error){if(cache.get(session)===entry)cache.delete(session);throw error;}
  };
}
module.exports={desktopWaveStations:createLoader(),createLoader,stationRows,artworkURL,VERIFIED_ACTIVITY_ART};
