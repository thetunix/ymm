/* One floating panel for lists, sheets and both players. No per-row listeners. */
window.ymmTrackMarks = (() => {
  const icons = {
    upload:['upload','Загруженный трек'],
    libraryUpload:['upload','Загруженный трек из библиотеки'],
    device:['swap','Локальная замена'],
    server:['swap','Общая замена на сервере'],
    library:['library','Замена из библиотеки'],
    uncensored:['library','Замена из библиотеки без цензуры'],
    name:['edit','Замена названия'],
    cover:['image','Замена обложки']
  };
  const star = '<svg viewBox="0 0 512 512" aria-hidden="true" fill="currentColor"><polygon points="501.539,169.221 453.886,86.7 303.669,173.449 303.669,0 208.365,0 208.365,173.479 58.114,86.73 10.461,169.261 160.674,255.99 10.501,342.71 58.154,425.231 208.365,338.482 208.365,512 303.669,512 303.669,338.542 453.846,425.271 501.499,342.74 351.267,255.99"/></svg>';
  let catalog = new Set(), loading = false, expires = 0;
  let anchor = null, panel = null, pinned = false, position = null;

  const sourceKeys=['device','server','library','uncensored'];
  function ordered(keys){
    return [...new Set(keys)].sort((a,b)=>Object.keys(icons).indexOf(a)-Object.keys(icons).indexOf(b));
  }
  function changes(t) {
    const id=String(t.id),shared=window.ymmSharedLibrary?.cachedChanges?.(id);
    const keys=[],off=[];
    if(t.uploaded || t.sharedUpload || /^u\d+$/.test(id)){
      keys.push(t.sharedUpload || shared?.uploaded ? 'libraryUpload' : 'upload');
    }else{
      const files=trackFileSources(t);
      if(files.device){keys.push('device');if(!files.deviceOn)off.push('device');}
      if(files.server){keys.push('server');if(!files.serverOn)off.push('server');}
      if(files.shared || shared?.audio){keys.push('library');if(!libraryOverridesAllowed(id))off.push('library');}
      else if(catalog.has(id)&&getSetting('uncensoredTracks')){keys.push('uncensored');if(!usesUncensoredTrack(id))off.push('uncensored');}
      if(t.renamed || shared?.renamed)keys.push('name');
      if(t.customCover || shared?.cover)keys.push('cover');
    }
    return {keys:ordered(keys),off:ordered(off)};
  }

  function label(key,off) {
    return icons[key][1]+(off.includes(key)&&sourceKeys.includes(key)?' · выключена':'');
  }
  function mark(id,keys,off=[]){
    const attrs=' data-mark-track="'+esc(id)+'" data-changes="'+keys.join(' ')+'" data-off-sources="'+off.join(' ')+'"';
    if(!keys.length)return '<span hidden'+attrs+'></span>';
    return '<span class="replacement-mark" role="button" tabindex="0" aria-expanded="false" aria-label="'+
      keys.map(key=>label(key,off)).join(' · ')+'"'+attrs+'>'+star+'</span>';
  }
  function html(t){const {keys,off}=changes(t);return mark(String(t.id),keys,off);}
  function domKeys(el){return el.dataset.changes.split(' ').filter(k=>Object.hasOwn(icons,k));}
  function domOff(el){return (el.dataset.offSources||'').split(' ').filter(k=>sourceKeys.includes(k));}
  function renderIfChanged(el,keys,off){
    keys=ordered(keys);off=ordered(off.filter(k=>keys.includes(k)));
    if(el.dataset.changes!==keys.join(' ')||el.dataset.offSources!==off.join(' '))el.outerHTML=mark(el.dataset.markTrack,keys,off);
  }
  function dismiss(){
    if(!anchor)return;
    anchor.setAttribute('aria-expanded','false');
    panel.remove();
    anchor=panel=null;
    pinned=false;
  }
  function show(el,lock){
    if(anchor===el && pinned && lock){dismiss();return;}
    if(pinned && !lock)return;
    dismiss();
    const keys=domKeys(el),off=domOff(el);
    if(!keys.length)return;
    anchor=el;
    pinned=lock;
    panel=document.createElement('div');
    panel.className='track-changes'+(lock?' pinned':'');
    panel.setAttribute('role',lock?'dialog':'tooltip');
    panel.setAttribute('aria-label','Сведения о треке');
    panel.innerHTML='<header>О треке'+(lock?'<button type="button" aria-label="Закрыть">'+svg('close')+'</button>':'')+'</header>'+
      keys.map(key=>'<div class="change-line"><i>'+svg(icons[key][0])+'</i><span>'+label(key,off)+'</span></div>').join('');
    document.body.appendChild(panel);
    if(lock)panel.querySelector('button').onclick=()=>{dismiss();el.focus({preventScroll:true});};
    el.setAttribute('aria-expanded','true');
    const box=el.getBoundingClientRect(),size=panel.getBoundingClientRect();
    position=box;
    const zoom=size.width/panel.offsetWidth;
    const clamp=(v,max)=>Math.max(10,Math.min(max-10,v));
    const top=box.bottom+8+size.height<=innerHeight-10?box.bottom+8:box.top-8-size.height;
    panel.style.left=clamp(box.left+box.width/2-size.width/2,innerWidth-size.width)/zoom+'px';
    panel.style.top=clamp(top,innerHeight-size.height)/zoom+'px';
  }

  const target=e=>e.target.closest?.('.replacement-mark');
  document.addEventListener('pointerover',e=>{
    const el=target(e);
    if(e.pointerType==='mouse'&&el&&el!==anchor)show(el,false);
  },true);
  document.addEventListener('pointerout',e=>{
    if(anchor&&!pinned&&target(e)===anchor&&!anchor.contains(e.relatedTarget))dismiss();
  });
  document.addEventListener('pointerdown',e=>{
    if(anchor&&!panel.contains(e.target)&&target(e)!==anchor)dismiss();
  },true);
  document.addEventListener('click',e=>{
    const el=target(e);
    if(!el)return;
    e.preventDefault();e.stopImmediatePropagation();show(el,true);
  },true);
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&anchor){
      const el=anchor;
      e.stopImmediatePropagation();dismiss();el.focus({preventScroll:true});
    }else if(target(e)&&(e.key==='Enter'||e.key===' ')){
      e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)show(target(e),true);
    }
  },true);
  document.addEventListener('focusin',e=>{
    if(anchor&&!panel.contains(e.target)&&target(e)!==anchor)dismiss();
  });
  document.addEventListener('scroll',e=>{
    if(!anchor||panel.contains(e.target))return;
    const rect=anchor.getBoundingClientRect();
    if(!anchor.isConnected||rect.top!==position.top||rect.left!==position.left)dismiss();
  },true);
  window.addEventListener('resize',dismiss);
  window.addEventListener('blur',dismiss);
  window.addEventListener('popstate',dismiss);

  function player(t){
    if(anchor && (!anchor.isConnected||anchor.dataset.markTrack!==String(t.id)&&anchor.closest('.now-track-title')))dismiss();
    for(const id of ['bexplicit','fexplicit']){
      const icon=document.getElementById(id);
      if(!icon)continue;
      const prev=icon.parentElement.querySelector('[data-mark-track]');
      const {keys,off}=changes(t), next=mark(String(t.id),keys,off);
      if(prev && prev.dataset.markTrack===String(t.id)&&prev.dataset.changes===keys.join(' ')&&prev.dataset.offSources===off.join(' '))continue;
      if(prev&&prev===anchor)dismiss();
      prev?.remove();icon.insertAdjacentHTML('afterend',next);
    }
  }
  function update(id,enabled,source){
    // Never infer that a library entry is a device/server replacement.
    if(source!=='device'&&source!=='server')return;
    dismiss();
    for(const el of document.querySelectorAll('[data-mark-track]')){
      if(el.dataset.markTrack!==String(id))continue;
      const keys=domKeys(el),off=domOff(el).filter(k=>k!==source);
      if(keys.includes('upload')||keys.includes('libraryUpload'))continue;
      if(!keys.includes(source))keys.push(source);
      if(!enabled)off.push(source);
      renderIfChanged(el,keys,off);
    }
  }
  function refreshLibrary(){
    dismiss();
    for(const el of document.querySelectorAll('[data-mark-track]')){
      const id=el.dataset.markTrack;
      if(!/^\d+$/.test(id))continue;
      const keys=domKeys(el),off=domOff(el).filter(k=>k!=='library'&&k!=='uncensored');
      if(keys.includes('upload')||keys.includes('libraryUpload'))continue;
      const shared=keys.includes('library')||window.ymmSharedLibrary?.cachedChanges?.(id)?.audio;
      const next=keys.filter(k=>k!=='library'&&k!=='uncensored');
      if(shared){next.push('library');if(!libraryOverridesAllowed(id))off.push('library');}
      else if(catalog.has(id)&&getSetting('uncensoredTracks')){next.push('uncensored');if(!usesUncensoredTrack(id))off.push('uncensored');}
      renderIfChanged(el,next,off);
    }
  }
  async function settings(){
    const visible=!!getSetting('showTrackMarks');
    document.documentElement.classList.toggle('hide-track-marks',!visible);
    if(!visible){dismiss();return;}
    if(!getSetting('uncensoredTracks')){
      if(catalog.size){catalog.clear();expires=0;refreshLibrary();}
      return;
    }
    if(loading || Date.now()<expires)return;
    loading=true;
    try{
      const ids=window.ymmDirect?(await window.ymmUncensored.loadCatalog()).entries.keys():
        (await jget('/api/uncensored/ids')).ids;
      if(!getSetting('uncensoredTracks')||!ids)return;
      catalog=new Set(ids);
      expires=Date.now()+300000;
      refreshLibrary();
    }catch(_){expires=Date.now()+30000;}
    finally{loading=false;}
  }
  return {html,player,settings,update,refreshLibrary,dismiss};
})();
