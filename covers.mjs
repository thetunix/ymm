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
await writeFile('metadata.json',JSON.stringify(output));
console.log('Public tags',Buffer.from(JSON.stringify(output)).toString('base64'));