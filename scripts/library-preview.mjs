const LIB="https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/main/";
const NUM=/^[1-9][0-9]{0,19}$/;
const ID=/^u?[1-9][0-9]{0,19}$/;
const ALBUM=/^a?[1-9][0-9]{0,19}$/;
const EXT=/^\.(?:png|jpe?g|webp)$/;
const own=(o,key)=>o&&Object.prototype.hasOwnProperty.call(o,key)?o[key]:undefined;
const text=(v,max=180)=>typeof v==="string"&&v.length<=max?v.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g," ").trim():"";
const array=v=>Array.isArray(v)?v.slice(0,30):[];
const row=v=>v&&typeof v==="object"&&!Array.isArray(v)?v:null;
const numberId=v=>typeof v==="string"&&NUM.test(v)||Number.isSafeInteger(v)&&v>0?String(v):"";
const albumId=v=>typeof v==="string"&&ALBUM.test(v)?v:numberId(v);
const version=v=>Number.isSafeInteger(v)&&v>0?"?v="+v:"";
export function publicTrackCover(lib,id){
  const ext=own(lib?.covers,id);
  return ID.test(id)&&typeof ext==="string"&&EXT.test(ext)?LIB+"covers/"+id+ext+version(own(lib?.trackCoverVersions,id)):"";
}
export function publicAlbumCover(lib,aid){
  if(!ALBUM.test(aid))return "";
  const ext=NUM.test(aid)?own(lib?.albumCovers,aid):own(lib?.albums,aid)?.cover;
  return typeof ext==="string"&&EXT.test(ext)?LIB+"covers/albums/"+aid+ext+version(own(lib?.albumCoverVersions,aid)):"";
}
export function creditList(rec,{requireId=false}={}){
  return array(rec?.artistList??rec?.artists).flatMap(a=>{
    const id=numberId(a?.id),name=text(a?.name);
    return name&&(!requireId||id)?[{id,name}]:[];
  });
}
function displayCredits(list,lib){
  const names=list.map(a=>text(own(lib?.artistRenames,a.id),160)||a.name);
  return text(names.join(", "));
}
function recArtist(rec){
  return text(rec?.artistName||rec?.artist)||displayCredits(creditList(rec),null)||
    text(Array.isArray(rec?.artists)?rec.artists.filter(a=>typeof a==="string").slice(0,30).join(", "):"");
}
// An exact provider track artwork URI with .a.<id>-<revision> is an album
// artwork reference, not a user-provided album query. Use only if the
// authoritative primary album ID is unavailable; never override a known ID.
export function artworkParent(original){
  const id=numberId(original?.albumId);if(id)return id;
  if(original?.source!=="official"||typeof original.cover!=="string")return "";
  const match=/^https:\/\/(?:avatars\.(?:mds\.)?yandex\.net|music-avatars\.music\.yandex\.net)\/get-music-content\/[A-Za-z0-9._~-]+\/[A-Za-z0-9._~-]+\.a\.([1-9][0-9]{0,19})-[0-9]{1,15}\/(?:m?[1-9][0-9]{1,3}x[1-9][0-9]{1,3}|orig)$/.exec(original.cover);
  return match?.[1]||"";
}
function uploadParent(lib,id,rec){
  const explicit=albumId(rec?.albumId);
  // Public uploads may be explicitly assigned to an original album. Custom
  // albums must exist and their listed uploads must not conflict with one
  // another; the original numeric track placed in a custom album keeps its
  // original recording metadata and artwork.
  if(explicit&&NUM.test(explicit))return explicit;
  if(explicit&&row(own(lib?.albums,explicit)))return explicit;
  if(explicit)return "";
  const candidates=Object.entries(row(lib?.albums)||{}).slice(0,30000).filter(([aid,a])=>/^a[1-9][0-9]{0,19}$/.test(aid)&&Array.isArray(a?.trackIds)&&a.trackIds.slice(0,30000).some(x=>x===id));
  return candidates.length===1?candidates[0][0]:"";
}
export function publicUploadAlbum(lib,id){
  const rec=row(own(lib?.uploads,id));
  const track=row(own(lib?.tracks,id));return id.startsWith("u")&&rec&&track&&track.enabled!==false?uploadParent(lib,id,rec):"";
}
export function publicPreview(lib,snapshot,id,original=null){
  if(typeof id!=="string"||!ID.test(id))return null;
  const custom=id.startsWith("u"),upload=row(own(lib?.uploads,id)),track=row(own(lib?.tracks,id)),snap=row(own(snapshot,id));
  if(custom&&(!upload||!track||track.enabled===false))return null;
  const rename=text(own(lib?.renames,id));
  const fields=!custom?row(own(lib?.trackMetadata,id)):null;
  const explicit=creditList(fields,{requireId:true});
  const providerCredits=creditList(original);
  const ownCredits=creditList(upload);
  const preferred=custom?ownCredits:explicit.length?explicit:providerCredits;
  const aliases=preferred.some(a=>!!text(own(lib?.artistRenames,a.id),160));
  // Match YMM's displayed precedence: explicitly shared title override wins,
  // then the provider recording; numeric track-row title/artist are fallback
  // metadata only, not a hidden rename of the original recording.
  const title=rename||(custom?text(upload?.title)||text(track?.title):text(fields?.title)||text(original?.title)||text(track?.title))||text(snap?.title);
  const artist=custom?(aliases?displayCredits(preferred,lib):recArtist(upload)||displayCredits(preferred,lib))||recArtist(track)||recArtist(snap):
    explicit.length||aliases?displayCredits(preferred,lib)||text(original?.artist)||recArtist(track)||recArtist(snap):
    text(original?.artist)||displayCredits(preferred,lib)||recArtist(track)||recArtist(snap);
  const direct=publicTrackCover(lib,id),parent=custom?uploadParent(lib,id,upload):artworkParent(original);
  const inherited=parent?publicAlbumCover(lib,parent):"";
  let cover=direct||inherited||text(original?.cover,330);
  if(custom&&!cover&&snap?.embedded===true)cover="https://thetunix.github.io/ymm/covers/"+id+".webp";
  if(!title&&!artist&&!cover)return null;
  // Only metadata actually supplied by a trusted public source is emitted.
  // Never infer an artist ID from its name or use a numeric album query or
  // albumTrackRefs as evidence that an original recording belongs to it.
  const changed=custom||!!rename||!!text(fields?.title)||!!explicit.length||aliases||!!direct||!!inherited||!original;
  return {title,artist,cover,source:changed?"library":"official"};
}
export function coveredAlbumIds(lib){
  return Object.keys(row(lib?.albumCovers)||{}).filter(id=>NUM.test(id)&&publicAlbumCover(lib,id)).sort().slice(0,8);
}
