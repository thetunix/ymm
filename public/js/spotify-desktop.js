/* Desktop-only layout. Reuse YMM's account, search, player and lyric engine. */
(() => {
  'use strict';
  const desktop = matchMedia('(min-width: 900px)');
  const active = () => desktop.matches && document.documentElement.classList.contains('spotify');
  const panel = $('spNow');
  let mounted = false;
  let lastTrack = null;
  const left = $('spLeftHandle');
  const right = $('spRightHandle');
  const sizes = {
    library: Number(localStorage.getItem('ymm.libraryWidth')) || 0,
    now: Number(localStorage.getItem('ymm.nowWidth')) || 0,
    compact: localStorage.getItem('ymm.libraryCompact') === '1'
  };
  const compactWidth = 72;
  const minLeft = 148;
  const minRight = 240;
  const clamp = (n,min,max) => Math.round(Math.max(min,Math.min(n,max)));

  function measurePanels() {
    if (!mounted) return;
    const available = document.body.clientWidth - 32 - 382;
    const rightSpace = panel.hidden ? 26 : minRight;
    const library = sizes.compact ? compactWidth :
      clamp(sizes.library || Math.min(innerWidth*.21,340),minLeft,Math.min(560,available-rightSpace));
    const now = panel.hidden ? 26 :
      clamp(sizes.now || Math.min(innerWidth*.25,420),minRight,Math.min(620,available-library));
    document.body.style.setProperty('--sp-left',library+'px');
    document.body.style.setProperty('--sp-right',now+'px');
    document.body.classList.toggle('sp-compact',sizes.compact);
    const toggle = $('spCollapse');
    toggle.title = sizes.compact ? 'Открыть мою медиатеку' : 'Закрыть мою медиатеку';
    toggle.setAttribute('aria-label',toggle.title);
    toggle.setAttribute('aria-expanded',String(!sizes.compact));
    for (const [handle,value,min,max] of [
      [left,library,compactWidth,Math.min(560,available-now)],
      [right,now,minRight,Math.min(620,available-library)]
    ]) {
      handle.setAttribute('aria-valuenow',value);
      handle.setAttribute('aria-valuemin',min);
      handle.setAttribute('aria-valuemax',max);
    }
  }

  function savePanels() {
    localStorage.setItem('ymm.libraryWidth',sizes.library);
    localStorage.setItem('ymm.nowWidth',sizes.now);
    localStorage.setItem('ymm.libraryCompact',sizes.compact ? '1' : '0');
  }
  $('spCollapse').onclick = () => {
    sizes.compact = !sizes.compact;
    measurePanels();
    savePanels();
  };
  function bindDivider(handle,key,sign) {
    let drag;
    const width = () => Number(handle.getAttribute('aria-valuenow'));
    function resize(value) {
      if (key === 'library') sizes.compact = value < minLeft;
      if (key !== 'library' || !sizes.compact)
        sizes[key] = clamp(value,key === 'library' ? minLeft : minRight,Number(handle.getAttribute('aria-valuemax')));
      measurePanels();
    }
    handle.onpointerdown = event => {
      if (event.button !== 0 || drag) return;
      event.preventDefault();
      drag = {x:event.clientX, width:width(), id:event.pointerId};
      handle.setPointerCapture(event.pointerId);
      document.body.classList.add('sp-sizing');
    };
    handle.onpointermove = event => {
      if (drag?.id === event.pointerId) resize(drag.width + sign*(event.clientX-drag.x));
    };
    handle.onlostpointercapture = () => {
      drag = null;
      document.body.classList.remove('sp-sizing');
      savePanels();
    };
    handle.ondblclick = () => {
      sizes[key] = 0;
      if (key === 'library') sizes.compact = false;
      measurePanels();
      savePanels();
    };
    handle.onkeydown = event => {
      if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
      event.preventDefault();
      const step = sign * (event.key === 'ArrowRight' ? 16 : -16);
      if (event.key === 'Home') resize(0);
      else if (event.key === 'End') resize(1000);
      else resize(key === 'library' && width() === compactWidth && step > 0 ? minLeft : width()+step);
      savePanels();
    };
  }
  bindDivider(left,'library',1);
  bindDivider(right,'now',-1);
  window.addEventListener('resize',measurePanels);
  let selected = null;
  let playingId = '';
  let libraryRequest = 0;
  let offset = 0;
  let playlists = [];
  let preview = [];
  let previewIndex = -1;
  let nextKey = '';

  function layoutAlbum(page) {
    if (!page || !mounted) return;
    const info = page.querySelector('.album-info');
    if (!info || info.querySelector('.sp-album-copy')) return;
    const copy = document.createElement('div');
    copy.className = 'sp-album-copy';
    info.prepend(copy);
    copy.append(...info.querySelectorAll('.album-kind,.album-title,.album-artist,.album-sub'));
    for (const action of info.querySelectorAll('.album-action')) {
      action.title = action.textContent.trim();
    }
  }

  function syncLayout() {
    if (active() === mounted) return;
    mounted = active();
    setProfileMenu(false);
    for (const id of ['spHeader','spLibrary','spProfileLinks','spToggle']) $(id).hidden = !mounted;
    if (mounted) {
      $('spBrand').append($('brandLogo'));
      $('spTools').append($('top'));
      $('spAccount').append($('profileWrap'));
      playingId = String(cur_track()?.id || '');
      layoutAlbum(document.querySelector(".album-page[data-album-id]"));
      measurePanels();
      refreshLibrary();
    } else {
      ++libraryRequest;
      document.body.classList.remove('sp-compact');
      closePanel();
      $('full').classList.remove('sp-lyrics');
      $('side').querySelector('.side-scroll').prepend($('brandLogo'));
      $('main').prepend($('top'));
      $('sideFixedFooter').append($('profileWrap'));
    }
  }

  function renderLibrary() {
    const query = $('spFilter').value.trim().toLocaleLowerCase('ru');
    const frag = document.createDocumentFragment();
    const liked = {title:'Любимые треки',kind:'3'};
    for (const p of [liked, ...playlists]) {
      if (!p.title.toLocaleLowerCase('ru').includes(query)) continue;
      const row = document.createElement('button');
      row.className = 'sp-list';
      const cover = p === liked ? '<span class="sp-art sp-heart">'+svg('heartf')+'</span>' :
        p.cover ? coverImage(p.cover,albumCoverFallback) : '<span class="sp-art">'+svg('library')+'</span>';
      const detail = p === liked ? 'Плейлист' : 'Плейлист · '+p.count+' '+ruPlural(p.count,'трек','трека','треков');
      row.innerHTML = cover+'<span><b>'+esc(p.title)+'</b><small>'+detail+'</small></span>';
      row.title = p.title;
      row.setAttribute('aria-label',p.title);
      row.onclick = () => {
        closeFull();
        if (p === liked) go('library');
        else openPlaylist(p.id);
      };
      row.oncontextmenu = event => {
        event.preventDefault();
        if (p === liked) openLikedActions(row);
        else openPlaylistActions(p.id,row);
      };
      frag.append(row);
    }
    $('spListRows').replaceChildren(frag);
  }

  async function loadLists(reset) {
    if (!mounted) return;
    const token = ++libraryRequest;
    const start = reset ? 0 : offset;
    const more = $('spLoad');
    more.disabled = true;
    try {
      const data = await jget('/api/playlists?offset='+start+'&limit=50');
      if (token !== libraryRequest) return;
      const items = data.items || [];
      const byId = new Map((reset ? [] : playlists).map(p => [p.id,p]));
      for (const item of items) {
        const p = rememberPlaylist(item);
        if (p && p.kind !== '3') byId.set(p.id,p);
      }
      playlists = [...byId.values()];
      offset = Number(data.nextOffset) || start+items.length;
      more.hidden = !data.hasMore || offset <= start;
      more.textContent = 'Загрузить ещё';
      renderLibrary();
    } catch {
      if (token !== libraryRequest) return;
      more.hidden = false;
      more.textContent = 'Повторить загрузку';
    } finally {
      if (token === libraryRequest) more.disabled = false;
    }
  }

  function refreshLibrary() {
    if (!mounted) return;
    renderLibrary();
    loadLists(true);
  }

  $('spLoad').onclick = () => loadLists(false);
  $('spFilter').oninput = renderLibrary;
  $('spCreate').onclick = async () => {
    let created;
    const result = await askText('Название плейлиста','Новый плейлист',async title => {
      const data = await jaction('/api/playlist/create','POST',{title,visibility:'private'});
      created = rememberPlaylist(data.item);
    });
    if (result && created) openPlaylist(created.id);
  };
  function navigate(route) {
    closeFull();
    setProfileMenu(false);
    go(route);
  }
  $('spProfileLinks').onclick = event => {
    const item = event.target.closest('[data-route]');
    if (item) navigate(item.dataset.route);
  };
  $('spHome').onclick = () => navigate('home');
  $('spSettings').onclick = () => navigate('settings');
  $('spAlbums').onclick = () => navigate('saved-albums');
  $('spArtists').onclick = () => navigate('saved-artists');
  $('spLists').onclick = $('spAllLists').onclick = () => navigate('playlists');

  function closePanel() {
    if (selected) lastTrack = selected;
    selected = null;
    preview = [];
    nextKey = '';
    panel.hidden = true;
    measurePanels();
    $('spToggle').setAttribute('aria-expanded','false');
    $('spToggle').classList.remove('on');
  }

  function syncLike() {
    if (!selected) return;
    const liked = _likes.has(String(selected.id));
    const button = $('spLike');
    button.setAttribute('aria-pressed',String(liked));
    button.textContent = liked ? '✓' : '+';
    button.title = liked ? 'Убрать из любимых' : 'Добавить в любимые';
    button.setAttribute('aria-label',button.title);
  }

  function syncNext() {
    if (!selected) return;
    let index = qi+1;
    while (index < queue.length && failedTrackIds.has(String(queue[index].id))) index++;
    const track = queue[index] || (repeat === 1 && !waveMode ? queue[0] : null);
    const key = track ? String(track.id)+'/'+index : 'empty';
    if (key === nextKey) return;
    nextKey = key;
    const box = $('spNext');
    if (!track) {
      box.textContent = 'Очередь пуста';
      return;
    }
    const button = document.createElement('button');
    button.className = 'sp-list';
    button.innerHTML = queueCover(track)+'<span><b>'+esc(track.title)+'</b><small>'+esc(track.artist)+'</small></span>';
    button.onclick = () => next(false,true);
    box.replaceChildren(button);
  }

  function renderCredits(track, data = {}) {
    const info = {...track,...data.track};
    const credits = data.credits || [];
    const artist = currentArtistId(info);
    const box = $('spCredits');
    box.replaceChildren();
    function row(name, role) {
      const element = document.createElement('div');
      element.innerHTML = '<div><b>'+esc(name)+'</b><small>'+esc(role)+'</small></div>';
      box.append(element);
      return element;
    }
    const main = row(trackInfoCredit(credits,'Исполнитель') || info.artist || '—','Исполнитель');
    if (artist) {
      const follow = document.createElement('button');
      const label = () => { follow.textContent = artistLikes.has(String(artist)) ? 'Вы подписаны' : 'Подписаться'; };
      label();
      follow.onclick = async () => {
        follow.disabled = true;
        try { await artistDirectLike(artist); label(); }
        finally { follow.disabled = false; }
      };
      main.append(follow);
    }
    const music = trackInfoCredit(credits,'Автор музыки') || [].concat(info.composers || []).join(', ');
    const words = trackInfoCredit(credits,'Автор текста') || [].concat(info.lyricists || []).join(', ');
    if (music) row(music,music === words ? 'Композитор · Автор текста' : 'Композитор');
    if (words && words !== music) row(words,'Автор текста');
  }

  function refreshPreview() {
    if (!selected || !preview.length) return;
    const current = String(cur_track()?.id) === String(selected.id);
    const time = current ? audio.currentTime + lyOffset/1000 : 0;
    let index = 0;
    if (current && preview[0].t != null) {
      index = Math.max(0,preview.findLastIndex(line => line.t != null && line.t <= time));
    }
    if (index === previewIndex) return;
    previewIndex = index;
    $('spLines').textContent = preview.slice(index,index+3).map(line => line.text).join('\n');
  }

  async function loadPreview(track) {
    const key = String(track.id);
    const source = lySourceMap[key] || 'auto';
    const saved = lyVariantMap[key];
    let lines;
    try {
      if (source === 'custom') lines = parseLrcC(lyCustomMap[key] || '');
      else if (saved?.lines?.length && (source === 'auto' || saved.source === source)) lines = saved.lines;
      else {
        const {lyrics} = await requestTrackLyrics(track,source);
        lines = lyrics?.synced?.length ? lyrics.synced :
          (lyrics?.plain || '').split(/\r?\n/).map(text => ({text}));
      }
    } catch { lines = []; }
    if (selected !== track) return;
    preview = (lines || []).filter(line => line?.text?.trim());
    if (!preview.length || isYandexLyricsSubscriptionNotice(preview)) {
      preview = [];
      $('spLines').textContent = 'Текст пока недоступен';
      return;
    }
    refreshPreview();
  }

  function showTrack(track) {
    if (!mounted || !track) return;
    const current = String(cur_track()?.id) === String(track.id);
    const context = current && queuePlaylistId && _plmeta[queuePlaylistId]?.title;
    $('spContext').textContent = context || (current && waveMode ? 'Моя волна' : track.album || track.title);
    if (selected === track) { syncNext(); syncLike(); return; }
    selected = track;
    panel.hidden = false;
    measurePanels();
    $('spToggle').setAttribute('aria-expanded','true');
    $('spToggle').classList.add('on');
    $('spNowScroll').scrollTop = 0;
    $('spTitle').textContent = track.title;
    $('spArtist').textContent = track.artist;
    const cover = fullCover(track);
    setTrackCover($('spCover'),cover);
    panel.style.removeProperty('--sp-tone');
    if (cover) artColor(plCoverUrl(cover),(color,ok) => {
      if (ok && selected === track) panel.style.setProperty('--sp-tone',color);
    });
    syncNext();
    syncLike();
    renderCredits(track);
    trackDetails(track).then(data => {
      if (selected === track && data) renderCredits(track,data);
    }).catch(() => {});
    preview = [];
    previewIndex = -1;
    $('spLines').textContent = 'Загрузка текста…';
    loadPreview(track);
  }

  function onPlayback(track) {
    if (!mounted) return;
    const id = String(track.id);
    if (selected && (playingId !== id || String(selected.id) === id)) showTrack(track);
    playingId = id;
  }

  function togglePanel() {
    if (selected) closePanel();
    else if (cur_track()) showTrack(cur_track());
    else toast('Сначала выберите трек');
  }
  $('spToggle').onclick = togglePanel;
  $('spClose').onclick = $('spHideNow').onclick = closePanel;
  $('spRail').onclick = () => {
    const track = cur_track() || lastTrack;
    if (track) showTrack(track);
    else toast('Сначала выберите трек');
  };
  $('spMore').onclick = () => openSheet(selected,$('spMore'));
  $('spQueue').onclick = openQueue;
  $('spLike').onclick = () => likeTrack(selected,!_likes.has(String(selected.id)));
  $('spInfo').onclick = () => openTrackInfo(selected);
  $('spShare').onclick = async () => {
    try { await copyText(shareTrackUrl(selected)); toast('Ссылка скопирована'); }
    catch { toast('Не удалось скопировать ссылку'); }
  };
  $('spTitle').onclick = () => browseTrackAlbum(selected);
  $('spArtist').onclick = () => {
    const id = currentArtistId(selected);
    if (id) openArtist(id);
    else openTrackInfo(selected);
  };
  $('spArtwork').onclick = () => {
    if (String(selected.id) === String(cur_track()?.id)) openFull(false);
    else openTrackCard(selected);
  };
  $('spPreview').onclick = () => {
    if (String(selected.id) === String(cur_track()?.id)) openFull(true);
    else openTrackCard(selected);
  };
  $('barLyrics').addEventListener('click',event => {
    if (!mounted || !$('full').classList.contains('sp-lyrics')) return;
    event.stopImmediatePropagation();
    closeFull();
  },true);
  $('bcov').addEventListener('click',event => {
    if (!mounted) return;
    event.stopImmediatePropagation();
    closeFull();
    togglePanel();
  },true);
  window.addEventListener('popstate',() => {
    if ($('full').classList.contains('sp-lyrics')) closeFull();
  });
  desktop.addEventListener('change',syncLayout);
  window.ymmSpotify = {active,layoutAlbum,syncLayout,refreshLibrary,showTrack,onPlayback,syncLike,syncNext,refreshPreview};
  syncLayout();
})();
