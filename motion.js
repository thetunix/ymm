'use strict';
// All content is visible without JS. Reduced motion also disables pointer tilt and the scroll playhead.
(()=>{
  const reduced=matchMedia('(prefers-reduced-motion: reduce)'),fine=matchMedia('(hover: hover) and (pointer: fine)');
  const root=document.documentElement,frame=document.querySelector('.feature-stage'),rule=document.querySelector('.signal-rule');
  const progress=document.querySelector('.page-progress i');let observer,raf=0,tiltFrame=0,active=false;
  const targets=()=>Array.from(document.querySelectorAll('.section-top,.pick,#library .explain,#library .app,#lyrics>.label,#lyrics>h2,#lyrics>p,#player,#download>.label,#download>h2,.grid a,#faq'));
  const position=()=>{
    raf=0;if(!active)return;
    const wh=window.innerHeight,h=Math.max(1,root.scrollHeight-wh),y=Math.max(0,window.scrollY);
    progress.style.transform='scaleX('+Math.min(1,y/h)+')';
    const b=rule.getBoundingClientRect();const v=Math.max(0,Math.min(1,(wh*.95-b.top)/Math.max(1,wh*.56)));
    rule.style.setProperty('--trace',String(1-v));
  };
  const scroll=()=>{if(!raf)raf=requestAnimationFrame(position)};
  const resetTilt=()=>{cancelAnimationFrame(tiltFrame);tiltFrame=0;frame.style.removeProperty('--tilt-x');frame.style.removeProperty('--tilt-y')};
  function tilt(e){
    if(!active||!fine.matches||e.pointerType!=='mouse'||tiltFrame)return;
    const x=e.clientX,y=e.clientY;
    tiltFrame=requestAnimationFrame(()=>{tiltFrame=0;const r=frame.parentElement.getBoundingClientRect(),ar=frame.offsetWidth,off=frame.getBoundingClientRect();
      if(!r.width||!ar)return;
      const nx=Math.max(-.5,Math.min(.5,(x-off.left)/ar-.5)),ny=Math.max(-.5,Math.min(.5,(y-off.top)/frame.offsetHeight-.5));
      frame.style.setProperty('--tilt-x',(-ny*4).toFixed(2)+'deg');frame.style.setProperty('--tilt-y',(nx*4.8).toFixed(2)+'deg');
    });
  }
  function setup(){
    observer?.disconnect();active=!reduced.matches&&'IntersectionObserver' in window;root.classList.toggle('has-motion',active);
    removeEventListener('scroll',scroll);removeEventListener('resize',scroll);
    for(const n of targets())n.classList.remove('reveal-pending');
    if(!active){progress.style.removeProperty('transform');rule.style.removeProperty('--trace');resetTilt();return}
    observer=new IntersectionObserver(entries=>{
      for(const entry of entries)if(entry.isIntersecting){
        entry.target.classList.remove('reveal-pending');observer.unobserve(entry.target);
      }
    },{threshold:.035,rootMargin:'0px 0px -14px'});
    for(const n of targets()){
      if(n.classList.contains('pick')||n.closest('.grid'))n.style.setProperty('--arrive',(Array.from(n.parentElement.children).indexOf(n)%5)*42+'ms');
      if(n.getBoundingClientRect().top>window.innerHeight-12){n.classList.add('reveal','reveal-pending');observer.observe(n)}
    }
    addEventListener('scroll',scroll,{passive:true});addEventListener('resize',scroll,{passive:true});scroll();
  }
  frame.addEventListener('pointermove',tilt,{passive:true});frame.addEventListener('pointerleave',resetTilt,{passive:true});
  // Tab navigation should never land on a visually pending control.
  document.addEventListener('focusin',e=>e.target.closest?.('.reveal-pending')?.classList.remove('reveal-pending'));
  fine.addEventListener('change',resetTilt);reduced.addEventListener('change',setup);setup();
})();
