'use strict';
const $=id=>document.getElementById(id);
const all=s=>[...document.querySelectorAll(s)];
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const frames=[
  {title:'Музыка',accent:'без цензуры',body:'Полные версии знакомых песен, тексты по строкам и редкие записи в твоей Яндекс Музыке.',color:'#f5ecea',img:'compare',alt:'Два плеера с треком «рехаб» madk1d. Для сравнения в первом фрагмент полностью скрыт звёздочками, во втором видны слова.'},
  {title:'Тексты',accent:'по строкам',body:'Когда слова есть в общей библиотеке, YMM показывает их в плеере. Строка подсвечивается вместе с вокалом.',color:'#bad5cd',img:'lyrics',alt:'Фрагмент синхронного текста «грустная история» madk1d в плеере YMM.'},
  {title:'Архив',accent:'треков',body:'В библиотеке сообщества есть не только замены, но и отдельные релизы. Вот пять записей, которые можно открыть прямо здесь.',color:'#d7c5d8',img:'list',alt:'Пять треков из библиотеки: 12, Розовое Вино 2, Нагреваю, Хоум видео и мориарти.'}
];
let slide=0;
function select(n){
  slide=(n+frames.length)%frames.length;
  const f=frames[slide],art=$('featureArt');
  $('top').style.setProperty('--accent',f.color);
  const em=document.createElement('em');em.textContent=f.accent;
  document.querySelector('h1').replaceChildren(f.title,document.createElement('br'),em);
  document.querySelector('#message p').textContent=f.body;
  art.dataset.scene=f.img;$('mobileArt').srcset='screen-'+f.img+(f.img==='compare'?'-mobile':'-sm')+'.webp';art.alt=f.alt;art.srcset='screen-'+f.img+'-sm.webp 480w, screen-'+f.img+'.webp 840w';art.src='screen-'+f.img+'.webp';
  if(!reduced.matches){art.animate([{opacity:.78},{opacity:1}],{duration:225});$('message').animate([{opacity:.7,transform:'translateY(5px)'},{opacity:1,transform:'none'}],{duration:235})}
  $('index').textContent=String(slide+1).padStart(2,'0');
  all('.choices button').forEach((b,i)=>b.setAttribute('aria-pressed',String(i===slide)));
}
all('.choices button').forEach((b,i)=>{
  b.onclick=()=>select(i);
  b.onkeydown=e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();select(e.key==='Home'?0:e.key==='End'?2:i+(e.key==='ArrowRight'?1:-1));all('.choices button')[slide].focus()};
});
$('left').onclick=()=>select(slide-1);$('right').onclick=()=>select(slide+1);
const panel=$('featureArt');let start;
panel.addEventListener('touchstart',e=>{start=e.touches.length===1?e.touches[0]:null},{passive:true});
panel.addEventListener('touchcancel',()=>start=null,{passive:true});
panel.addEventListener('touchend',e=>{if(!start)return;const end=e.changedTouches[0],x=start.clientX-end.clientX,y=start.clientY-end.clientY;start=null;if(Math.abs(x)>Math.max(58,Math.abs(y)*1.8))select(slide+Math.sign(x))},{passive:true});
$('expandArt').onclick=()=>{const f=frames[slide];$('artDialogTitle').textContent=f.title+' '+f.accent;$('largeArt').alt=f.alt;$('largeArt').src='screen-'+f.img+(f.img==='compare'&&matchMedia('(max-width:500px)').matches?'-mobile':'')+'.webp';$('artDialog').showModal();$('closeArt').focus()};
$('closeArt').onclick=()=>$('artDialog').close();
$('artDialog').addEventListener('click',e=>{if(e.target!==e.currentTarget)return;const r=e.currentTarget.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.currentTarget.close()});
function menu(open){
  $('burger').setAttribute('aria-expanded',String(open));$('burger').setAttribute('aria-label',open?'Закрыть меню':'Открыть меню');
  $('menu').classList.toggle('open',open);
}
$('burger').onclick=()=>menu(!$('menu').classList.contains('open'));
document.addEventListener('click',e=>{if(!e.target.closest('#burger'))menu(false)});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){if($('menu').classList.contains('open'))$('burger').focus();menu(false);showQueue(false);$('trackInfo').hidden=true}});
// Real demo player backed by the public YMM community library.
const LIB='https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/refs/heads/main/';
const audio=$('audio');

let catalog=[],current=null,db={},snapshot={},shuffle=false,repeat=false,lyricsToken=0,activeMode=0;
const played=[],likes=new Set(),placeholder='fallback.png';
const icon=id=>'<svg aria-hidden="true"><use href="#'+id+'"/></svg>';
function fmt(s){s=Number.isFinite(s)?Math.floor(s):0;return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')}
function clean(v){if(typeof v!=='string')return '';
  v=v.trim().replace(/\s*\[muzfo\.net\]/i,'');
  if(/[À-ÿ]{3}/.test(v)&&!/[^\x00-\xff]/.test(v))v=new TextDecoder('windows-1251').decode(Uint8Array.from(v,x=>x.charCodeAt(0)));
  return /^muzclub\.net$/i.test(v)?'':v}
function norm(v){return clean(v).toLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\d]+/gu,' ').trim()}
async function get(url,ms=4500,plain=false){
  const c=new AbortController(),timer=setTimeout(()=>c.abort(),ms);
  try{
    const r=await fetch(url,{credentials:'omit',signal:c.signal,referrerPolicy:'no-referrer'});
    if(r.ok)return await (plain?r.text():r.json());
  }catch{}finally{clearTimeout(timer)}
}
function yCover(uri){
  const src=clean(uri).replace(/^(https?:)?\/\//,'').replace('%%','600x600');
  if(/^avatars\.yandex\.(net|ru)\/[a-zA-Z0-9_./-]+$/.test(src))return 'https://'+src;
}
function customCover(id,ext,album=false){
  if(!/^[au]?\d{1,20}$/.test(id)||!/^\.(webp|png|jpe?g)$/i.test(ext))return;
  const version=album?db.albumCoverVersions?.[id]:db.coverVersions?.[id];
  return LIB+'covers/'+(album?'albums/':'')+id+ext+(Number.isSafeInteger(version)?'?v='+version:'');
}
function merge(t,y={}){
  const id=t.id,up=db.uploads?.[id]||{},raw=db.tracks[id],edit=db.trackMetadata?.[id]||{};
  const artists=[edit.artists,up.artists,y.artists,raw.artists].find(a=>Array.isArray(a)&&a.length)||[];
  const by=artists.map(a=>clean(db.artistRenames?.[a.id])||clean(a.name)||clean(a)).filter(Boolean);
  const fromFile=clean(raw.artist);
  t.artist=by.join(', ')||clean(up.artistName)||clean(up.artist)||(/[,]| feat\. /i.test(fromFile)?fromFile:'')||clean(y.artist)||fromFile||'Неизвестный исполнитель';
  t.title=clean(db.renames?.[id])||clean(up.title)||clean(y.title)||clean(raw.title)||id;
  t.explicit=edit.explicit??up.explicit??y.explicit??(y.contentWarning==='explicit'||!!raw.explicit);
  t.durationMs=Number(up.durationMs||raw.durationMs||y.durationMs)||0;
  const album=up.albumId||y.albums?.[0]?.id||raw.albumId||Object.keys(db.albums||{}).find(a=>db.albums[a].trackIds?.includes(id));
  const own=customCover(id,db.covers?.[id]),parent=customCover(album,db.albumCovers?.[album]||db.albums?.[album]?.cover,true);
  const local=y.embedded?'covers/'+id+'.webp':null, pick=featuredById.get(id);
  t.covers=[...new Set([own,parent,local,pick?.cover,yCover(y.coverUri),yCover(y.albums?.[0]?.coverUri),yCover(raw.coverUri),raw.albumArt,/^https:\/\/(?:[\w.-]+\.mzstatic\.com|[\w.-]+\.dzcdn\.net|api\.deezer\.com)\/[\w./%-]+$/.test(y.fallback)?y.fallback:null].filter(Boolean))];
  t.cover=t.covers[0]||placeholder;
  t.changes=[t.isUpload?'Загруженный трек':'Аудиозамена из библиотеки'];
  if(db.renames?.[id])t.changes.push('Замена названия');
  if(edit.artists?.length||artists.some(a=>db.artistRenames?.[a.id]))t.changes.push('Замена исполнителя');
  if(own||db.albumCovers?.[album])t.changes.push('Замена обложки');
  return t;
}
async function yandex(t){
  if(t.isUpload||t.external&&t.cover!==placeholder)return;
  if(snapshot[t.id]?.id)return snapshot[t.id];
  const base='https://api.music.yandex.net/';
  const res=await get(base+'tracks/'+t.id,2800);
  const match=items=>[].concat(items||[]).find(x=>String(x?.id)===t.id);
  const direct=match(res?.result);
  if(direct)return direct;
  if(!res&&snapshot[t.id]?.embedded)return;
  const raw=db.tracks[t.id];
  const data=await get(base+'search?type=track&nocorrect=true&text='+encodeURIComponent((raw.artist||'')+' '+(raw.title||t.title)),3000);
  return match(data?.result?.tracks?.results);
}
async function backup(t){
  if(t.artist==='Неизвестный исполнитель')return;
  const by=t.artist.split(',')[0].trim();
  const data=await get('https://itunes.apple.com/search?entity=song&limit=12&term='+encodeURIComponent(by+' '+t.title));
  for(const item of data?.results||[]){
    if(norm(item.trackName)!==norm(t.title)||!item.artistName.split(/,| & | feat\. /i).some(s=>norm(s)===norm(by)))continue;
    if(/^https:\/\/[a-z0-9.-]+\.mzstatic\.com\/[a-z0-9_./%-]+$/i.test(item.artworkUrl100))return item.artworkUrl100.replace('100x100bb','600x600bb');
  }
  const q=new URLSearchParams({artist:by,song:t.title});
  const data2=await get('https://api.sv443.net/geniurl/search?'+q);
  for(const v of [data2?.top,...(Array.isArray(data2?.all)?data2.all:[])]){
    if(!v?.meta||norm(v.meta.title)!==norm(t.title)||norm(v.meta.primaryArtist?.name)!==norm(by))continue;
    const url=v.resources?.image||v.resources?.thumbnail;
    if(/^https:\/\/images\.genius\.com\/[\w./%-]+$/.test(url))return url;
  }
}
function canShow(url){
  return new Promise(resolve=>{
    const img=new Image(),timer=setTimeout(()=>resolve(false),7000);
    img.referrerPolicy='no-referrer';
    img.onload=img.onerror=()=>{clearTimeout(timer);resolve(img.naturalWidth>0)};
    img.src=url;
  });
}
function hydrate(t){
  return t.pending??=(async()=>{
    const y=await yandex(t);
    if(y)merge(t,{...snapshot[t.id],...y});
    paint(t);
    for(const url of t.covers){
      if(await canShow(url)){t.cover=url;paint(t);return}
    }
    const fallback=await backup(t).catch(()=>null);
    t.cover=fallback&&await canShow(fallback)?fallback:placeholder;
    paint(t);
  })();
}
function paint(t){
  for(const b of all('[data-track-id="'+t.id+'"]')){
    const i=b.querySelector('img');
    if(i&&i.getAttribute('src')!==t.cover)i.src=t.cover;
    b.querySelector('b').textContent=t.title===t.id?'Без названия':t.title;
    b.querySelector('small').textContent=t.artist;
    b.closest('.row').querySelector('time').textContent=t.actual||t.durationMs?fmt(t.actual||t.durationMs/1000):'—';
  }
  if(current!==t)return;
  $('track').textContent=t.title===t.id?'Без названия':t.title;$('artistName').textContent=t.artist;
  $('artistTitle').textContent=t.artist;$('artistLabel').textContent='ИСПОЛНИТЕЛЬ';
  if($('sleeve').getAttribute('src')!==t.cover)$('sleeve').src=t.cover;
  $('playerBg').style.backgroundImage='url("'+t.cover+'")';
  $('artistArt').style.backgroundImage='linear-gradient(0deg,#141414,transparent),url("'+t.cover+'")';
  $('artistBadge').textContent=t.changes[0];$('explicitMark').hidden=!t.explicit;
  $('trackMark').setAttribute('aria-label',t.changes.join(' · '));$('trackMark').hidden=false;
  $('duration').textContent=fmt(t.actual||t.durationMs/1000);
}
$('sleeve').onerror=()=>{if($('sleeve').getAttribute('src')!==placeholder)$('sleeve').src=placeholder};
function renderTrackInfo(){
  if(!current)return;
  const box=$('trackInfo');box.hidden=!box.hidden;
  box.replaceChildren(...[current.title===current.id?'Без названия':current.title,...current.changes].map((s,i)=>{const d=document.createElement(i?'div':'b');d.textContent=s;return d}));
}
const byId=new Map();
const featuredById=new Map(YMM_FEATURES.map(t=>[t.id,t]));
let pendingPick=null,libraryState='loading';
function openFeatured(id){
  const t=byId.get(id);
  if(t){selectQueue();playTrack(t,false);return}
  pendingPick=id;
  $('playError').textContent=libraryState==='loading'?'Загружаем выбранный трек…':libraryState==='error'?'Библиотека недоступна. Можно обновить её выше.':'Этой записи сейчас нет в доступных источниках.';
}
for(const t of YMM_FEATURES){
  const a=document.createElement('a');a.className='pick';a.href='#player';a.setAttribute('aria-label','Открыть «'+t.title+'» в плеере');
  a.innerHTML='<span class="pick-art"><img alt="" width="304" height="304" loading="lazy">'+icon('headphones')+'</span><b></b><small></small>';
  a.querySelector('img').src=t.cover;a.querySelector('b').textContent=t.title;a.querySelector('small').textContent=t.artist;
  a.onclick=e=>{if(!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey)openFeatured(t.id)};$('picks').append(a);
}

async function loadLibrary(){
  const [custom,cache,legacy,primary,dir,oldDir]=await Promise.all([
    get(CUSTOM_LIST_URL+'?v='+Math.floor(Date.now()/30000),12000),get('metadata.json?v=wide1',5000),
    get(LEGACY_LIST_URL,12000),get(V2_LIST_URL,12000),get(V2_LIST_URL.replace('list_v2.json','README.md'),12000,true),
    get(LEGACY_LIST_URL.replace('list.json','README.md'),12000,true)
  ]);
  const v2=primary||await get(LIB+'list_v2.json',6000);
  snapshot=cache||{};
  $('partial').textContent='';
  if(!custom?.tracks&&!legacy?.tracks&&!v2?.sources)throw Error('Проверь доступ к GitHub');
  if(!primary||!legacy||!custom||!dir)$('partial').textContent='Часть источников недоступна. Показываем загруженные записи.';
  db=combine(custom,legacy,v2,dir,oldDir);
  byId.clear();
  catalog=Object.entries(db.tracks).map(([id,t])=>{
    const item=merge({id,isUpload:id.startsWith('u')||t.extra,external:t.source!=='custom',audioUrl:t.url},snapshot[id]);
    byId.set(id,item);
    return item;
  });
  catalog.sort((a,b)=>Number(!a.artist||a.title===a.id)-Number(!b.artist||b.title===b.id)||a.artist.localeCompare(b.artist,'ru'));
  if(!catalog.length)throw Error('Нет доступных треков');
  mode(0);
}

let lastLyricActive=null,manualUntil=0;
async function loadLyrics(t,token){
  const host=$('lyricLines'),source=$('lyricSource');
  const paths=[LIB+'lyrics/'+t.id+'.lrc',LIB+'lyrics/'+t.id+'.txt'];
  if(db.tracks[t.id].synced)paths.unshift(V2_LIST_URL.replace('list_v2.json','lyrics/'+t.id+'.lrc'));
  for(const url of paths){
    const text=await get(url,3000,true);
    if(token!==lyricsToken)return;
    if(text?.trim()){renderLyrics(text);source.textContent='Библиотека YMM';return}
  }
  const artist=t.artist.split(',')[0].trim();
  const base={track_name:t.title,artist_name:artist};
  for(const method of ['get','search']){
    const params=new URLSearchParams(base);
    if(method==='get'&&t.durationMs)params.set('duration',Math.round(t.durationMs/1000));
    const data=await get('https://lrclib.net/api/'+method+'?'+params);
    if(token!==lyricsToken)return;
    const matches=[].concat(data||[]).filter(x=>norm(x.trackName||x.name)===norm(t.title)&&
      x.artistName?.split(/,| & | feat\. /i).some(s=>norm(s)===norm(artist))&&
      (!x.duration||!t.durationMs||Math.abs(x.duration-t.durationMs/1000)<15));
    const found=matches.find(x=>x.syncedLyrics)||matches.find(x=>x.plainLyrics);
    if(found){renderLyrics(found.syncedLyrics||found.plainLyrics);source.textContent='LRCLIB';return}
  }
  host.textContent='Текст для этого трека не найден';source.textContent='';
}
function renderLyrics(raw){
  const rows=[];
  for(const line of raw.split(/\r?\n/)){
    const tags=[...line.matchAll(/\[(\d+):(\d\d)(?:[.:](\d+))?\]/g)];
    const text=line.replace(/^(?:\[[^\]]+\]\s*)+/,'').trim();
    if(!text)continue;
    if(!tags.length)rows.push({text,time:null});
    for(const [,m,s,f] of tags)rows.push({text,time:+m*60+(+s)+Number('0.'+(f||0))});
  }
  const host=$('lyricLines');
  const timed=rows.filter(x=>x.time!==null).sort((a,b)=>a.time-b.time);
  host.classList.toggle('synced',!!timed.length);
  host.replaceChildren(...(timed.length?timed:rows).map(({time,text})=>{
    const el=document.createElement(time===null?'div':'button');
    el.className='lyric-line';el.textContent=text;
    if(time!==null){
      el.dataset.time=time;
      el.onclick=()=>{manualUntil=0;audio.currentTime=time;syncLyrics(true)};
    }
    return el;
  }));
  host.scrollTop=0;manualUntil=0;lastLyricActive=null;syncLyrics(true);
}
const lyricBox=$('lyricLines');
for(const event of ['touchmove','wheel','pointerdown'])lyricBox.addEventListener(event,()=>manualUntil=Date.now()+3200,{passive:true});
function syncLyrics(force=false){
  if($('words').hidden||!lyricBox.classList.contains('synced'))return;
  let active=lyricBox.firstElementChild;
  for(const line of lyricBox.children){if(+line.dataset.time>audio.currentTime)break;active=line}
  if(!active||Date.now()<manualUntil)return;
  if(force||active!==lastLyricActive){
    lastLyricActive?.classList.remove('active');active.classList.add('active');
    lastLyricActive=active;
    lyricBox.scrollTo({top:active.offsetTop+(active.offsetHeight-lyricBox.clientHeight)/2,behavior:force||reduced.matches?'instant':'smooth'});
  }
}
new ResizeObserver(()=>syncLyrics(true)).observe(lyricBox);
const observer=new IntersectionObserver(events=>events.forEach(e=>{
  if(!e.isIntersecting)return;
  observer.unobserve(e.target);
  const t=byId.get(e.target.dataset.trackId);
  if(t)hydrate(t);
}));
function rowFor(t,queue=false){
  const row=document.createElement('div');row.className='row';
  row.innerHTML='<button class="row-main"><img loading="lazy" referrerpolicy="no-referrer" alt=""><span><b></b><small></small></span></button><time></time>';
  const main=row.firstChild;main.dataset.trackId=t.id;
  const img=main.firstChild;
  img.onerror=()=>{if(img.getAttribute('src')!==placeholder)img.src=placeholder};img.src=t.cover;
  main.querySelector('b').textContent=t.title===t.id?'Без названия':t.title;main.querySelector('small').textContent=t.artist;
  row.lastChild.textContent=t.actual||t.durationMs?fmt(t.actual||t.durationMs/1000):'—';
  main.onclick=()=>{if(!queue)selectQueue();if(current===t)$('play').click();else playTrack(t);if(queue)showQueue(false)};
  if(!queue){
    const like=document.createElement('button');like.dataset.like=t.id;like.setAttribute('aria-label','Нравится');
    like.onclick=()=>likeTrack(t);row.append(like);
  }
  observer.observe(main);
  return row;
}
let shown=[],queue=[];
function draw(host,items,force=false){
  const first=Math.max(0,Math.floor(host.scrollTop/64)-5);
  const end=Math.min(items.length,first+Math.ceil(host.clientHeight/64)+11);
  if(!force&&host.dataset.range===first+'-'+end)return;
  host.dataset.range=first+'-'+end;
  host.querySelectorAll('.row-main').forEach(b=>observer.unobserve(b));
  const pad=count=>{const el=document.createElement('div');el.style.height=count*64+'px';return el};
  host.replaceChildren(pad(first),...items.slice(first,end).map(t=>rowFor(t,host.id==='queueList')),pad(items.length-end));
  if(!items.length){const p=document.createElement('p');p.textContent=host.id==='rows'?'Ничего не найдено. Попробуй другое название или ID.':'В очереди пока нет треков.';host.append(p)}
  refreshList();
}
function filter(){
  const words=norm($('searchBox').value).split(' ').filter(Boolean);
  shown=catalog.filter(t=>{
    if(activeMode===1&&!t.isUpload||activeMode===2&&t.isUpload)return false;
    if(!words.length)return true;
    const value=norm(t.title+' '+t.artist+' '+t.id);
    return words.every(w=>value.includes(w));
  });
  const n=shown.length;
  $('amount').textContent=n.toLocaleString('ru-RU')+' '+({one:'трек',few:'трека',many:'треков'}[new Intl.PluralRules('ru').select(n)]||'треков');
  $('rows').scrollTop=0;draw($('rows'),shown,true);
}
$('searchBox').oninput=filter;
$('rows').onscroll=()=>draw($('rows'),shown);
$('queueList').onscroll=()=>draw($('queueList'),queue);
function mode(n){
  activeMode=n;
  all('.modes button').forEach((b,i)=>b.setAttribute('aria-pressed',i===n));
  all('.tabs button').forEach((b,i)=>b.setAttribute('aria-pressed',i===n));
  $('searchBox').value='';filter();
}
all('.modes button').forEach((b,i)=>b.onclick=()=>mode(i));
all('.tabs button').forEach((b,i)=>b.onclick=()=>mode(i));
function showQueue(open){
  const hadFocus=$('queue').contains(document.activeElement);
  $('queue').hidden=!open;$('openQueue').setAttribute('aria-expanded',open);
  if(open){
    const host=$('queueList');host.scrollTop=0;draw(host,queue,true);
    host.scrollTop=Math.max(0,queue.indexOf(current)*64-64);draw(host,queue,true);
    $('closeQueue').focus();
  }else if(hadFocus)$('openQueue').focus();
}
$('openQueue').onclick=()=>showQueue(true);$('closeQueue').onclick=()=>showQueue(false);
function likeTrack(t){
  if(!t)return;
  if(likes.has(t.id))likes.delete(t.id);else likes.add(t.id);
  refreshList();
}
function refreshList(){
  const playing=!audio.paused;
  $('play').setAttribute('aria-label',playing?'Пауза':'Воспроизвести');
  $('play').innerHTML=icon(playing?'pause_m':'play_m');
  $('listen').innerHTML=icon(playing?'pause_m':'play_m')+(playing?'Пауза':'Слушать');
  $('shuffle').setAttribute('aria-pressed',shuffle);$('repeat').setAttribute('aria-pressed',repeat);
  for(const b of all('[data-like],#like')){
    const yes=likes.has(b.dataset.like||current?.id);
    if(b.getAttribute('aria-pressed')!==String(yes)||!b.childElementCount)b.innerHTML=icon(yes?'liked_m':'like_m');
    b.setAttribute('aria-pressed',yes);
  }
  for(const row of all('.row'))row.classList.toggle('active',row.firstChild.dataset.trackId===current?.id);
  $('player').classList.toggle('playing',playing);
}
function selectQueue(){queue=shown.length?shown:catalog}
function chooseRandom(){
  const pool=queue.filter(t=>t!==current);
  return pool[Math.floor(Math.random()*pool.length)]||queue[0];
}
function startAudio(){
  $('playError').textContent='';
  audio.play().catch(e=>{if(e.name!=='AbortError')$('playError').textContent='Не удалось начать воспроизведение. Нажми ▶ ещё раз.'});
}
function playTrack(t,autoplay=true,push=true){
  if(!t)return;
  if(!queue.includes(t))queue=catalog;
  if(push&&current&&current!==t){played.push(current);if(played.length>150)played.shift()}
  audio.pause();current=t;audio.src=t.audioUrl;
  $('playError').textContent='';$('progress').value=0;$('progress').style.setProperty('--p','0%');$('time').textContent='0:00';
  $('trackInfo').hidden=true;
  const token=++lyricsToken;
  lyricBox.classList.remove('synced');lyricBox.textContent='Ищем текст…';$('lyricSource').textContent='';
  paint(t);refreshList();
  if(autoplay)startAudio();
  Promise.race([hydrate(t),new Promise(resolve=>setTimeout(resolve,3000))]).then(()=>{if(lyricsToken===token)loadLyrics(t,token)});
}
function nextTrack(){
  playTrack(shuffle?chooseRandom():queue[(queue.indexOf(current)+1)%queue.length]);
}
$('prev').onclick=()=>{
  if(audio.currentTime>3){audio.currentTime=0;return}
  playTrack(played.pop()||queue[(queue.indexOf(current)-1+queue.length)%queue.length],true,false);
};
$('play').onclick=()=>{if(!current)playTrack(chooseRandom());else if(audio.paused)startAudio();else audio.pause()};
$('listen').onclick=()=>{if(!shown.length)return;selectQueue();if(!queue.includes(current))playTrack(queue[0]);else $('play').click()};
$('nextSong').onclick=nextTrack;
$('shuffle').onclick=()=>{shuffle=!shuffle;refreshList()};
$('repeat').onclick=()=>{repeat=!repeat;refreshList()};
$('playerMore').onclick=$('trackMark').onclick=renderTrackInfo;
$('like').onclick=()=>likeTrack(current);
$('lyricsToggle').onclick=()=>{
  $('words').hidden=!$('words').hidden;
  $('lyricsToggle').setAttribute('aria-pressed',!$('words').hidden);
  $('player').classList.toggle('cover-only',$('words').hidden);
  syncLyrics(true);
};
function duration(){return Number.isFinite(audio.duration)&&audio.duration>0?audio.duration:(current?.durationMs||0)/1000}
function updateTime(){
  const dur=duration(),time=audio.currentTime||0;
  $('progress').value=dur?1000*time/dur:0;
  $('progress').style.setProperty('--p',$('progress').value/10+'%');
  $('time').textContent=fmt(time);$('duration').textContent=fmt(dur);
  $('progress').setAttribute('aria-valuetext',fmt(time)+' из '+fmt(dur));
  syncLyrics();
}
$('progress').oninput=()=>{if(duration()){audio.currentTime=duration()*$('progress').value/1000;updateTime()}};
audio.addEventListener('durationchange',()=>{
  if(current&&Number.isFinite(audio.duration)&&audio.duration>0){current.actual=audio.duration;paint(current);updateTime()}
});
audio.addEventListener('timeupdate',updateTime);
audio.addEventListener('ended',()=>{if(repeat){audio.currentTime=0;startAudio()}else nextTrack()});
audio.addEventListener('play',refreshList);audio.addEventListener('pause',refreshList);
audio.addEventListener('error',()=>{$('playError').textContent='Не удалось загрузить аудио. Попробуй следующий трек.'});
async function bootLibrary(){
  libraryState='loading';$('retryLibrary').hidden=true;$('amount').textContent='Загрузка…';$('rows').setAttribute('aria-busy','true');
  try{
    await loadLibrary();libraryState='ready';selectQueue();
    const requested=pendingPick;pendingPick=null;
    const initial=byId.get(requested)||byId.get('119890654')||catalog.find(t=>t.cover!==placeholder&&t.durationMs>55000)||catalog[0];
    playTrack(initial,false);
    if(requested&&!byId.has(requested))$('playError').textContent='Этой записи сейчас нет в доступных источниках.';
    $('retryLibrary').hidden=!$('partial').textContent;
  }catch{
    libraryState='error';$('track').textContent='Библиотека недоступна';$('artistName').textContent='Проверь соединение и попробуй ещё раз.';
    $('artistTitle').textContent='Не удалось загрузить каталог';$('artistLabel').textContent='БИБЛИОТЕКА YMM';
    $('amount').textContent='Нет данных';$('partial').textContent='Не удалось получить каталог с GitHub.';$('retryLibrary').hidden=false;
    lyricBox.textContent='Для плеера нужен доступ к источникам библиотеки.';
  }finally{$('rows').removeAttribute('aria-busy')}
}
$('retryLibrary').onclick=()=>{if(libraryState!=='loading')bootLibrary()};
bootLibrary();
const repo='https://github.com/thetunix/ymm/releases/';
fetch('https://api.github.com/repos/thetunix/ymm/releases/latest',{credentials:'omit',cache:'no-store'})
  .then(r=>r.ok?r.json():null).then(data=>{
    if(!/^v[\d.]+$/.test(data?.tag_name)||!Array.isArray(data.assets))return;
    if(data.tag_name.slice(1).localeCompare('0.9.21','en',{numeric:true})<0)return;
    $('release').textContent='Версия '+data.tag_name.slice(1);
    for(const a of document.querySelectorAll('[data-ext]')){
      const file=data.assets.find(f=>f.name?.toLowerCase().endsWith(a.dataset.ext));
      if(file?.browser_download_url?.startsWith(repo+'download/'))a.href=file.browser_download_url;
      else{a.href=repo+'tag/'+data.tag_name;a.querySelector('small').textContent='Посмотреть файлы релиза'}
    }
    $('status').textContent='YMM Music '+data.tag_name+' · Файлы из GitHub Releases';
  }).catch(()=>{});
