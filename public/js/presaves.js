/* Account-scoped UI for official pre-saves. No media requests, background writes or local likes. */
(function(){
  'use strict';
  let scope;
  const valid=id=>/^[1-9]\d{0,19}$/.test(String(id||''));
  function state(){
    const uid=String(typeof me!=='undefined' && me?.uid || '');
    if(!scope || scope.uid!==uid){
      if(scope)for(const el of document.querySelectorAll('[data-presave-owner]')){if(el.dataset.presaveOwner!==uid)el.hidden=true;}
      scope={uid,albums:new Map(),chosen:new Map(),busy:new Set(),rev:0,reading:null};
    }
    return scope;
  }
  function remember(a){
    if(!a?.upcoming||!valid(a.id))return null;
    const s=state(),id=String(a.id),old=s.albums.get(id);
    // A later official list can be sparse. Never borrow artwork/title from a different release or account.
    const item={...a,id,available:false,upcoming:true};
    if(old)for(const k of ['title','cover','releaseDate','artistId']){
      if((item[k]==null||item[k]==='')&&old[k])item[k]=old[k];
    }
    s.albums.set(id,item);
    if(!s.chosen.has(id)&&typeof a.presaved==='boolean')s.chosen.set(id,a.presaved);
    return item;
  }
  function locked(id){return state().albums.get(String(id));}
  function dateLabel(iso){
    const unknown='Дата выхода пока не объявлена';
    if(typeof iso!=='string')return unknown;
    const match=/^(\d{4}-\d{2}-\d{2})(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/i.exec(iso);
    if(!match)return unknown;
    // YYYY-MM-DD is already a civil date. A zoned timestamp is an instant: a midnight
    // release in the Russian Yandex catalog may arrive as 21:00Z on the preceding day.
    const civil=new Date(match[1]+'T12:00:00Z');
    if(!Number.isFinite(+civil)||civil.toISOString().slice(0,10)!==match[1])return unknown;
    const day=match[2]?new Date(iso):civil;
    if(!Number.isFinite(+day))return unknown;
    const parts=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',year:'numeric',timeZone:match[2]?'Europe/Moscow':'UTC'}).formatToParts(day);
    const part=k=>parts.find(p=>p.type===k).value;
    return 'выйдет '+part('day')+' '+part('month')+' '+part('year');
  }
  function button(s,id){
    const value=s.chosen.get(id),busy=s.busy.has(id);
    return {selected:value,busy,
      label:value===true?'Отменить пресейв':value===false?'Сохранить релиз при выходе':'Проверить, сохранён ли релиз'};
  }
  let catalogMountQueued=false;
  function scanCatalogSoon(){if(catalogMountQueued)return;catalogMountQueued=true;queueMicrotask(()=>{catalogMountQueued=false; mountCatalog();});}
  function heart(selected){return '<span aria-hidden="true">'+svg(selected===true?'heartf':'heart')+'</span>';}
  function artwork(src){
    const placeholder='<span class="ymm-presave-placeholder" role="img" aria-label="Обложка пока недоступна"'+(src?' hidden':'')+'></span>';
    return (src?'<img loading="lazy" decoding="async" alt="" src="'+esc(src)+'" onerror="this.hidden=true;this.nextElementSibling.hidden=false">':'')+placeholder;
  }
  function lockMark(){
    return '<span class="ymm-presave-lock" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M7.5 10V7.5a4.5 4.5 0 0 1 9 0V10" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"/><rect x="4.3" y="9.4" width="15.4" height="12" rx="3.1" fill="currentColor"/><path d="M12 14.2v2.6" fill="none" stroke="#424247" stroke-width="1.8" stroke-linecap="round"/></svg></span>';
  }
  function card(a){
    const item=remember(a);if(!item)return '';scanCatalogSoon();
    const s=state(),id=item.id,b=button(s,id);
    return '<article class="ymm-presave-card" data-presave-card="'+id+'" data-presave-owner="'+esc(s.uid)+'">'+
      '<h2 class="ymm-presave-heading">Предстоящий релиз</h2><div class="ymm-presave-line">'+
      '<div class="ymm-presave-visual"><div class="ymm-presave-art" data-presave-cover="'+esc(item.cover||'')+'">'+artwork(item.cover)+'</div>'+lockMark()+'</div><div class="ymm-presave-info">'+
      '<div class="ymm-presave-title"><strong>'+esc(item.title||'Название пока не указано')+'</strong>'+explicitMarkup(item)+'</div>'+
      '<span class="ymm-presave-date">'+esc(dateLabel(item.releaseDate))+'</span></div>'+
      '<button type="button" class="ymm-presave-action" data-presave-action title="'+b.label+'" aria-label="'+b.label+'" aria-busy="'+b.busy+'"'+
      (typeof b.selected==='boolean'?' aria-pressed="'+b.selected+'"':'')+(b.busy?' disabled':'')+'>'+heart(b.selected)+'</button></div></article>';
  }
  // Match a published desktop release: same heading, square art, typography and metadata.
  // This is intentionally not an album link: the only control inside is the official pre-save.
  function desktopCard(a){
    const item=remember(a);if(!item)return '';
    const s=state(),id=item.id,b=button(s,id),meta=dateLabel(item.releaseDate);
    return '<h2 class="sh artist-release-heading" data-presave-owner="'+esc(s.uid)+'">Предстоящий релиз</h2>'+
      '<article class="art-release ymm-presave-desktop" data-presave-card="'+id+'" data-presave-owner="'+esc(s.uid)+'">'+
      '<div class="art-release-art"><div class="ymm-presave-art" data-presave-cover="'+esc(item.cover||'')+'">'+artwork(item.cover)+'</div>'+lockMark()+
      '<button type="button" class="ymm-presave-action ymm-presave-desktop-action" data-presave-action title="'+b.label+'" aria-label="'+b.label+'" aria-busy="'+b.busy+'"'+
      (typeof b.selected==='boolean'?' aria-pressed="'+b.selected+'"':'')+(b.busy?' disabled':'')+'>'+heart(b.selected)+'</button></div>'+
      '<div class="art-release-copy"><div class="art-release-title ymm-presave-title"><strong>'+esc(item.title||'Название пока не указано')+'</strong>'+explicitMarkup(item)+'</div>'+
      (item.artist?'<span class="art-release-artist">'+esc(item.artist)+'</span>':'')+'<span class="art-release-meta"><span class="ymm-presave-date">'+esc(meta)+'</span>'+
      (item.type?' · '+esc(albumKindLabel(item)):'')+'</span></div></article>';
  }
  // The collection is an album rail, not the artist page's compact announcement.
  // Keep the square .card-art geometry and text hierarchy of neighboring albums.
  function upcomingAlbumCard(a){
    const item=remember(a);if(!item)return '';
    const s=state(),id=item.id,b=button(s,id),name=item.title||'Название пока не указано';
    return '<article class="card album-card dc-upcoming-album" data-presave-card="'+id+'" data-presave-owner="'+esc(s.uid)+'">'+
      '<div class="card-art"><div class="ymm-presave-art" data-presave-cover="'+esc(item.cover||'')+'">'+artwork(item.cover)+'</div>'+lockMark()+
      '<button type="button" class="ymm-presave-action dc-upcoming-heart" data-presave-action title="'+b.label+'" aria-label="'+b.label+'" aria-busy="'+b.busy+'"'+
      (typeof b.selected==='boolean'?' aria-pressed="'+b.selected+'"':'')+(b.busy?' disabled':'')+'>'+heart(b.selected)+'</button></div>'+
      '<b class="album-card-title ymm-presave-title"><strong class="card-name" title="'+esc(name)+'">'+esc(name)+'</strong>'+explicitMarkup(item)+'</b>'+
      (item.artist?'<span class="card-sub">'+esc(item.artist)+'</span>':'')+
      '<span class="card-sub ymm-presave-date">'+esc(dateLabel(item.releaseDate))+'</span></article>';
  }
  function paint(){
    const s=state();
    for(const node of document.querySelectorAll('[data-presave-card]')){
      if(node.dataset.presaveOwner!==s.uid){node.hidden=true;continue;}
      const b=button(s,node.dataset.presaveCard),el=node.querySelector('[data-presave-action]');
      if(!el)continue;
      const item=s.albums.get(node.dataset.presaveCard);
      if(item){
        const art=node.querySelector('[data-presave-cover]'),title=node.querySelector('.ymm-presave-title strong'),date=node.querySelector('.ymm-presave-date');
        if(art&&art.dataset.presaveCover!==(item.cover||'')){art.dataset.presaveCover=item.cover||'';art.innerHTML=artwork(item.cover);}
        if(title){const name=item.title||'Название пока не указано';if(title.textContent!==name)title.textContent=name;}
        if(date){const label=dateLabel(item.releaseDate);if(date.textContent!==label)date.textContent=label;}
      }
      el.disabled=b.busy;el.title=b.label;el.setAttribute('aria-label',b.label);el.setAttribute('aria-busy',String(b.busy));
      if(el.getAttribute('aria-pressed')!==(typeof b.selected==='boolean'?String(b.selected):null)){
        const icon=el.querySelector('span[aria-hidden]');if(icon)icon.innerHTML=svg(b.selected===true?'heartf':'heart');
      }
      if(typeof b.selected==='boolean')el.setAttribute('aria-pressed',String(b.selected));else el.removeAttribute('aria-pressed');
    }
  }
  async function list(){
    const s=state();if(!valid(s.uid))throw Error('Для пресейва войдите в Яндекс Музыку.');
    const rev=s.rev;
    if(s.reading?.rev===rev)return s.reading.promise;
    const request={rev};s.reading=request;
    request.promise=(async()=>{
      const data=await jgetTimed('/api/presaves?account='+s.uid,10000,true);
      if(state()!==s||s.rev!==rev||s.busy.size)return null;
      if(data?.ok!==true||!Array.isArray(data.upcoming)||!Array.isArray(data.released))throw Error('Яндекс не подтвердил список пресейвов.');
      const ids=new Set();
      for(const a of data.upcoming)if(remember(a))ids.add(String(a.id));
      for(const id of s.albums.keys())s.chosen.set(id,ids.has(id));
      for(const a of data.released){
        if(!a||!valid(a.id))continue;
        // The published list establishes publication, not listening rights. A released
        // album can open its catalog page even when playback is restricted or unknown.
        s.albums.delete(String(a.id));s.chosen.delete(String(a.id));
      }
      paint();return data;
    })().finally(()=>{if(s.reading===request)s.reading=null;});
    return request.promise;
  }
  async function click(e){
    const el=e.target.closest?.('[data-presave-action]');if(!el)return;
    const node=el.closest('[data-presave-card]'),s=state(),id=node?.dataset.presaveCard;
    if(!node || !valid(id) || !valid(s.uid) || node.dataset.presaveOwner!==s.uid || s.busy.has(id)||!s.albums.has(id))return;
    if(!s.chosen.has(id)){
      try{await list();}catch(err){if(state()===s&&node.isConnected)toast(err.message);}
      return;
    }
    const selected=!s.chosen.get(id);s.busy.add(id);s.rev++;paint();
    try{
      const data=await jaction('/api/presaves?id='+id+'&account='+s.uid,selected?'POST':'DELETE',{});
      if(state()!==s)return;
      if(data?.id!==id||data.presaved!==selected)throw Error('Яндекс не подтвердил изменение пресейва.');
      s.chosen.set(id,selected);
      toast(selected?'Релиз появится в коллекции после выхода':'Пресейв отменён');
    }catch(err){
      if(state()===s)toast(err.message==='401'?'Проверьте авторизацию в Яндекс Музыке.':err.message||'Не удалось изменить пресейв.');
    }finally{
      s.busy.delete(id);s.rev++;
      if(state()===s){paint();document.dispatchEvent(new Event('ymm-presaves-changed'));}
    }
  }
  // Run only for this mounted, visible page. Returning to the app refreshes immediately.
  function watch(el,tick,s=state(),listenToChange=false){
    let inFlight=false,queued=false,stopped=false;
    const run=async()=>{
      if(stopped||!el.isConnected||document.hidden||state()!==s)return;
      if(inFlight){queued=true;return;}inFlight=true;
      try{await tick(()=>!stopped&&el.isConnected&&state()===s);}catch(_){}finally{inFlight=false;if(queued){queued=false;queueMicrotask(run);}}
    };
    const timer=setInterval(run,60000);
    window.addEventListener('focus',run);document.addEventListener('visibilitychange',run);
    if(listenToChange)document.addEventListener('ymm-presaves-changed',run);
    const stop=()=>{stopped=true;clearInterval(timer);window.removeEventListener('focus',run);document.removeEventListener('visibilitychange',run);document.removeEventListener('ymm-presaves-changed',run);};
    watchTrackPage(el,stop,'presaves');return {run,stop};
  }
  function artist(el,id,info,fallback){
    const s=state();let current=info.upcomingAlbum;
    if(!el||!current||!valid(id))return false;
    const render=el.classList.contains('art-release-col')?desktopCard:card;
    el.hidden=false;el.innerHTML=render(current);
    if(!s.chosen.has(String(current.id))||(!current.title||!current.cover)&&current.presaved===true)list().catch(()=>{});
    const watcher=watch(el,async active=>{
      const rev=s.rev;
      const data=await jgetTimed('/api/artist?id='+encodeURIComponent(id),10000,true);
      if(!active()||s.rev!==rev||s.busy.size||!data?.ok||!data.info)return;
      const next=data.info.upcomingAlbum;
      if(next){
        if(typeof next.presaved==='boolean')s.chosen.set(String(next.id),next.presaved);
        current=next;el.innerHTML=render(next);return;
      }
      const old=String(current.id);
      let actual=(data.info.albums||[]).find(a=>String(a?.id)===old&&!a.upcoming&&a.available===true);
      if(!actual){try{actual=(await list())?.released.find(a=>String(a?.id)===old&&a.available===true);}catch(_){}}
      if(!active()||s.rev!==rev||s.busy.size)return;
      if(actual){
        s.albums.delete(old);s.chosen.delete(old);watcher.stop();clearApiReadCache();
        fallback([actual]);return;
      }
      // A removed/postponed announcement is not proof of publication. Other known regular albums can still be shown.
      const regular=(data.info.albums||[]).filter(a=>a&&!a.upcoming&&String(a.id)!==old);
      if(regular.length)fallback(regular);else {el.hidden=false;el.textContent='Яндекс больше не показывает этот анонс. Проверим доступность ещё раз.';}
    },s);
    return true;
  }
  // Search results and a pending deep link have no artist/saved shelf watcher of their own.
  // Subscribe only while their visible DOM node exists. Coalesce one brief-info read per artist.
  const catalogReads=new Map();
  function mountCatalog(){
    for(const node of document.querySelectorAll('#content [data-presave-card]')){
      if(node._presaveWatching||node.closest('#artRelease,.desktop-collection'))continue;
      const s=state(),id=node.dataset.presaveCard,a=locked(id);if(!a||s.uid!==node.dataset.presaveOwner)continue;
      const artistId=String(a.artistId||'');node._presaveWatching=true;
      const w=watch(node,async active=>{
        const rev=s.rev;let released;
        if(valid(artistId)){
          const key=s.uid+':'+artistId;let read=catalogReads.get(key);
          if(!read){read=jgetTimed('/api/artist?id='+artistId,10000,true).finally(()=>{if(catalogReads.get(key)===read)catalogReads.delete(key);});catalogReads.set(key,read);}
          const info=(await read)?.info;if(!active()||s.rev!==rev||s.busy.size)return;
          if(String(info?.upcomingAlbum?.id)===id){remember(info.upcomingAlbum);if(typeof info.upcomingAlbum.presaved==='boolean')s.chosen.set(id,info.upcomingAlbum.presaved);paint();return;}
          released=info?.albums?.find(x=>String(x?.id)===id&&x.available===true&&!x.upcoming);
        }
        if(!released)released=(await list())?.released.find(x=>String(x?.id)===id&&x.available===true);
        if(!active()||s.rev!==rev||s.busy.size||!released)return;
        s.albums.delete(id);s.chosen.delete(id);w.stop();clearApiReadCache();
        if(location.hash==='#album/'+id){renderAlbum(id);return;}
        const container=document.createElement('template');container.innerHTML=albumCard(released);node.replaceWith(container.content);
      },s);
    }
  }
  // The actual collection entry point. The two sources arrive independently: a
  // failed pre-save read must never erase favorites, or vice versa.
  async function collection(el,loadFavorites){
    const s=state();el.dataset.presaveOwner=s.uid;
    let favorites,ledger,error='',future=false,previous=null;
    el.innerHTML='<div class="dc-tabs"><button type="button" aria-pressed="true">Альбомы</button><button type="button" aria-pressed="false">Будущие релизы</button></div><div class="row dc-album-row" data-album-rail></div><p class="ymm-presave-error" role="status" hidden></p>';
    const [bar,row,status]=el.children;
    function current(){return el.isConnected&&state()===s;}
    function draw(reset=false){
      if(!current())return;
      // IDs, not titles or calendar dates, unify a favorite with a past pre-save.
      // Source ordering is kept; a sparse released entry cannot erase favorite metadata.
      const published=new Map((ledger?.released||[]).map(a=>[String(a.id),a]));
      const announced=new Map((ledger?.upcoming||[]).map(a=>[String(a.id),a]));
      const all=new Map((favorites||[]).filter(a=>a?.id&&a.type!=='podcast').map(a=>[String(a.id),a]));
      for(const [id,a] of published)if(a.type!=='podcast'&&!all.has(id))all.set(id,a);
      const ordinary=[],pending=new Map();
      for(const [id,a] of all){
        const pub=published.get(id);
        const scheduled=announced.get(id)||(!pub&&(a.upcoming?a:locked(id)));
        if(!pub&&(scheduled||valid(id)&&a.available!==true&&calendarDay(a.releaseDate)>localDay())){
          pending.set(id,scheduled||{...a,upcoming:true,available:false});continue;
        }
        let item=a;
        if(pub){
          item={...pub,...a,upcoming:false};
          for(const k of ['cover','title','artist','artistId','type','version'])if(!item[k]&&pub[k])item[k]=pub[k];
          if(!item.artistList?.length&&pub.artistList?.length)item.artistList=pub.artistList;
          item.explicit=!!(a.explicit||pub.explicit);
          item.available=pub.available??(!a.upcoming?a.available:undefined);
        }
        ordinary.push({item,showPlay:item.available!==false&&(!pub||item.available===true)});
      }
      for(const [id,a] of announced)if(a.type!=='podcast'&&!published.has(id))pending.set(id,a);
      const loading='<div class="spin" aria-label="Загрузка"></div>';
      const html=future?
        [...pending.values()].map(upcomingAlbumCard).join('')||(ledger?'Пока нет предстоящих релизов в пресейвах.':error?'':loading):
        ordinary.map(({item,showPlay})=>albumCard(item,[item.artist,item.type==='single'?'Сингл':''],'',showPlay)).join('')||
          (favorites===undefined?loading:favorites===null?'Не удалось загрузить альбомы':'Пока нет любимых альбомов');
      if(html!==previous||reset){
        const left=reset?0:row.scrollLeft;row.innerHTML=html;row.scrollLeft=left;paintIcons(row);previous=html;
      }
      status.hidden=!(future&&error);
      if(!status.hidden&&status.dataset.message!==error){
        status.dataset.message=error;status.textContent=error+' ';
        const retry=document.createElement('button');retry.type='button';retry.textContent='Повторить';retry.onclick=watcher.run;status.append(retry);
      }
    }
    [...bar.children].forEach((btn,i)=>btn.onclick=()=>{
      if(future===!!i)return;future=!!i;
      for(const tab of bar.children)tab.setAttribute('aria-pressed',String(tab===btn));
      draw(true);
    });
    const watcher=watch(el,async active=>{
      try{
        const data=await list();if(!active()||!data)return;
        ledger=data;error='';
      }catch(err){
        if(!active())return;
        error='Не удалось обновить пресейвы. '+(err.message==='401'?'Проверьте авторизацию.':err.message||'');
      }
      draw();
    },s,true);
    draw();watcher.run();
    try{favorites=await loadFavorites();}catch(_){favorites=null;}
    draw();
  }
  window.addEventListener('focus',()=>{if(scope)paint();});
  document.addEventListener('click',click);
  window.ymmPresaves={card,desktopCard,locked,artist,collection,dateLabel};
})();
