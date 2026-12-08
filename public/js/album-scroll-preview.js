(function(){
  const panel=document.getElementById('main');
  const scroller=document.getElementById('content');
  if(!panel||!scroller)return;

  const desktop=window.matchMedia('(min-width:900px)');
  const preview=document.createElement('div');
  preview.className='album-scroll-preview';
  preview.hidden=true;
  preview.setAttribute('aria-hidden','true');
  const image=document.createElement('img');
  image.alt='';
  preview.appendChild(image);
  panel.appendChild(preview);

  function nextCover(viewport){
    let next=null;
    for(const cover of scroller.querySelectorAll('.album-card .card-art,.feed-release-art,.art-release-art')){
      const bounds=cover.getBoundingClientRect();
      if(bounds.width<=0||bounds.height<=0||bounds.bottom<=viewport.top)continue;
      const row=cover.closest('.row,.album-related-row');
      const clip=row?row.getBoundingClientRect():viewport;
      const left=Math.max(viewport.left,clip.left,bounds.left);
      const right=Math.min(viewport.right,clip.right,bounds.right);
      if(right-left<Math.min(24,bounds.width))continue;
      // The real artwork is already visible at the bottom of the panel.
      if(bounds.top<viewport.bottom&&bounds.bottom>viewport.bottom)return null;
      if(bounds.top>=viewport.bottom&&(!next||bounds.top<next.bounds.top)){
        next={cover,bounds,left,right};
      }
    }
    return next;
  }

  let frame=0;
  function refresh(){
    frame=0;
    const canScroll=desktop.matches&&scroller.scrollHeight-scroller.clientHeight-scroller.scrollTop>2;
    const next=canScroll&&nextCover(scroller.getBoundingClientRect());
    if(!next){preview.hidden=true;return;}
    const panelLeft=panel.getBoundingClientRect().left+panel.clientLeft;
    const coverImage=next.cover.querySelector('img:not([hidden])');
    const src=coverImage&&(coverImage.currentSrc||coverImage.getAttribute('src'));
    if(src&&image.getAttribute('src')!==src)image.setAttribute('src',src);
    if(!src)image.removeAttribute('src');
    image.hidden=!src;
    preview.style.setProperty('--preview-left',(next.left-panelLeft)+'px');
    preview.style.setProperty('--preview-width',(next.right-next.left)+'px');
    preview.hidden=false;
  }
  function schedule(){
    if(!desktop.matches){preview.hidden=true;return;}
    if(!frame)frame=requestAnimationFrame(refresh);
  }

  scroller.addEventListener('scroll',schedule,{capture:true,passive:true});
  scroller.addEventListener('load',schedule,true);
  window.addEventListener('resize',schedule);
  desktop.addEventListener('change',schedule);
  new MutationObserver(schedule).observe(scroller,{childList:true,subtree:true});
  schedule();
})();
