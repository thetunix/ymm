import fs from 'node:fs/promises';
import {existsSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {publicPreview,publicTrackCover,publicAlbumCover,publicUploadAlbum} from './library-preview.mjs';
import {inheritedPreviewRecords} from './inherited-preview.mjs';
export const BASE='https://thetunix.github.io/ymm/t/';
const COVER_BASE='https://thetunix.github.io/ymm/covers/';
const ID=/^u?[1-9][0-9]{0,19}$/,NUM=/^[1-9][0-9]{0,19}$/,SHA=/^[0-9a-f]{40}$/;
const text=v=>typeof v==='string'?Array.from(v.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,' ').trim()).slice(0,180).join(''):'';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const unesc=v=>String(v??'').replace(/&(amp|lt|gt|quot|#39);/g,(_,c)=>({amp:'&',lt:'<',gt:'>',quot:'"','#39':"'"}[c]));
const sort=(a,b)=>a.localeCompare(b,'en');
const urlMatch={
 official:/^https:\/\/(?:avatars\.(?:mds\.)?yandex\.net|music-avatars\.music\.yandex\.net)\/get-music-content\/[A-Za-z0-9._~-]+\/[A-Za-z0-9._~-]+\/(?:m?[1-9][0-9]{1,3}x[1-9][0-9]{1,3}|orig)$/,
 owner:/^https:\/\/raw\.githubusercontent\.com\/thetunix\/FkCensorDataYMM\/(?:refs\/heads\/)?main\/covers\/(?:albums\/)?(?:u|a)?[1-9][0-9]{0,19}\.(?:png|jpe?g|webp)(?:\?v=[1-9][0-9]{0,18})?$/,
 inherited:/^https:\/\/raw\.githubusercontent\.com\/fcensor-data\/FkCensorData\/(?:refs\/heads\/)?main\/covers\/[1-9][0-9]{0,19}\.(?:png|jpe?g|webp)$/,
 embedded:/^https:\/\/thetunix\.github\.io\/ymm\/covers\/(?:u)?[1-9][0-9]{0,19}\.webp$/
};
export function safeCover(url){
 if(typeof url!=='string'||url.length>360||!Object.values(urlMatch).some(r=>r.test(url)))return '';
 const u=new URL(url);if(u.username||u.password||u.hash||url.includes('/../')||url.includes('/./'))return '';return url;
}
function officialRow(row,id){
 if(!NUM.test(id)||!row||row.provenance!=='https://music.yandex.ru/track/'+id)return null;
 const title=text(row.title),artist=text(row.artist),cover=safeCover(row.cover),albumId=NUM.test(String(row.albumId||''))?String(row.albumId):'';
 return {title,artist,cover:urlMatch.official.test(cover)?cover:'',source:'official',...(albumId?{albumId}:{}),...(Array.isArray(row.artistList)?{artistList:row.artistList}:{})};
}
function albumArtwork(id,albumSnapshot){
 const s=albumSnapshot?.[id];return NUM.test(String(id))&&s?.provenance==='https://music.yandex.ru/album/'+id&&urlMatch.official.test(safeCover(s.cover))?s.cover:'';
}
export function normalizePreview(catalog,legacy,provider,id,embedded,albumSnapshot={}){
 if(!ID.test(id))return null;
 const snapshot={...legacy,[id]:{...(legacy?.[id]||{}),embedded:!!embedded}};
 const preview=publicPreview(catalog,snapshot,id,officialRow(provider?.[id],id));if(!preview)return null;
 const title=text(preview.title),artist=text(preview.artist);
 let cover=safeCover(preview.cover);
 if(!cover&&id.startsWith('u'))cover=albumArtwork(publicUploadAlbum(catalog,id),albumSnapshot);
 if(!cover&&embedded)cover=COVER_BASE+id+'.webp';
 if(cover.startsWith(COVER_BASE)&&!embedded)cover='';
 return title?{title,artist,cover}:null;
}
export function normalizeInherited(catalog,t,albumSnapshot){
 const id=t.id,title=text(catalog.renames?.[id])||text(t.title);
 if(!ID.test(id)||!title)return null;
 const artist=text(t.artistList.map(a=>text(catalog.artistRenames?.[a.id])||text(a.name)).filter(Boolean).join(', '));
 const cover=safeCover(publicTrackCover(catalog,id))||safeCover(publicAlbumCover(catalog,String(t.albumId||'')))||safeCover(t.cover)||safeCover(albumArtwork(t.albumId,albumSnapshot));
 return {title,artist,cover};
}
export function renderPage(id,m){
 if(!ID.test(id)||!m?.title)throw Error('Invalid public track');
 const title=esc(m.title),artist=esc(m.artist),cover=esc(safeCover(m.cover)),canonical=BASE+id+'/';
 const image=cover?'<meta name="twitter:card" content="summary_large_image"><meta property="og:image" content="'+cover+'"><meta property="og:image:alt" content="'+title+'"><meta name="twitter:image" content="'+cover+'">':'<meta name="twitter:card" content="summary">';
 const about=artist?'<meta name="description" content="'+artist+'">':'';
 const description=artist?'<meta property="og:description" content="'+artist+'">':'';
 const visual=cover?'<img src="'+cover+'" alt="" width="400">':'';
 const yandex=NUM.test(id)?'<a id="official" href="https://music.yandex.ru/track/'+id+'">Открыть в Яндекс Музыке</a>':'';
 return '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'self\'; style-src \'self\'; img-src \'self\' https://avatars.yandex.net https://avatars.mds.yandex.net https://music-avatars.music.yandex.net https://raw.githubusercontent.com https://thetunix.github.io; base-uri \'none\'; form-action \'none\'"><title>'+title+'</title><link rel="canonical" href="'+canonical+'">'+about+'<link rel="stylesheet" href="../style.css"><meta property="og:type" content="website"><meta property="og:site_name" content="YMM Music"><meta property="og:title" content="'+title+'">'+description+'<meta property="og:url" content="'+canonical+'">'+image+'</head><body><main>'+visual+'<h1>'+title+'</h1>'+(artist?'<p>'+artist+'</p>':'<p>Исполнитель не указан в общей библиотеке.</p>')+'<a id="open-app" class="open" href="ymm://track/'+id+'">Открыть в YMM</a><div class="links"><a href="https://github.com/thetunix/ymm/releases/latest">Скачать YMM</a>'+yandex+'</div><p class="hint">Если приложение не открылось, нажмите кнопку ещё раз.</p></main><script defer src="../open-static.js"></script></body></html>\n';
}
export function og(html){
 const data={};for(const m of html.matchAll(/<meta property="(og:[^"]+)" content="([^"]*)">/g))data[m[1]]=unesc(m[2]);return data;
}
function sameExisting(html,id,m){
 const d=og(html);return d['og:title']===m.title&&(d['og:description']||'')===m.artist&&(d['og:image']||'')===m.cover&&d['og:url']===BASE+id+'/'&&html.includes('href="ymm://track/'+id+'"')&&html.includes('id="official"')===NUM.test(id)&&(!m.cover.includes('music-avatars.music.yandex.net')||html.includes('https://music-avatars.music.yandex.net '));
}
async function readJson(file,fallback){try{return JSON.parse(await fs.readFile(file,'utf8'));}catch(e){if(e.code==='ENOENT'&&fallback!==undefined)return fallback;throw e;}}
async function readText(file){try{return await fs.readFile(file,'utf8');}catch(e){if(e.code==='ENOENT')return '';throw e;}}
async function writeChanged(file,value){
 if(await readText(file)===value)return false;await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,value);return true;
}
export async function generate({root,catalog,catalogSha,provider,legacy,previous,inherited,albumSnapshot={}}){
 if(!SHA.test(catalogSha)||!catalog?.tracks||!catalog.uploads||!catalog.renames||!Array.isArray(inherited?.sources)||!Array.isArray(previous?.ids))throw Error('Expected complete pinned public manifests');
 const inheritedIndex=inheritedPreviewRecords(catalog,inherited);
 const ownedIds=new Set([...['tracks','uploads','renames','covers','trackMetadata','trackCoverVersions'].flatMap(k=>Object.keys(catalog[k]||{})),...Object.values(catalog.albums||{}).flatMap(a=>Array.isArray(a?.trackIds)?a.trackIds.map(String):[]),...Object.values(catalog.albumTrackRefs||{}).flatMap(a=>Array.isArray(a)?a.map(v=>String(v?.trackId||'')):[])].filter(x=>ID.test(x)));
 const requested=new Set([...ownedIds,...inheritedIndex.tracks.keys(),...inheritedIndex.refs.keys(),...previous.ids.filter(x=>ID.test(x))]);
 const ids=[],withCover=[],complete=[],incomplete={},unavailable={};let changed=0,unchanged=0,removed=0;
 for(const id of [...requested].sort(sort)){
  const file=path.join(root,'t',id,'index.html'),old=await readText(file);
  const embedded=legacy?.[id]?.embedded===true&&existsSync(path.join(root,'covers',id+'.webp'));
  const inheritedUpload=inheritedIndex.tracks.get(id),inheritedRef=inheritedIndex.refs.get(id),metadata=inheritedRef&&!legacy?.[id]?.title?{...legacy,[id]:inheritedRef}:legacy;
  let m=inheritedUpload?normalizeInherited(catalog,inheritedUpload,albumSnapshot):normalizePreview(catalog,metadata,provider,id,embedded,albumSnapshot);
  if(m&&!m.cover&&inheritedRef?.cover)m={...m,cover:safeCover(inheritedRef.cover)};
  if(!m){
   unavailable[id]=id.startsWith('u')?'not-public-or-disabled':'missing-title';
   if(old&&previous.ids.includes(id)&&og(old)['og:url']===BASE+id+'/'&&old.includes('href="ymm://track/'+id+'"')){await fs.unlink(file);removed++;}
   continue;
  }
  ids.push(id);if(m.cover)withCover.push(id);
  const missing=[];if(!m.artist)missing.push('artist');if(!m.cover)missing.push('cover');
  if(missing.length)incomplete[id]=missing;else complete.push(id);
  if(old&&sameExisting(old,id,m)){unchanged++;continue;}
  if(await writeChanged(file,renderPage(id,m)))changed++;else unchanged++;
 }
 const manifest={schema:2,catalogSha,ids,withCover,complete,incomplete,unavailable};
 await writeChanged(path.join(root,'t','known.json'),JSON.stringify(manifest,null,2)+'\n');
 return {requested:requested.size,ownerIds:ownedIds.size,inheritedUploads:inheritedIndex.tracks.size,inheritedAlbums:inheritedIndex.albums.size,inheritedRefs:inheritedIndex.refs.size,pages:ids.length,cover:withCover.length,complete:complete.length,incomplete,unavailable,changed,unchanged,removed};
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),args=process.argv.slice(2);
 if(args.length!==3)throw Error('Usage: node scripts/generate-track-pages.mjs /path/custom_tracks.json /path/list_v2.json <catalog commit SHA>');
 const catalog=await readJson(args[0]),inherited=await readJson(args[1]),provider=await readJson(path.join(root,'scripts','original-snapshot.json')),albumSnapshot=await readJson(path.join(root,'scripts','album-snapshot.json'),{}),legacy=await readJson(path.join(root,'metadata.json')),previous=await readJson(path.join(root,'t','known.json'));
 const result=await generate({root,catalog,catalogSha:args[2],provider,legacy,previous,inherited,albumSnapshot});console.log(JSON.stringify(result,null,2));
}
