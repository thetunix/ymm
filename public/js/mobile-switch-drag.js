/* Mobile switch interaction, inspired by Liquid Glass UI's MIT-licensed
   Switch (https://liquidglass.onemorethink.dev/docs/switch). Original DOM
   implementation: native checkbox/button remains the authority for state,
   validation, keyboard, labels, accessibility, and existing change handlers. */
(function(){
  'use strict';
  if(!document.documentElement.classList.contains('ymm-mobile-cover-gestures')||!window.PointerEvent)return;
  const controls='input.setting-toggle,.eq-switch>input[type=checkbox],#sheet button.sit-toggle';
  const motion=window.matchMedia('(prefers-reduced-motion: reduce)'),settling=new WeakMap();
  let gesture=null,blocked=[];
  const disabled=a=>!a||!a.isConnected||a.disabled||a.getAttribute('aria-disabled')==='true';
  const value=a=>a.matches('input')?a.checked:a.getAttribute('aria-pressed')==='true';
  function trackOf(a){return a.matches('.setting-toggle')?a:a.matches('input')?a.nextElementSibling:a.querySelector('.sheet-switch');}
  function forPointer(target){
    const action=target?.closest?.(controls);
    if(!action)return null;
    const track=trackOf(action);
    // The full label and menu row keep their existing tap behavior. Only the
    // switch itself starts dragging; EQ's transparent input is the hit area.
    return track&&(action.matches('input')||track.contains(target))?{action,track}:null;
  }
  function stopSettling(t){const timer=settling.get(t);if(timer){clearTimeout(timer);settling.delete(t);}t.classList.remove('switch-settling');}
  function settle(t){
    if(!t?.isConnected||motion.matches)return;
    stopSettling(t);t.classList.add('switch-settling');
    settling.set(t,setTimeout(()=>{t.classList.remove('switch-settling');settling.delete(t);},145));
  }
  function block(d,e){
    blocked.push({id:d.id,action:d.action,label:d.action.closest('label'),x:e?.clientX??d.lastX,y:e?.clientY??d.lastY,expires:performance.now()+750});
    // At most the current pointer sequence (plus a possible second finger).
    if(blocked.length>3)blocked.shift();
  }
  function clear(d){
    if(gesture===d)gesture=null;
    d.observer.disconnect();
    try{if(d.action.hasPointerCapture(d.id))d.action.releasePointerCapture(d.id);}catch(_){}
    d.track.classList.remove('switch-held','switch-dragging');
    d.track.style.removeProperty('--switch-drag-x');d.track.style.removeProperty('--switch-drag-fill');
  }
  function cancel(e){const d=gesture;if(!d)return;block(d,e);clear(d);}
  function remember(d,e){
    d.lastX=e.clientX;d.lastY=e.clientY;
    d.trail.push({x:e.clientX*d.direction/d.scale,t:e.timeStamp});
    while(d.trail.length>2&&(d.trail.length>12||e.timeStamp-d.trail[0].t>80))d.trail.shift();
  }
  function update(d,e){
    if(disabled(d.action)){cancel(e);return false;}
    const dx=e.clientX-d.startX,dy=e.clientY-d.startY;
    remember(d,e);
    if(!d.dragging){
      if(Math.max(Math.abs(dx),Math.abs(dy))<5)return false;
      if(Math.abs(dy)>=Math.abs(dx)){cancel(e);return false;}
      d.dragging=true;d.track.classList.add('switch-dragging');
      try{d.action.setPointerCapture(d.id);}catch(_){}
    }
    d.position=Math.max(0,Math.min(1,d.initial+dx*d.direction/(d.scale*d.travel)));
    // Only the active control is written, with geometry cached at pointerdown.
    // The thumb and fill follow the real finger immediately, without a render
    // loop, layout reads, gradients sampled from an image, or WebGL contexts.
    d.track.style.setProperty('--switch-drag-x',(d.position*d.travel)+'px');
    d.track.style.setProperty('--switch-drag-fill',(d.position*100)+'%');
    return true;
  }
  document.addEventListener('pointerdown',e=>{
    const start=forPointer(e.target);
    if(gesture){
      // A second finger cancels the existing drag rather than stealing it.
      if(e.pointerId!==gesture.id&&e.pointerType==='touch'){
        cancel();if(start)block({id:e.pointerId,action:start.action,lastX:e.clientX,lastY:e.clientY},e);
      }
      return;
    }
    if(e.isPrimary===false)return;
    blocked=[];
    if(e.button!==0||!start||disabled(start.action))return;
    const {action,track}=start,css=getComputedStyle(track),rect=track.getBoundingClientRect();
    const travel=parseFloat(css.getPropertyValue('--switch-travel')),scale=rect.width/parseFloat(css.width);
    if(!(travel>0&&scale>0&&Number.isFinite(scale)))return;
    const initial=value(action)?1:0,direction=css.direction==='rtl'?-1:1;
    const d={id:e.pointerId,action,track,startX:e.clientX,startY:e.clientY,lastX:e.clientX,lastY:e.clientY,
      initial,position:initial,direction,travel,scale,dragging:false,trail:[{x:e.clientX*direction/scale,t:e.timeStamp}],observer:null};
    d.observer=new MutationObserver(()=>{if(gesture===d&&disabled(action))cancel();});
    d.observer.observe(action,{attributes:true,attributeFilter:['disabled','aria-disabled']});
    gesture=d;stopSettling(track);track.classList.add('switch-held');
  },{capture:true,passive:true});
  document.addEventListener('pointermove',e=>{
    const d=gesture;if(!d||e.pointerId!==d.id)return;
    update(d,e);
  },{capture:true,passive:true});
  document.addEventListener('pointerup',e=>{
    const d=gesture;if(!d||e.pointerId!==d.id)return;
    update(d,e);if(gesture!==d)return;
    if(!d.dragging){clear(d);return;} // a tap is still the native click
    const recent=d.trail[0],last=d.trail.at(-1),elapsed=last.t-recent.t;
    const speed=elapsed>0&&elapsed<=160?(last.x-recent.x)/elapsed:0;
    // Recent deliberate flicks take their direction, otherwise snap to nearest.
    const next=Math.abs(speed)>=.11&&Math.abs(last.x-recent.x)>=3?speed>0:d.position>=.5;
    block(d,e);gesture=null; // native click/change may re-render this row
    if(!disabled(d.action)&&next!==value(d.action)){
      // Call the original activation path exactly once; do not assign checked
      // or dispatch a duplicate change manually. Suppress the subsequent UA
      // click from the handled drag, but not this synchronous programmatic one.
      d.action.click();
    }
    clear(d);
    if(d.track.isConnected)settle(d.track);
  },{capture:true,passive:true});
  document.addEventListener('pointercancel',e=>{if(gesture?.id===e.pointerId)cancel(e);},{capture:true,passive:true});
  document.addEventListener('lostpointercapture',e=>{
    const d=gesture;if(!d||d.id!==e.pointerId)return;
    // Touch starts with implicit capture on the inner sheet-switch span.
    // Transferring that capture to its action button is not a cancellation.
    if(d.dragging&&e.target!==d.action&&d.action.hasPointerCapture(d.id))return;
    cancel(e);
  },{capture:true,passive:true});
  document.addEventListener('click',e=>{
    // Keyboard/assistive and programmatic clicks have no pointer click count.
    // They're never consumed, even immediately after a canceled drag.
    if(!e.isTrusted||e.detail===0)return;
    const now=performance.now();blocked=blocked.filter(b=>now<b.expires);
    const target=e.target?.closest?.(controls),i=blocked.findIndex(b=>
      (e.pointerId!==undefined&&e.pointerId===b.id)||target===b.action||
      (b.label&&b.label.contains(e.target))||(!b.action.isConnected&&Math.hypot(e.clientX-b.x,e.clientY-b.y)<24));
    if(i<0)return;
    // Native checkbox pre-activation is rolled back by preventDefault.
    blocked.splice(i,1);e.preventDefault();e.stopImmediatePropagation();
  },true);
  document.addEventListener('change',e=>{
    if(e.target.matches?.('input.setting-toggle,.eq-switch>input[type=checkbox]'))settle(trackOf(e.target));
  },true);
  window.addEventListener('blur',()=>cancel(),{passive:true});window.addEventListener('resize',()=>cancel(),{passive:true});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel();});
  // The actual upstream optical renderer is fetched locally only when a
  // mobile route first contains a switch; Windows and the home page don't load it.
  const loadGlass=()=>{
    if(!document.querySelector(controls))return;
    loader.disconnect();
    import('/js/vendor/ymm-liquid-glass-switch.js?v=1').then(m=>m.installYmmUpstreamSwitches()).catch(error=>console.warn('Liquid Glass Switch bundle unavailable; retaining native toggle',error));
  };
  const loader=new MutationObserver(loadGlass);
  const root=document.getElementById('app')||document.body,sheet=document.getElementById('sheet');
  loader.observe(root,{childList:true,subtree:true});
  if(sheet&&!root.contains(sheet))loader.observe(sheet,{childList:true,subtree:true});
  loadGlass();
})();
