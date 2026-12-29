/* Selection is scoped to one track list. Nothing goes into the playback queue. */
(() => {
  'use strict';
  const binding = new WeakMap(), lists = new WeakMap(), selector = '[data-pick-track]';
  let session = null, hold = null, ignoreClick = null;
  const rowOf = target => target?.closest?.(selector);
  const supported = t => /^\d{1,20}$/.test(String(t?.id));
  const controls = 'button,a,input,select,textarea,[role=button],[data-track-mark]';
  const rows = s => [...s.owner.querySelectorAll(selector)].filter(r => !r.hidden && r.getClientRects().length && binding.get(r)?.owner === s.owner);
  const button = (label, action) => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = label;
    b.addEventListener('click', action); return b;
  };
  function bind(row, track, owner) {
    if (!row || !owner || !track) return;
    row.dataset.pickTrack = ''; binding.set(row, {track, owner});
    if (session?.owner === owner) paintRow(row, session);
  }
  function paintRow(row, s) {
    const t = binding.get(row)?.track;
    if (!t) return;
    let box = row.querySelector('.multi-check');
    if (!box) {
      box = document.createElement('input'); box.type = 'checkbox'; box.className = 'multi-check';
      box.setAttribute('aria-label', 'Выбрать: ' + (t.title || t.id));
      row.prepend(box);
      if(row.getAttribute('role')==='button'){row.dataset.multiTab=row.getAttribute('tabindex')??'';row.removeAttribute('role');row.removeAttribute('tabindex');}
    }
    const selected = s.picked.has(String(t.id));
    box.checked = selected; box.disabled = !supported(t); row.classList.toggle('multi-picked', selected);
    row.classList.add('multi-ready');
    if (!supported(t) && !row.querySelector('.multi-local-note')){const note=document.createElement('span');note.className='multi-local-note';note.textContent='Только в библиотеке';(row.querySelector('.mid')||row).append(note);}
    if (!supported(t)) {box.title='Локальный трек: недоступен для плейлистов Яндекса';box.setAttribute('aria-label',box.title);}
  }
  function update(s) {
    if (s !== session) return;
    s.counter.textContent = 'Выбрано: ' + s.picked.size;
    s.add.disabled = !s.picked.size || !!s.loading;
    s.owner.querySelectorAll(selector).forEach(r => { if (binding.get(r)?.owner === s.owner) paintRow(r,s); });
  }
  function closePicker(s) {
    if (s.busy || !s.dialog) return;
    const d = s.dialog; s.dialog = null; d.close(); d.remove(); s.add.focus({preventScroll:true});
  }
  function end() {
    stopHold(); ignoreClick = null;
    const s = session; if (!s) return;
    session = null;
    if (s.dialog) { s.dialog.close(); s.dialog.remove(); }
    s.bar.remove(); s.host?.classList.remove('multi-selecting');
    s.owner.querySelectorAll('.multi-ready').forEach(r => {
      r.classList.remove('multi-picked','multi-ready'); r.querySelector('.multi-check')?.remove();r.querySelector('.multi-local-note')?.remove();
      if('multiTab' in r.dataset){r.setAttribute('role','button');if(r.dataset.multiTab!=='')r.setAttribute('tabindex',r.dataset.multiTab);delete r.dataset.multiTab;}
    });
    if (s.returnFocus?.isConnected) s.returnFocus.focus({preventScroll:true});
  }
  function ensure(row) {
    const b = binding.get(row);
    if (!b || !supported(b.track)) return null;
    if (session?.owner === b.owner) return session;
    end();
    const s = {owner:b.owner, picked:new Map(), anchor:null, dialog:null, busy:false, returnFocus:row.querySelector('button')};
    session = s;
    const bar = document.createElement('div'); bar.className = 'multi-bar'; bar.setAttribute('role','region'); bar.setAttribute('aria-label','Выбор треков'); s.bar = bar;
    const n = document.createElement('strong'); n.setAttribute('aria-live','polite'); s.counter = n;
    const all = button(lists.has(s.owner) ? 'Выбрать все' : 'Выбрать показанные', () => selectAll(s));
    all.title = lists.has(s.owner) ? 'Выбрать все подходящие треки в этом списке' : 'Выбрать треки среди показанных строк';
    all.setAttribute('aria-label',all.textContent); all.textContent=lists.has(s.owner)?'Все':'На экране'; s.all = all;
    s.add = button('В плейлист', () => openPicker(s)); s.add.className = 'multi-primary';
    const cancel = button('Отмена', end);
    cancel.className='multi-exit'; cancel.setAttribute('aria-label','Отмена');cancel.title='Закончить выбор';cancel.innerHTML=svg('close');
    bar.append(cancel,n,all,s.add);
    // A contextual header replaces the normal one. No fixed layer over list filters.
    const content=document.getElementById('content');
    if(content?.contains(s.owner)){s.host=content.parentElement;s.host.classList.add('multi-selecting');content.before(bar);}
    else {s.owner.before(bar);bar.classList.add('multi-inline');}
    return s;
  }
  async function selectAll(s) {
    if (s !== session || s.loading) return;
    const provider = lists.get(s.owner);
    if (!provider) return selectRows(s, rows(s));
    s.loading = true; s.all.disabled = true; s.add.disabled = true;
    try {
      const tracks = await provider();
      if (s === session) selectTracks(s,tracks);
    } catch (e) { if (s === session) toast(e.message || 'Не удалось получить весь список'); }
    finally { s.loading = false; if (s === session) { s.all.disabled = false; update(s); } }
  }
  function selectRows(s, selected) { selectTracks(s,selected.map(r=>binding.get(r)?.track)); }
  function selectTracks(s, selected) {
    const next = new Map(s.picked);
    selected.forEach(t => { if (supported(t)) next.set(String(t.id), t); });
    if (next.size > 1000) { toast('За раз можно выбрать до 1000 треков'); return; }
    s.picked = next; update(s);
  }
  function toggle(row, range) {
    const t = binding.get(row)?.track;
    if (!supported(t)) { toast('Локальные треки нельзя добавить в плейлист Яндекса'); return; }
    const s = ensure(row); if (!s || s.loading) return;
    if (range && s.anchor?.isConnected) {
      const shown = rows(s), from = shown.indexOf(s.anchor), to = shown.indexOf(row);
      if (from >= 0 && to >= 0) { selectRows(s, shown.slice(Math.min(from,to),Math.max(from,to)+1)); return; }
    }
    const id = String(t.id);
    if (s.picked.has(id)) { s.picked.delete(id); update(s); }
    else selectRows(s, [row]);
    s.anchor = row;
  }
  function fromMenu() {
    const row = rowOf(sheetAnchor); if (!binding.has(row)) return;
    closeSheet(); toggle(row,false); session?.bar.querySelector('button')?.focus({preventScroll:true});
  }
  async function openPicker(s) {
    if (s !== session || s.dialog || !s.picked.size) return;
    // Keep source order even when the user selected songs backwards.
    const ordered = new Map();
    for (const r of s.owner.querySelectorAll(selector)) {
      const t = binding.get(r)?.track;
      if (t && s.picked.has(String(t.id))) ordered.set(String(t.id),t);
    }
    for (const [id,t] of s.picked) if (!ordered.has(id)) ordered.set(id,t);
    const tracks = [...ordered.values()].map(t => ({id:String(t.id),albumId:String(t.originalAlbumId ?? t.albumId ?? '')}));
    const d = document.createElement('dialog'); d.className = 'multi-picker'; s.dialog = d;
    d.innerHTML = '<header><div><h2 id="multi-title">Добавить в плейлист</h2><small>Выбрано: '+tracks.length+'</small></div></header><div class="multi-list"></div><p role="status" aria-live="polite"></p>';
    d.setAttribute('aria-labelledby','multi-title');
    const close = button('Закрыть', () => closePicker(s)); close.className='multi-exit';close.setAttribute('aria-label','Закрыть');close.innerHTML=svg('close');d.firstElementChild.append(close);
    const list = d.querySelector('.multi-list'), status = d.querySelector('p'); status.textContent = 'Загружаем плейлисты…';
    d.addEventListener('cancel', e => { e.preventDefault(); closePicker(s); });
    d.addEventListener('keydown', e => e.stopPropagation());
    document.body.append(d); d.showModal(); close.focus();
    const active = () => session === s && s.dialog === d && d.isConnected;
    async function add(p) {
      if (!active() || s.busy) return;
      s.busy = true; close.disabled = true; list.inert = true; status.textContent = 'Добавляем…';
      try {
        const a = await jaction('/api/playlist/add-tracks','POST',{owner:p.uid,kind:p.kind,tracks});
        if (!active()) return;
        const message = '«'+p.title+'»: добавлено '+a.added+(a.skipped ? ', уже были: '+a.skipped : '');
        end(); toast(message);
      } catch(e) { if (active()) status.textContent = (e.message || 'Не удалось добавить треки')+'. Выбор сохранён.'; }
      finally { s.busy = false; if (active()) { close.disabled = false; list.inert = false; } }
    }
    try {
      const data = await jget('/api/playlists');
      if (!active()) return;
      if (data?.ok === false || !Array.isArray(data?.items)) throw Error('Не удалось получить плейлисты');
      const items = data.items.map(rememberPlaylist).filter(p => p && playlistOwn(p) && p.kind !== '3');
      for(const p of items){
        const choice=button(p.title,()=>add(p));
        choice.className='multi-playlist-choice';
        choice.setAttribute('aria-label',p.title);
        // Same cover URL, loading and fallback path as the ordinary playlist picker.
        choice.innerHTML=coverImage(plCoverUrl(p.cover),albumCoverFallback,'class="multi-playlist-cover" alt="" loading="lazy" decoding="async"');
        const copy=document.createElement('span');copy.className='multi-playlist-copy';
        const title=document.createElement('b');title.textContent=p.title;
        const count=document.createElement('small');count.textContent=trackCountLabel(p.count);
        copy.append(title,count);choice.append(copy);list.append(choice);
      }
      status.textContent = items.length ? 'Треки, которые уже есть в плейлисте, пропустим.' : 'Нет своих плейлистов. Создайте плейлист в коллекции.';
    } catch(e) { if (active()) status.textContent = e.message || 'Не удалось загрузить плейлисты'; }
  }
  function stopHold() { if (hold) clearTimeout(hold.timer); hold = null; }
  document.addEventListener('pointerdown', e => {
    stopHold(); ignoreClick = null; const row = rowOf(e.target);
    if (!row || !e.isPrimary || e.pointerType !== 'touch' || session || !supported(binding.get(row)?.track) || (e.target.closest(controls) && e.target.closest(controls)!==row)) return;
    const p = {id:e.pointerId,x:e.clientX,y:e.clientY}; hold = p;
    p.timer = setTimeout(() => {
      if (!row.isConnected || hold !== p) return;
      toggle(row,false); ignoreClick = {row, until:Infinity}; hold = p;
    },480);
  }, {capture:true, passive:true});
  document.addEventListener('pointermove', e => {
    if (hold?.id === e.pointerId && Math.hypot(e.clientX-hold.x,e.clientY-hold.y)>9) stopHold();
  }, {capture:true, passive:true});
  function release() { stopHold(); if (ignoreClick) ignoreClick.until = performance.now()+650; }
  document.addEventListener('pointerup', release,true); document.addEventListener('pointercancel', release,true);
  document.addEventListener('contextmenu', e => { if ((hold || session) && rowOf(e.target)) e.preventDefault(); },true);
  document.addEventListener('click', e => {
    const row = rowOf(e.target);
    // Layout can shift under the finger when the contextual header opens. Suppress
    // this gesture’s compatibility click even if it ends over a different row.
    if (ignoreClick && performance.now()<ignoreClick.until) { ignoreClick=null; e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (!row || Number(row.dataset.swipeUntil)>performance.now()) return;
    if(session && binding.get(row)?.owner!==session.owner){e.preventDefault();e.stopImmediatePropagation();toast('Завершите выбор в текущем списке');return;}
    if (!session && !e.ctrlKey && !e.metaKey && !e.shiftKey) return;
    const hit = e.target.closest(controls);
    if (hit && hit !== row && !hit.matches('.multi-check')) return;
    if (!binding.has(row)) return;
    // Do not cancel the checkbox's native activation; doing so restores its old checked state.
    if (!e.target.matches('.multi-check')) e.preventDefault();
    e.stopImmediatePropagation(); toggle(row,e.shiftKey);
  },true);
  document.addEventListener('keydown', e => {
    if (!session || session.dialog || document.querySelector('dialog[open],#artistPhotoPreview,#sheet.on,#full.on,.confirm-layer.on') || e.target.closest('input:not(.multi-check),textarea,[contenteditable=true]')) return;
    if (e.key==='Escape') { e.preventDefault(); e.stopImmediatePropagation(); end(); }
    else if ((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='a') { e.preventDefault(); e.stopImmediatePropagation(); selectAll(session); }
  },true);
  window.ymmPlaylistSelection = {bind,end,back:()=>{if(!session)return false;if(session.dialog)closePicker(session);else end();return true;}, list:(owner,provider)=>lists.set(owner,provider), fromMenu, available:anchor=>supported(binding.get(rowOf(anchor))?.track),
    cleanup:()=>{if(session && !session.owner.isConnected)end();}};
})();
