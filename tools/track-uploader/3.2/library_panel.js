/* YMM Track Uploader 3.2: a new album references music; it does not acquire third-party audio. */
'use strict';
let forkCache=null, catalogIndex=YMMLibIndex.combine({},null), indexCacheWrites=Promise.resolve();
const foundArtists=new Map(), verifiedTrackArtists=new Map(), FORK_KEY='ymm.uploader.v32.library-index';
const hexSha=v=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v);
function validIndexCache(v){return v?.schema===1&&v.repo===REPO&&v.branch===BRANCH&&hexSha(v.tree)&&hexSha(v.blob)&&Number.isSafeInteger(v.readAt)&&YMMLibIndex.valid(v.data);}
function indexOwner(c,source=forkCache?.data){
 catalogIndex=YMMLibIndex.combine(c,source);
 // In legacy replacement records the author can be an unbound display string. Accept credits only
 // from the official original track with the exact catalog ID, never by guessing a name/name ID.
 for(const [key,list] of verifiedTrackArtists){const tr=catalogIndex.tracks.get(key);if(!tr||tr.source!=='ym')continue;
  tr.artistIds=[...new Set([...tr.artistIds,...list.map(a=>a.id)])];
  for(const a of list)if(!catalogIndex.artists.has(a.id))catalogIndex.artists.set(a.id,{...a,aliases:[a.name],sources:['ym']});
 }
 artists=new Map(catalogIndex.artists);
 for(const [id,a] of foundArtists)if(!artists.has(id))artists.set(id,a);
}
function artistExact(name){
 const q=YMMLibIndex.norm(name);if(!q)return null;
 const matches=[...artists.values()].filter(a=>[a.name,...(a.aliases||[])].some(n=>YMMLibIndex.norm(n)===q));
 return matches.length===1?matches[0]:null;
}
function rememberSearchArtist(name,id){id=String(id);if(!YMMLibIndex.num(id)||!name)return;
 const a={name:String(name).trim().slice(0,160),id,aliases:[]};foundArtists.set(id,a);if(!artists.has(id))artists.set(id,a);}
function persistFork(v){
 forkCache=v;const body=JSON.stringify(v);
 try{localStorage.setItem(FORK_KEY,body);}catch(_){}
 if(isHelper)indexCacheWrites=indexCacheWrites.catch(()=>{}).then(async()=>{
  const r=await fetch('/api/library-index',{method:'POST',headers:{'Content-Type':'application/json'},body,signal:AbortSignal.timeout(3000)});
  if(!r.ok)throw Error('cache');
 }).catch(()=>{});
}
async function restoreFork(){
 let local,file;try{local=JSON.parse(localStorage.getItem(FORK_KEY)||'null');}catch(_){}
 if(isHelper)try{const r=await fetch('/api/library-index',{cache:'no-store',signal:AbortSignal.timeout(1500)});if(r.ok)file=await r.json();}catch(_){}
 if(forkCache)return;const best=[file,local].filter(validIndexCache).sort((a,b)=>b.readAt-a.readAt)[0];if(!best)return;
 forkCache=best;indexOwner(knownSnapshot?.catalog||{});renderOptions();if($('artistAlbumDialog').open)aaSearch();
}
const forkInFlight=new Map();
async function fetchFork(s,token){
 if(!hexSha(s.tree))throw Error('GitHub не вернул дерево корня каталога.');
 const data=await request('/git/trees/'+s.tree,'GET',undefined,token);
 const entry=data.tree?.find(x=>x.path==='list_v2.json'&&x.type==='blob');
 if(!entry||!hexSha(entry.sha))throw Error('В текущей версии GitHub не найден полный каталог list_v2.json.');
 let f=forkCache?.blob===entry.sha?forkCache.data:null;
 if(!f){if(entry.size>6*1024*1024)throw Error('Индекс библиотеки слишком большой.');
  const raw=await request('/git/blobs/'+entry.sha,'GET',undefined,token);
  if(raw.encoding!=='base64'||typeof raw.content!=='string'||raw.content.length>9*1024*1024)throw Error('GitHub не вернул метаданные библиотеки.');
  f=YMMLibIndex.fork(JSON.parse(decodeBase64(raw.content)));if(!YMMLibIndex.valid(f))throw Error('Неожиданный формат метаданных библиотеки.');
 }
 const v={schema:1,repo:REPO,branch:BRANCH,tree:s.tree,blob:entry.sha,readAt:Date.now(),data:f};persistFork(v);return v;
}
async function loadFullCatalog({s,token,strict=false}={}){
 token=token??$('token').value.trim();let offline=false,problem='',pinned;
 try{
  s=s||await snapshot(token,true);
  if(forkCache?.tree===s.tree){pinned=forkCache;}else{
   const key=s.tree;let p=forkInFlight.get(key);
   if(!p){p=fetchFork(s,token);forkInFlight.set(key,p);}
   try{pinned=await p;}finally{if(forkInFlight.get(key)===p)forkInFlight.delete(key);}
  }
 }catch(e){if(strict||!forkCache||(!s&&!knownSnapshot))throw e;offline=true;problem=e.message;s=s||knownSnapshot;}
 indexOwner(s.catalog,pinned?.data||forkCache?.data);renderOptions();const idx=catalogIndex;
 $('aaCatalogHint').textContent=(offline?'Из кэша, GitHub не подтверждён':'Библиотека актуальна')+' · '+idx.artists.size+' исполнителей · '+idx.tracks.size+' треков.';
 $('aaCatalogHint').title=problem;return idx;
}
const aa={artists:[],rows:[],aid:'',receipt:null,done:false,pending:false};
function aaStatus(t,err=false){$('aaStatus').textContent=t;$('aaStatus').style.color=err?'var(--red)':'';}
function aaButton(label,action,cl='btn',aria=''){
 const b=document.createElement('button');b.type='button';b.className=cl;b.textContent=label;if(aria)b.setAttribute('aria-label',aria);b.onclick=action;return b;}
async function aaOfficial(key){
 if(busy||aa.done)return;
 try{
  if(!isHelper)throw Error('Для сверки с Яндекс Музыкой открой загрузчик через START.bat.');
  const track=catalogIndex.tracks.get(key);if(!track||track.source!=='ym'||!YMMLibIndex.num(key)||YMMLibIndex.virtual(key))throw Error('Исходного трека больше нет в каталоге.');
  const token=$('aaYmToken').value.trim()||$('artistOAuth').value.trim()||$('ymToken').value.trim();
  if(!token){$('aaIdHelp').open=true;$('aaYmToken').focus();throw Error('Введи OAuth Яндекс Музыки, чтобы подтвердить ID по оригинальному треку.');}
  aaStatus('Проверяем авторов оригинального трека '+key+'…');
  const r=await fetch('/api/ym-search',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'track',id:key,query:'',token}),signal:AbortSignal.timeout(30000)});
  const data=await r.json();if(!r.ok)throw Error(data.error||'Яндекс Музыка не ответила.');
  const row=Array.isArray(data.items)?data.items.find(x=>String(x?.id).split(':')[0]===key):null,list=YMMLibIndex.uniqArtists(row?.artists);
  if(!list.length)throw Error('У оригинального трека нет подтверждённых ID исполнителей. Ничего не добавлено.');
  verifiedTrackArtists.set(key,list);indexOwner(knownSnapshot?.catalog||{});renderOptions();aaSearch();
  // Show verified names even if the spelling in an old local tag was incorrect.
  const listEl=$('aaArtistHits');for(const a of list){if(aa.artists.includes(a.id)||Array.from(listEl.querySelectorAll('button')).some(b=>b.dataset.artist===a.id))continue;
   const b=aaButton(a.name+' · ID '+a.id+' · из оригинала',()=>{if(aa.artists.length>=30)return aaStatus('Допустимо до 30 исполнителей.',true);aa.artists.push(a.id);$('aaArtist').value='';aaSearch();aaStatus('');},'search-item','Добавить исполнителя '+a.name+' · '+a.id);b.dataset.artist=a.id;listEl.append(b);}
  aaStatus('Яндекс подтвердил авторов «'+track.title+'»: '+list.map(a=>a.name).join(', ')+'. Выбери нужного исполнителя.');
 }catch(e){aaStatus(e.message,true);}
}
function aaSearch(){
 if(!document.getElementById('aaArtistHits'))return;
 const ah=$('aaArtistHits'),th=$('aaTrackHits'),chips=$('aaArtists');ah.replaceChildren();th.replaceChildren();chips.replaceChildren();
 const q=$('aaArtist').value.trim();for(const a of YMMLibIndex.findArtists(catalogIndex,q)){
  if(aa.artists.includes(a.id))continue;
  const b=aaButton(a.name+' · ID '+a.id,()=>{if(aa.artists.length>=30){aaStatus('В альбоме можно указать до 30 исполнителей.',true);return;}aa.artists.push(a.id);$('aaArtist').value='';aaSearch();aaStatus('');},'search-item','Добавить исполнителя '+a.name+' · '+a.id);
  b.dataset.artist=a.id;ah.append(b);
 }
 const candidates=q.length>=2?[...catalogIndex.tracks.values()].filter(t=>t.source==='ym'&&!t.artistIds.length&&t.artistText&&
  (t.id===q||YMMLibIndex.norm(t.artistText).includes(YMMLibIndex.norm(q)))).slice(0,6):[];
 const old=$('aaOfficialCredits');old.replaceChildren();$('aaIdHelp').hidden=!candidates.length;
 for(const t of candidates){const b=aaButton('Сверить авторов: '+t.title+' · '+t.id,()=>aaOfficial(t.id),'search-item');b.dataset.official=t.id;old.append(b);}
 if(q&&!ah.children.length){const p=document.createElement('span');p.className='aa-note';p.textContent=candidates.length?'Есть старые записи с таким именем, но без ID. Ниже можно проверить авторов оригинала.':'Новых совпадений нет. Можно искать по ID.';ah.append(p);}
 for(const id of aa.artists){const a=catalogIndex.artists.get(id);const b=aaButton((a?.name||id)+' ×',()=>{aa.artists=aa.artists.filter(x=>x!==id);aaSearch();},'btn','Убрать исполнителя '+(a?.name||id)+' · '+id);chips.append(b);}
 const tq=$('aaQuery').value.trim(), restrict=$('aaOnly').checked&&aa.artists.length>0;
 const tracks=restrict?[...new Map(aa.artists.flatMap(id=>YMMLibIndex.findTracks(catalogIndex,tq,id,35)).map(t=>[t.id,t])).values()].slice(0,35):YMMLibIndex.findTracks(catalogIndex,tq,'',35);
 for(const t of tracks){
  const author=YMMLibIndex.trackArtists(catalogIndex,t), b=aaButton(t.title+(author?' · '+author:'')+' · '+t.id,()=>aaAddRef(t.id),'search-item','Добавить трек '+t.title+' · '+t.id);
  b.dataset.track=t.id;b.disabled=aa.done||aa.rows.some(x=>x.id===t.id);th.append(b);
 }
 if(tq&&!th.children.length){const span=document.createElement('span');span.className='aa-note';span.textContent='Нет совпадений. Для известного ID или ссылки нажми «Добавить по ID».';th.append(span);}
}
function aaAddRef(value){if(aa.done||busy)return;try{
 const id=YMMLibIndex.refKey(value,catalogIndex);
 if(aa.rows.some(r=>r.id===id))throw Error('Этот трек уже есть в треклисте.');
 aa.rows.push({id,disc:aa.rows.at(-1)?.disc||1});$('aaQuery').value='';aaDraw();aaStatus('');
 }catch(e){aaStatus(e.message,true);}}
function aaDraw(){
 const list=$('aaList');list.replaceChildren();aa.rows.sort((a,b)=>a.disc-b.disc);
 const counters=new Map();
 for(const [i,r] of aa.rows.entries()){
  const line=document.createElement('div');line.className='aa-track';if(r.id)line.dataset.id=r.id;
  const n=(counters.get(r.disc)||0)+1;counters.set(r.disc,n);
  const title=r.file?r.title:catalogIndex.tracks.get(r.id)?.title||('Трек Яндекс Музыки '+r.id);
  if(r.file){const e=document.createElement('input');e.type='text';e.className='aa-track-title';e.maxLength=320;e.value=title;e.setAttribute('aria-label','Название локального MP3 '+r.file.name);e.oninput=()=>{r.title=e.value;};line.append(e);}
  else{const name=document.createElement('span');name.textContent=n+'. '+title;name.title=r.id;line.append(name);}
  const d=document.createElement('input');d.type='number';d.min='1';d.max='99999';d.className='aa-disc';d.title='Номер диска';d.setAttribute('aria-label','Диск: '+title);d.value=String(r.disc);
  d.onchange=()=>{try{r.disc=YMMOrder.positive(d.value,1);aaDraw();}catch(e){aaStatus(e.message,true);d.value=r.disc;}};line.append(d);
  for(const [step,char] of [[-1,'↑'],[1,'↓']]){
   const b=aaButton(char,()=>{if(!aa.rows[i+step]||aa.rows[i+step].disc!==r.disc)return;[aa.rows[i+step],aa.rows[i]]=[r,aa.rows[i+step]];aaDraw();},'btn',(step<0?'Выше: ':'Ниже: ')+title);
   b.disabled=!aa.rows[i+step]||aa.rows[i+step].disc!==r.disc||aa.done;line.append(b);
  }
  line.append(aaButton('×',()=>{aa.rows=aa.rows.filter(x=>x!==r);aaDraw();},'btn','Убрать из треклиста: '+title));list.append(line);
 }
 $('aaRightsBox').hidden=!aa.rows.some(r=>r.file)&&!$('aaCover').files[0];aaSearch();
 if(aa.done){for(const e of $('aaForm').querySelectorAll('input,select,button'))if(!['aaClose','aaOpenManage','aaMoreMp3'].includes(e.id))e.disabled=true;}
}
async function aaRefresh(){
 $('aaCatalogHint').textContent='Читаем две части библиотеки…';
 try{await loadFullCatalog();aaDraw();}catch(e){$('aaCatalogHint').textContent='Не удалось обновить библиотеку: '+e.message;aaSearch();}
}
function aaReset(){
 $('aaForm').reset();Object.assign(aa,{artists:[],rows:[],aid:'',receipt:null,done:false,pending:false});
 for(const e of $('aaForm').querySelectorAll('input,button,select'))e.disabled=false;
 $('aaOpenManage').hidden=$('aaMoreMp3').hidden=true;$('aaSave').hidden=false;aaStatus('');aaDraw();
}
function aaOpen(){
 if(busy)return;if(aa.done)aaReset();$('aaToken').value=$('token').value;$('artistAlbumDialog').showModal();aaDraw();aaRefresh();
}
function aaFinished(id,s,existing=false){
 aa.done=true;aa.aid=id;adoptSnapshot(s);$('aaSave').hidden=true;$('aaOpenManage').hidden=$('aaMoreMp3').hidden=false;
 aaStatus((existing?'Уже сохранено, дубликат не создан.':'Альбом создан.')+' '+s.catalog.albums[id].title+' · '+id+' · треков: '+s.catalog.albums[id].trackIds.length+'.');
}
async function aaSave(ev){
 ev.preventDefault();if(busy||aa.done||aa.pending)return;let token,title,date,files,coverFile;
 try{
  if(!$('token').value.trim()){$('aaAuth').open=true;$('aaToken').focus();throw Error('Для публикации введи токен GitHub. Для поиска он не нужен.');}
  token=getToken();title=$('aaTitle').value.trim();if(!title||title.length>320)throw Error('Укажи название альбома (до 320 символов).');
  if(!aa.artists.length)throw Error('Выбери исполнителя из результатов поиска.');
  date=$('aaDate').value;if(date&&!(/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date))&&new Date(date).toISOString().startsWith(date)))throw Error('Проверь дату релиза.');
  files=aa.rows.filter(r=>r.file);coverFile=$('aaCover').files[0];
  if((files.length||coverFile)&&!$('aaRights').checked)throw Error('Подтверди право на публикацию локальных файлов.');
  if(files.some(r=>!r.title.trim()))throw Error('Укажи название каждого локального трека.');
  if(files.reduce((n,r)=>n+r.file.size,0)>128*1024*1024)throw Error('Локальные MP3 за одну публикацию не должны превышать 128 МБ. Остальные можно добавить позже.');
  if(!confirm('Создать «'+title+'» в открытом репозитории YMM? Исполнители: '+aa.artists.map(id=>catalogIndex.artists.get(id)?.name||id).join(', ')+'. Ссылок: '+(aa.rows.length-files.length)+', своих MP3: '+files.length+'.'))return;
 }catch(e){aaStatus(e.message,true);return;}
 aa.pending=true;$('aaForm').inert=true;setBusy(true);let step='before';
 try{
  aaStatus('Сверяем актуальные ID исполнителей и треков с GitHub…');const s=await snapshot(token,false),c=s.catalog,idx=await loadFullCatalog({s,token,strict:true});
  if(aa.aid&&c.albums[aa.aid]){
   if(aa.receipt===JSON.stringify(c.albums[aa.aid])){aaFinished(aa.aid,s,true);return;}
   throw Error('Этот ID уже занят другой записью. Ничего не перезаписано. Закрой и открой новый черновик.');
  }
  const ars=aa.artists.map(id=>{const a=idx.artists.get(id);if(!a)throw Error('Исполнителя '+id+' больше нет в актуальном каталоге. Удали его из выбора.');return {id:a.id,name:a.name};});
  const names=ars.map(a=>a.name).join(', '), refRows=aa.rows.filter(r=>!r.file);for(const r of refRows)YMMLibIndex.refKey(r.id,idx);
  const matching=Object.entries(c.albums).find(([,a])=>YMMLibIndex.norm(a.title)===YMMLibIndex.norm(title)&&
    (a.artists||[]).map(x=>String(x.id)).sort().join(',')===ars.map(x=>x.id).sort().join(',')&&(a.releaseDate||'')===date&&String(a.type||'album')===$('aaType').value);
  if(matching)throw Error('Такой альбом уже есть ('+matching[0]+'). Для добавления песен выбери его в разделе управления.');
  for(const r of files){const dup=duplicate(c,r.title.trim(),ars);if(dup)throw Error('Уже есть загрузка «'+r.title+'» ('+dup[0]+'). Добавь её из библиотеки вместо повторной публикации MP3.');
   if(!r.durationMs)r.durationMs=await inspectMp3(r.file);}
  const ext=coverFile?await inspectImage(coverFile):'';let aid=aa.aid||newAlbumId(c);
  if(idx.albumIds.has(aid))throw Error('ID альбома занят. Ничего не записано.');aa.aid=aid;
  const metadata={title,artists:ars,type:$('aaType').value,explicit:$('aaExplicit').checked,...(date?{releaseDate:date}:{}),...(ext?{cover:ext}:{}),trackIds:[]};
  c.albums[aid]=metadata;const entries=[],ordered=[],newIds=new Set(),titles=new Set();
  for(const r of aa.rows){
   const disc=YMMOrder.positive(r.disc,1);if(!r.file){ordered.push({id:r.id,disc});continue;}
   const name=r.title.trim(),key=YMMLibIndex.norm(name);if(titles.has(key))throw Error('Повторяющееся название своих файлов: '+name);titles.add(key);
   const id=r.localId||newID(c);if(newIds.has(id)||idx.tracks.has(id)||c.tracks[id]||c.uploads[id]||c.renames[id]||c.covers[id])throw Error('ID загрузки уже занят. Ничего не перезаписано.');newIds.add(id);r.localId=id;
   c.tracks[id]={title:name,artist:names,durationMs:r.durationMs,enabled:true};
   c.uploads[id]={title:name,artistName:names,durationMs:r.durationMs,artists:ars.map(a=>({...a})),explicit:metadata.explicit,album:title,albumId:aid};
   c.renames[id]=name;ordered.push({id,disc});
  }
  YMMOrder.store(c,aid,ordered);aa.receipt=JSON.stringify(c.albums[aid]);
  const upload=async(path,file)=>{aaStatus('Отправка своего файла: '+file.name+'…');const b=await request('/git/blobs','POST',{encoding:'base64',content:await encodeFile(file)},token);return {path,mode:'100644',type:'blob',sha:b.sha};};
  for(const r of files)entries.push(await upload('tracks/'+r.localId,r.file));
  if(coverFile)entries.push(await upload('covers/albums/'+aid+ext,coverFile));
  aaStatus('Сохраняем новый альбом в custom_tracks.json…');const blob=await request('/git/blobs','POST',{encoding:'utf-8',content:JSON.stringify(c,null,2)+'\n'},token);
  entries.push({path:'custom_tracks.json',mode:'100644',type:'blob',sha:blob.sha});const tree=await request('/git/trees','POST',{base_tree:s.tree,tree:entries},token);
  const commit=await request('/git/commits','POST',{message:'Создать альбом: '+names+' — '+title+' ('+aid+')',tree:tree.sha,parents:[s.sha]},token);
  step='ref';await request('/git/refs/heads/'+BRANCH,'PATCH',{sha:commit.sha,force:false},token);
  aaFinished(aid,{sha:commit.sha,tree:tree.sha,catalog:c});await Promise.all([cacheWrites,indexCacheWrites]);
 }catch(e){if(e.status===409||e.status===422)aaStatus('GitHub отклонил изменение: проверь права и обнови библиотеку. Чужие изменения не перезаписаны. '+e.message,true);
  else aaStatus(e.message+(step==='ref'?' Повтор проверит, был ли альбом уже принят.':''),true);
 }finally{aa.pending=false;$('aaForm').inert=false;setBusy(false);aaDraw();}
}
document.addEventListener('DOMContentLoaded',()=>{
 $('aaToken').oninput=()=>{$('token').value=$('aaToken').value;$('token').dispatchEvent(new Event('input'));};
 $('openArtistAlbum').onclick=aaOpen;$('aaClose').onclick=()=>$('artistAlbumDialog').close();$('artistAlbumDialog').oncancel=e=>{if(aa.pending)e.preventDefault();};
 $('aaRefresh').onclick=aaRefresh;$('aaArtist').oninput=$('aaQuery').oninput=$('aaOnly').onchange=aaSearch;$('aaCover').onchange=aaDraw;
 $('aaAddLink').onclick=()=>aaAddRef($('aaQuery').value);$('aaForm').onsubmit=aaSave;
 $('aaAudio').onchange=evt=>{try{
   const proposed=Array.from(evt.target.files);for(const f of proposed){if(!/\.mp3$/i.test(f.name)||f.size<=0||f.size>50*1024*1024)throw Error('Нужны непустые MP3 не больше 50 МБ каждый.');}
   for(const file of proposed){if(aa.rows.some(r=>r.file&&r.file.name===file.name&&r.file.size===file.size&&r.file.lastModified===file.lastModified))continue;
    aa.rows.push({file,title:file.name.replace(/\.mp3$/i,'').slice(0,320),disc:aa.rows.at(-1)?.disc||1});}aaDraw();aaStatus('');
  }catch(e){aaStatus(e.message,true);}finally{evt.target.value='';}};
 $('aaOpenManage').onclick=()=>{const id=aa.aid;$('artistAlbumDialog').close();$('refAlbum').value=id;syncOrderSlots();openOrder(id);};
 $('aaMoreMp3').onclick=()=>{const id=aa.aid,a=knownSnapshot?.catalog?.albums?.[id];if(!a)return;$('artistAlbumDialog').close();
  if(managing)showManagement(false);if(mode!=='new')setMode('new');if(mode!=='new')return;$('albumMode').value='custom';updateAlbumUI();$('customAlbums').value=id;selectAlbum(a,id);$('audioDrop')?.scrollIntoView({block:'center'});};
 restoreFork();
});
