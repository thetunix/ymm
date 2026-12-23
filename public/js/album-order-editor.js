/* Native modal for personal album edits. Reordering works with mouse, touch or keyboard. */
(function(root){
  'use strict';
  root.ymmEditAlbumOrder=function(options){
    const {album,rows,initial,candidates,lookup,commit}=options,api=root.ymmAlbumOrder;
    if(document.getElementById('albumOrderDialog'))return;
    const d=document.createElement('dialog');d.className='album-order-dialog';d.id='albumOrderDialog';d.setAttribute('aria-labelledby','albumOrderTitle');
    d.innerHTML='<header><div><small>Порядок треков</small><h2 id="albumOrderTitle"></h2></div><button type="button" class="ao-close" aria-label="Закрыть">×</button></header>'+
      '<p class="ao-note">Изменения видны только вашему аккаунту на этом устройстве. Общий альбом не изменится.</p>'+
      '<label>Добавить в альбом<input class="ao-query" type="search" placeholder="Найти трек в библиотеке или Яндекс Музыке" autocomplete="off"></label>'+
      '<div class="ao-add"><select class="ao-candidate" aria-label="Трек для добавления"></select><label>На место<input class="ao-place" type="number" min="1" inputmode="numeric"></label><button class="ao-insert" type="button">Вставить</button></div>'+
      '<p class="ao-hint">Перетащите строку или используйте стрелки. Строку можно также переместить сразу на нужный номер.</p>'+
      '<ol class="ao-list" aria-label="Треки альбома"></ol><div class="ao-jump"><span class="ao-selected"></span><label>На место<input class="ao-to" type="number" min="1" inputmode="numeric"></label><button class="ao-move" type="button">Переместить</button></div>'+
      '<p class="ao-status" role="status" aria-live="polite"></p><footer><button type="button" class="ao-cancel">Отмена</button><button type="button" class="ao-save">Сохранить</button></footer>';
    const get=s=>d.querySelector(s),list=get('.ao-list'),search=get('.ao-query'),select=get('.ao-candidate'),place=get('.ao-place'),jump=get('.ao-to'),status=get('.ao-status');
    get('h2').textContent=album.title||'Альбом';
    const draft=[...rows],extras=new Map((initial.added||[]).map(t=>[String(t.id),t])),source=new Map();let selected=0,drag='',generation=0,timer,busy=false;
    const label=t=>(t.title||String(t.id))+(t.artist?' · '+t.artist:'');
    function record(values){for(const t of values||[]){if(t?.id!=null&&api.clean(t))source.set(String(t.id),t);}}
    function choices(){
      const text=search.value.trim().toLocaleLowerCase('ru'),existing=new Set(draft.map(t=>String(t.id)));
      const hits=[...source.values()].filter(t=>!existing.has(String(t.id))&&(!text||label(t).toLocaleLowerCase('ru').includes(text))).slice(0,120);
      select.replaceChildren();if(!hits.length)select.add(new Option('Нет подходящих треков',''));
      for(const t of hits)select.add(new Option(label(t),String(t.id)));get('.ao-insert').disabled=!hits.length;
    }
    function choose(i){selected=Math.max(0,Math.min(i,draft.length-1));const current=draft[selected];
      for(const [j,l] of [...list.children].entries())l.classList.toggle('chosen',j===selected);
      get('.ao-selected').textContent=current?'Выбрано: '+(current.title||current.id):'';jump.value=current?String(selected+1):'';jump.max=String(draft.length);
      get('.ao-move').disabled=!current;
    }
    function move(from,to,focus=false){if(!api.move(draft,from,to))return;paint(to);if(focus)list.children[to]?.querySelector('.ao-name')?.focus();status.textContent='Новое место: '+(to+1);}
    function paint(i){
      const frag=document.createDocumentFragment();draft.forEach((t,index)=>{
        const li=document.createElement('li');li.draggable=true;li.dataset.id=String(t.id);
        const num=document.createElement('span');num.className='ao-index';num.textContent=String(index+1);
        const name=document.createElement('button');name.className='ao-name';name.type='button';name.textContent=label(t);name.onclick=()=>choose(index);
        li.append(num,name);
        for(const [delta,text,aria] of [[-1,'↑','Поднять'],[1,'↓','Опустить']]){
          const b=document.createElement('button');b.type='button';b.textContent=text;b.className=delta<0?'ao-up':'ao-down';b.setAttribute('aria-label',aria+': '+(t.title||t.id));
          b.disabled=index+delta<0||index+delta>=draft.length;b.onclick=()=>move(index,index+delta,true);li.append(b);
        }
        li.ondragstart=e=>{drag=String(t.id);e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',drag);};
        li.ondragover=e=>{if(drag){e.preventDefault();e.dataTransfer.dropEffect='move';}};li.ondrop=e=>{if(!drag)return;e.preventDefault();const n=draft.findIndex(r=>String(r.id)===drag);drag='';move(n,index);};li.ondragend=()=>{drag='';};
        frag.append(li);
      });list.replaceChildren(frag);choose(i);place.max=String(draft.length+1);place.value=String(draft.length+1);choices();
    }
    function validPlace(input,max){const n=Number(input.value);if(!Number.isInteger(n)||n<1||n>max){status.textContent='Укажите место от 1 до '+max;input.focus();return -1;}return n-1;}
    get('.ao-move').onclick=()=>{const to=validPlace(jump,draft.length);if(to>=0)move(selected,to,true);};
    get('.ao-insert').onclick=()=>{const t=source.get(select.value),to=validPlace(place,draft.length+1);if(!t||to<0||draft.some(r=>String(r.id)===String(t.id)))return;
      if(draft.length>=api.limit){status.textContent='Достигнут предел размера списка';return;}
      const item=api.clean(t);extras.set(item.id,item);draft.splice(to,0,item);paint(to);status.textContent='Добавлено на место '+(to+1)+'. Нажмите «Сохранить».';};
    search.oninput=()=>{const n=++generation,q=search.value.trim();clearTimeout(timer);choices();if(q.length<2)return;
      timer=setTimeout(async()=>{try{const results=await lookup(q);if(d.isConnected&&n===generation){record(results);choices();}}catch(_){/* local results remain selectable */}},300);};
    get('.ao-save').onclick=async()=>{if(busy)return;busy=true;get('.ao-save').disabled=true;
      try{await commit(draft,[...extras.values()]);d.close();}
      catch(e){status.textContent=e.name==='QuotaExceededError'?'Не хватает места для сохранения порядка':e.message||'Не удалось сохранить';}
      finally{busy=false;get('.ao-save').disabled=false;}};
    get('.ao-close').onclick=get('.ao-cancel').onclick=()=>{if(!busy)d.close();};
    d.addEventListener('close',()=>{clearTimeout(timer);d.remove();},{once:true});document.body.append(d);paint(0);d.showModal();
    Promise.resolve().then(candidates).then(items=>{if(d.isConnected){record(items);choices();}}).catch(()=>{});
  };
})(window);
