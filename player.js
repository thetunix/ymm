'use strict';
const $=id=>document.getElementById(id);
const all=s=>[...document.querySelectorAll(s)];
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const frames=[
  ['Музыка','без цензуры','Общая база полных версий треков, удалённые релизы и тексты песен в привычном интерфейсе Яндекс Музыки.','var(--yellow)'],
  ['Тексты','к песням','Нет слов в Яндекс Музыке? YMM ищет текст в общей библиотеке и на других сервисах. Синхронные строки движутся в такт песне.','#73d6ff'],
  ['Удалённые','треки','Для некоторых артистов в YMM доступны песни и альбомы, которые пропали из каталога Яндекс Музыки.','#ff7094']
];
let slide=0;
function select(n){
  slide=(n+3)%3;
  const [title,accent,body,color]=frames[slide];
  $('top').style.setProperty('--accent',color);
  const em=document.createElement('em');em.textContent=accent;
  document.querySelector('h1').replaceChildren(title,document.createElement('br'),em);
  document.querySelector('#message p').textContent=body;
  if(!reduced.matches)$('message').animate([{opacity:.15,transform:'translateY(12px)'},{opacity:1,transform:'none'}],{duration:380});
  $('index').textContent='0'+(slide+1);
  $('more').href=slide===1?'#lyrics':'#library';
  all('.choices button').forEach((b,i)=>b.setAttribute('aria-pressed',i===slide));
  all('.photos img').forEach((b,i)=>b.classList.toggle('on',i===slide));
}
$('more').onclick=()=>mode(slide===2?1:0);
all('.choices button').forEach((b,i)=>b.onclick=()=>select(i));
$('left').onclick=()=>select(slide-1);$('right').onclick=()=>select(slide+1);
let start;
$('top').addEventListener('touchstart',e=>{start=e.touches.length===1?e.touches[0]:null},{passive:true});
$('top').addEventListener('touchend',e=>{
  if(!start)return;
  const end=e.changedTouches[0],x=start.clientX-end.clientX,y=start.clientY-end.clientY;
  if(Math.abs(x)>Math.max(58,Math.abs(y)*1.8))select(slide+Math.sign(x));
  start=null;
},{passive:true});
function menu(open){
  $('burger').setAttribute('aria-expanded',open);
  $('menu').classList.toggle('open',open);
}
$('burger').onclick=()=>menu(!$('menu').classList.contains('open'));
document.addEventListener('click',e=>{if(!e.target.closest('#burger'))menu(false)});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){menu(false);showEq(false)}});
for(let i=0;i<22;i++){
  const spark=document.createElement('i');
  spark.style.cssText='left:'+(32+Math.random()*65)+'%;top:'+(24+Math.random()*55)+'%;animation-delay:-'+Math.random()*7+'s';
  $('sparks').append(spark);
}
// Real demo player backed by the public YMM community library.
const LIB='https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/refs/heads/main/';
const audio=$('audio');
const DEMO_SECONDS=30;
let catalog=[],current=null,history=[],historyPos=-1,shuffle=false,repeat=false,liked=false,markOpen=false,lyricsToken=0;
const escHtml=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function fmt(sec){sec=Math.max(0,Math.floor(sec||0));return Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0')}
function pickCover(id,db){
  const ext=db.covers?.[id];
  if(ext&&/^\.(png|jpe?g|webp)$/i.test(ext))return LIB+'covers/'+id+ext;
  const up=db.uploads?.[id];
  if(up?.albumId){
    const album=db.albums?.[up.albumId];
    if(album?.cover)return LIB+'covers/albums/'+up.albumId+album.cover;
  }
  return 'live.webp';
}
function normalizeTrack(id,meta,db){
  const upload=db.uploads?.[id]||null, renamed=db.renames?.[id];
  const title=renamed||upload?.title||meta.title||id;
  const artist=upload?.artistName||upload?.artist||meta.artist||'Неизвестный исполнитель';
  const audioUrl=LIB+'tracks/'+id;
  const isUpload=id.startsWith('u');
  const cover=pickCover(id,db);
  const changes=isUpload?['Загруженный трек из библиотеки']:['Замена из библиотеки'];
  if(renamed)changes.push('Замена названия');
  if(db.covers?.[id])changes.push('Замена обложки');
  return {id,title,artist,durationMs:Number(upload?.durationMs||meta.durationMs||0),audioUrl,cover,isUpload,explicit:!!upload?.explicit||!!db.trackMetadata?.[id]?.explicit,changes,lyricsUrl:LIB+'lyrics/'+id+'.lrc'};
}
async function loadLibrary(){
  const response=await fetch(LIB+'custom_tracks.json',{cache:'no-cache'});
  if(!response.ok)throw Error('Не удалось загрузить каталог библиотеки');
  const db=await response.json();
  const rows=[];
  for(const [id,meta] of Object.entries(db.tracks||{})){
    if(meta?.enabled===false)continue;
    if(!/^u?\d{1,20}$/.test(id))continue;
    rows.push(normalizeTrack(id,meta,db));
  }
  catalog=rows.filter(t=>t.title&&t.audioUrl);
  mode(0);
  if(!catalog.length)throw Error('В библиотеке пока нет доступных треков');
  return catalog;
}
const yandexCoverCache=new Map();
async function resolveYandexCover(t){
  if(t.cover!=='live.webp')return t.cover;
  if(yandexCoverCache.has(t.id))return yandexCoverCache.get(t.id);
  const norm=s=>String(s||'').toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/[^a-z0-9а-я]+/g,' ').trim();
  const wantedTitle=norm(t.title);
  const requestedArtists=t.artist.split(',').map(x=>norm(x)).filter(Boolean);
  if(!wantedTitle||!requestedArtists.length)return t.cover;
  try{
    // geniURL documents separate artist/song parameters and returns credited artist metadata.
    const q=new URLSearchParams({artist:t.artist.split(',')[0].trim(),song:t.title,threshold:'0.65'});
    const response=await fetch('https://api.sv443.net/geniurl/search?'+q.toString(),{headers:{Accept:'application/json'}});
    if(!response.ok)return t.cover;
    const data=await response.json();
    const results=[...(Array.isArray(data.all)?data.all:[]),...(data.top?[data.top]:[])];
    for(const result of results){
      const meta=result.meta||{};
      const geniusTitle=norm(meta.title||'');
      const titleMatches=geniusTitle===wantedTitle;
      if(!titleMatches)continue;
      const creditedArtists=[
        meta.primaryArtist?.name,
        ...(Array.isArray(meta.featuredArtists)?meta.featuredArtists.map(x=>x?.name):[]),
        ...(Array.isArray(meta.artists)?meta.artists:[]),
        meta.artists,
        meta.fullTitle
      ].map(norm).filter(Boolean);
      // The first credited artist must match; additional library artists may be featured artists.
      const primary=norm(meta.primaryArtist?.name||meta.artists||'');
      const mainArtist=requestedArtists[0];
      const primaryMatches=primary===mainArtist||primary.includes(mainArtist)||mainArtist.includes(primary);
      const allRequestedMatch=requestedArtists.every(name=>creditedArtists.some(credit=>credit.includes(name)||name.includes(credit)));
      if(!primaryMatches&&!allRequestedMatch)continue;
      const image=result.resources?.image||result.resources?.thumbnail||'';
      if(image.startsWith('https://images.genius.com/')){
        yandexCoverCache.set(t.id,image);
        return image;
      }
    }
  }catch(_){}
  return t.cover;
}
function setArtwork(t){
  $('track').textContent=t.title;$('artistName').textContent=t.artist;
  $('artistTitle').textContent=t.artist;$('artistLabel').textContent='ИСПОЛНИТЕЛЬ';
  $('sleeve').src=t.cover;$('playerBg').style.backgroundImage='url("'+t.cover+'")';
  $('artistArt').style.backgroundImage='linear-gradient(0deg,#141414,transparent),url("'+t.cover+'")';
  resolveYandexCover(t).then(url=>{
    if(current!==t||!url)return;
    t.cover=url;$('sleeve').src=url;$('playerBg').style.backgroundImage='url("'+url+'")';
    $('artistArt').style.backgroundImage='linear-gradient(0deg,#141414,transparent),url("'+url+'")';
  });
  $('artistBadge').textContent=t.isUpload?'Загруженный трек из библиотеки':'Замена из библиотеки';
  $('explicitMark').hidden=!t.explicit;
  $('trackMark').hidden=!t.changes.length;
  $('trackMark').setAttribute('aria-label',t.changes.join(' · '));
  $('trackMark').title=t.changes.join(' · ');
  $('trackInfo').hidden=true;$('trackInfo').innerHTML='';
  $('progress').value=0;$('time').textContent='0:00';$('duration').textContent=fmt(Math.min(DEMO_SECONDS,t.durationMs/1000||DEMO_SECONDS));
  $('like').setAttribute('aria-pressed','false');liked=false;
  loadLyrics(t);
  refreshList();
}
function renderTrackInfo(){
  const box=$('trackInfo');
  box.hidden=!box.hidden;
  if(!box.hidden)box.innerHTML='<b>О треке</b>'+current.changes.map(x=>'<div>✳ '+escHtml(x)+'</div>').join('');
}
async function loadLyrics(t){
  const token=++lyricsToken,host=$('lyricLines'),source=$('lyricSource');
  host.textContent='Ищем текст…';source.textContent='LRCLIB';
  const base={track_name:t.title,artist_name:t.artist.split(',')[0].trim()};
  if(t.durationMs>0)base.duration=String(Math.round(t.durationMs/1000));
  let records=[];
  try{
    const q=new URLSearchParams(base);
    const res=await fetch('https://lrclib.net/api/get?'+q.toString());
    if(res.ok){const data=await res.json();if(data.syncedLyrics||data.plainLyrics)records=[data];}
  }catch(_){}
  if(token!==lyricsToken)return;
  if(!records.length){
    const queries=[
      new URLSearchParams({track_name:t.title,artist_name:t.artist.split(',')[0].trim()}),
      new URLSearchParams({q:t.title+' '+t.artist.split(',')[0].trim()})
    ];
    for(const q of queries){
      try{
        const res=await fetch('https://lrclib.net/api/search?'+q.toString());
        if(res.ok){const data=await res.json();if(Array.isArray(data)&&data.length){records=data;break;}}
      }catch(_){}
    }
  }
  if(token!==lyricsToken)return;
  const norm=s=>String(s||'').toLowerCase().replace(/ё/g,'е').replace(/[^a-z0-9а-я]+/g,' ').trim();
  const wantedTitle=norm(t.title),wantedArtist=norm(t.artist.split(',')[0]);
  const exact=records.find(x=>norm(x.trackName||x.name)===wantedTitle&&norm(x.artistName).includes(wantedArtist));
  const result=exact||records.find(x=>norm(x.trackName||x.name)===wantedTitle)||records[0];
  const text=result?.syncedLyrics||result?.plainLyrics||'';
  if(text){renderLyrics(text);source.textContent=result.syncedLyrics?'LRCLIB · синхронизированный текст':'LRCLIB · обычный текст';return;}
  for(const url of [t.lyricsUrl,t.lyricsUrl.replace('.lrc','.txt')]){
    try{const r=await fetch(url);if(r.ok){const text=await r.text();if(token===lyricsToken&&text.trim()){renderLyrics(text);source.textContent='Библиотека YMM';return;}}}catch(_){}
  }
  host.textContent='Текст для этого трека не найден';source.textContent='LRCLIB · библиотека YMM';
}
let lastLyricActive=null;
function renderLyrics(raw){
  lastLyricActive=null;
  const lines=String(raw).split(/\r?\n/).map(line=>{
    const m=line.match(/^\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)$/);
    return m?{time:+m[1]*60+(+m[2])+(m[3]?Number('0.'+m[3]):0),text:m[4]}:{time:null,text:line.replace(/^\[[^\]]+\]/,'')};
  }).filter(x=>x.text.trim());
  $('lyricLines').replaceChildren(...lines.map((l,i)=>{const el=document.createElement('div');el.className='lyric-line';el.textContent=l.text;el.dataset.time=l.time??'';return el;}));
}
let activeMode=0;
function mode(n){
  activeMode=Math.max(0,Math.min(2,Number(n)||0));
  all('.modes button').forEach((b,i)=>b.setAttribute('aria-pressed',String(i===activeMode)));
  all('.tabs button').forEach((b,i)=>b.setAttribute('aria-pressed',String(i===(activeMode===1?1:0))));
  const rows=$('rows');rows.replaceChildren();
  const shown=catalog.filter(t=>activeMode===1?t.isUpload:activeMode===2?!t.isUpload:true).slice(0,8);
  for(const t of shown){
    const row=document.createElement('div');row.className='row';
    const main=document.createElement('button');main.type='button';main.className='row-main';main.dataset.trackId=t.id;
    const img=document.createElement('img');img.src=t.cover;img.alt='';main.append(img);
    const copy=document.createElement('span');copy.textContent=t.title;
    const artist=document.createElement('small');artist.textContent=t.artist;copy.append(artist);main.append(copy);
    main.onclick=()=>playTrack(t,true);
    const badge=document.createElement('span');badge.className='badge';badge.textContent=t.isUpload?'Загружен':'Замена из библиотеки';
    const time=document.createElement('time');time.textContent=fmt(Math.min(DEMO_SECONDS,t.durationMs/1000||DEMO_SECONDS));
    row.append(main,badge,time);rows.append(row);
  }
  if(!shown.length){const empty=document.createElement('p');empty.textContent='В этой категории пока нет треков';rows.append(empty);}
}
all('.modes button').forEach((b,i)=>b.onclick=()=>mode(i));
all('.tabs button').forEach((b,i)=>b.onclick=()=>mode(i===1?1:0));
function refreshList(){
  const playing=!audio.paused;
  $('play').setAttribute('aria-label',playing?'Пауза':'Воспроизвести');
  $('play').innerHTML=playing?'<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>':'<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M7 4v16l13-8z"/></svg>';
  $('listen').innerHTML=playing?'<svg viewBox="0 0 24 24"><path fill="currentColor" d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>Пауза':'<svg><use href="#playicon"/></svg>Слушать';
  $('shuffle').setAttribute('aria-pressed',String(shuffle));$('repeat').setAttribute('aria-pressed',String(repeat));
  $('like').setAttribute('aria-pressed',String(liked));
  for(const row of all('.row'))row.classList.toggle('active',row.querySelector('.row-main')?.dataset.trackId===current?.id);
}
function chooseRandom(){
  if(!catalog.length)return null;
  let pool=catalog.filter(t=>t.id!==current?.id);
  if(!pool.length)pool=catalog;
  return pool[Math.floor(Math.random()*pool.length)];
}
async function playTrack(t,autoplay=true,push=true){
  if(!t)return;
  audio.pause();audio.src=t.audioUrl;audio.currentTime=0;current=t;
  if(push){history=history.slice(0,historyPos+1);history.push(t);historyPos=history.length-1;}
  setArtwork(t);
  if(autoplay){try{await audio.play();}catch(e){$('lyricSource').textContent='Нажми Play, чтобы начать воспроизведение';}}
  refreshList();
}
function nextTrack(){
  if(repeat&&current){audio.currentTime=0;audio.play().catch(()=>{});return;}
  if(shuffle){playTrack(chooseRandom(),true);return;}
  const index=catalog.findIndex(t=>t.id===current?.id);
  playTrack(catalog[(index+1+catalog.length)%catalog.length]||chooseRandom(),true);
}
function prevTrack(){
  if(audio.currentTime>3){audio.currentTime=0;return;}
  if(historyPos>0){historyPos--;playTrack(history[historyPos],true,false);}else playTrack(chooseRandom(),true);
}
$('play').onclick=()=>{if(!current){playTrack(chooseRandom(),true);return;}if(audio.paused)audio.play().catch(()=>{});else audio.pause();};
$('listen').onclick=()=>{if(!current)playTrack(chooseRandom(),true);else $('play').click();};
$('nextSong').onclick=nextTrack;$('prev').onclick=prevTrack;
$('shuffle').onclick=()=>{shuffle=!shuffle;refreshList()};
$('repeat').onclick=()=>{repeat=!repeat;refreshList()};
$('playerMore').onclick=renderTrackInfo;
$('trackMark').onclick=renderTrackInfo;
$('like').onclick=()=>{liked=!liked;refreshList()};
$('lyricsToggle').onclick=()=>$('words').classList.toggle('lyrics-expanded');
$('progress').oninput=()=>{if(Number.isFinite(audio.duration)&&audio.duration>0)audio.currentTime=Math.min(DEMO_SECONDS,audio.duration)*$('progress').value/1000;};
audio.addEventListener('timeupdate',()=>{
  const duration=Math.min(DEMO_SECONDS,audio.duration||DEMO_SECONDS),time=Math.min(DEMO_SECONDS,audio.currentTime);
  $('progress').value=duration?time/duration*1000:0;$('time').textContent=fmt(time);
  const lines=[...$('lyricLines').children],timed=lines.filter(x=>x.dataset.time!=='');
  let active=null;for(const line of timed){if(Number(line.dataset.time)<=time)active=line;}
  if(active!==lastLyricActive){for(const line of lines)line.classList.toggle('active',line===active);if(active)active.scrollIntoView({block:'center',behavior:'smooth'});lastLyricActive=active;}
  if(time>=DEMO_SECONDS&&!audio.paused){if(repeat){audio.currentTime=0;audio.play().catch(()=>{});}else{audio.pause();audio.currentTime=DEMO_SECONDS;}refreshList();}
});
audio.addEventListener('ended',()=>{if(repeat){audio.currentTime=0;audio.play().catch(()=>{});}else nextTrack();});
audio.addEventListener('play',refreshList);audio.addEventListener('pause',refreshList);
audio.addEventListener('error',()=>{$('lyricSource').textContent='Не удалось загрузить аудио. Попробуй следующий трек.';});
async function startDemo(){
  try{await loadLibrary();const first=chooseRandom();await playTrack(first,false);}
  catch(e){$('track').textContent='Не удалось загрузить библиотеку';$('artistName').textContent=e.message||'Ошибка загрузки';$('lyricLines').textContent='Проверь доступ к GitHub.';}
}
startDemo();
const repo='https://github.com/thetunix/ymm/releases/';
fetch('https://api.github.com/repos/thetunix/ymm/releases/latest',{credentials:'omit',cache:'no-store'})
  .then(r=>r.json()).then(data=>{
    if(!/^v[\d.]+$/.test(data.tag_name))return;
    const bundled=$('release').textContent.split(' ').pop();
    if(data.tag_name.slice(1).localeCompare(bundled,'en',{numeric:true})<0)return;
    $('release').textContent='Версия '+data.tag_name.slice(1);
    for(const a of document.querySelectorAll('[data-ext]')){
      const file=data.assets.find(f=>f.name.endsWith(a.dataset.ext));
      if(file?.browser_download_url.startsWith(repo+'download/'))a.href=file.browser_download_url;
    }
    $('status').textContent='YMM Music '+data.tag_name+' · Файлы из GitHub Releases';
  }).catch(()=>{});
