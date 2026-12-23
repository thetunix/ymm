// Public metadata snapshot for browsers where cross-origin Yandex requests fail.
import {readFile,writeFile} from 'node:fs/promises';
const root='https://api.music.yandex.net/';
const get=async url=>{
  const r=await fetch(url,{signal:AbortSignal.timeout(6000)});
  if(!r.ok)throw Error(String(r.status));
  return (await r.json()).result;
};
const db=await (await fetch('https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/main/custom_tracks.json')).json();
const output=JSON.parse(await readFile('tags.json'));
const list=Object.keys(db.tracks).filter(id=>/^\d+$/.test(id)&&db.tracks[id].enabled!==false);
const errors={};
for(const id of list){
  if(errors[451]||errors[429])break;
  const m=db.tracks[id];
  let track;
  try{
    const t=await get(root+'tracks/'+id);
    track=[].concat(t).find(x=>String(x?.id)===id);
  }catch(e){errors[e.message]=(errors[e.message]||0)+1}
  if(!track&&m.title&&m.artist){
    try{
      const data=await get(root+'search?type=track&nocorrect=true&text='+encodeURIComponent(m.artist+' '+m.title));
      track=data?.tracks?.results?.find(x=>String(x.id)===id);
    }catch{}
  }
  if(track){
    const a=track.albums?.[0];
    output[id]={...output[id],id,title:track.title,artists:track.artists?.map(({id,name})=>({id,name})),coverUri:track.coverUri||a?.coverUri,albums:a?[{id:a.id,coverUri:a.coverUri}]:[],explicit:track.explicit||track.contentWarning==='explicit',durationMs:track.durationMs};
  }
  await new Promise(resolve=>setTimeout(resolve,300));
}
console.log('Metadata coverage',Object.values(output).filter(m=>m.id).length,'/',list.length,errors);

const norm=s=>(s||'').toLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\d]+/gu,' ').trim();
const getJSON=async url=>{
  try{const r=await fetch(url,{signal:AbortSignal.timeout(4500)});if(r.ok)return await r.json()}catch{}
};
for(const id of list){
  const m=output[id],raw=db.tracks[id];
  if(m.embedded||m.coverUri||db.covers?.[id])continue;
  const artist=(m.artist||raw.artist||'').split(',')[0].trim();
  const title=m.title||raw.title;
  if(!artist||!title)continue;
  const query=encodeURIComponent(artist+' '+title);
  const items=await getJSON('https://api.deezer.com/search?limit=20&q='+query);
  const hit=items?.data?.find(x=>norm(x.artist?.name)===norm(artist)&&norm(x.title_short)===norm(title)&&Math.abs(x.duration-raw.durationMs/1000)<12);
  if(hit?.album?.cover_big){m.fallback=hit.album.cover_big;continue}
  const apple=await getJSON('https://itunes.apple.com/search?entity=song&country=ru&limit=20&term='+query);
  const good=apple?.results?.find(x=>norm(x.trackName)===norm(title)&&x.artistName.split(/,| & | feat\. /i).some(s=>norm(s)===norm(artist))&&Math.abs(x.trackTimeMillis-raw.durationMs)<12000);
  if(good?.artworkUrl100)m.fallback=good.artworkUrl100.replace('100x100bb','600x600bb');
  await new Promise(resolve=>setTimeout(resolve,1300));
}
console.log('Additional artwork',Object.values(output).filter(m=>m.fallback).length);
await writeFile('metadata.json',JSON.stringify(output));