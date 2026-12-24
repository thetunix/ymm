/* The alternative phone home. The host owns authentication, playback, likes,
   the station feed, and navigation; this component owns only its visible UI. */
(function (root) {
  'use strict';
  function mount(host, api) {
    const doc = host.ownerDocument, w = doc.defaultView;
    const reduce = w.matchMedia('(prefers-reduced-motion: reduce)');
    let live=true, wheelRequest=0, request=0, generation=0, artKey='', data=null, preview=null, selected=api.choice(), stations=[], waveArtists=[], wheelKey='', frame=0, timer=0, resizeTimer=0, busy=false, loading=true, failed=false, playPending=false;
    const avatars=new Map(), avatarRequests=new Map(), swatches=new Map(), cleanup=[];
    const timeline=!!w.CSS?.supports('animation-timeline: view(inline)');
    let centers=[], wheelWidth=0, wheelRise=0, previousVisible=new Set(), fingerDown=false;
    const svgNS='http://www.w3.org/2000/svg';
    // The enamel was baked from our own SVG into a pigment matte + a fixed
    // specular/shadow pass. Two cached textures replace 5 live masks, two
    // blurs and several gradients per station during a swipe.
    const el=(name, cls, label)=>{const a=doc.createElement(name);if(cls)a.className=cls;if(label)a.setAttribute('aria-label',label);return a;};
    const button=(cls,label)=>{const b=el('button',cls,label);b.type='button';return b;};
    const icon=(node,name)=>{node.innerHTML=api.icon(name);};
    const hook=(node,event,handler,opts)=>{node.addEventListener(event,handler,opts);cleanup.push(()=>node.removeEventListener(event,handler,opts));};
    const stage=el('section','wave-stage','Главная: Моя волна');stage.dataset.paused='true';
    const bg=el('div','wave-stage-back');bg.setAttribute('aria-hidden','true');
    const head=el('header','ws-head'), menu=button('ws-account','Настройки'), mark=el('span','ws-mark'), heading=el('strong'), search=button('ws-search','Поиск');
    heading.textContent='Моя волна';icon(mark,'wave');menu.append(mark);icon(search,'search');head.append(menu,heading,search);
    const hall=el('div','ws-hall'),title=button('ws-title','Открыть исполнителя'),titleText=el('span'),portrait=el('img','ws-portrait');
    portrait.alt='';portrait.hidden=true;portrait.decoding='async';title.append(titleText);
    const cover=button('ws-cover','Открыть плеер'), coverImg=el('img');coverImg.alt='';coverImg.decoding='async';cover.append(coverImg);
    hall.append(portrait,title,cover);
    const transport=el('div','ws-transport','Управление воспроизведением'),play=button('ws-play','Слушать'),track=button('ws-track','Открыть плеер'),trackName=el('span'),info=el('small'),like=button('ws-like','Нравится');
    // A real vector in both styles: clean tracks have no marker.
    info.className='ws-explicit';info.hidden=true;info.setAttribute('role','img');info.setAttribute('aria-label','Ненормативная лексика');
    const badge=doc.createElementNS(svgNS,'svg'),outline=doc.createElementNS(svgNS,'path'),markPath=doc.createElementNS(svgNS,'path');
    badge.setAttribute('viewBox','0 0 16 16');badge.setAttribute('aria-hidden','true');badge.setAttribute('focusable','false');
    outline.setAttribute('fill','none');outline.setAttribute('stroke','currentColor');outline.setAttribute('stroke-width','1.65');markPath.setAttribute('fill','currentColor');
    if(api.explicitWarning()){outline.setAttribute('d','M14 8a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z');markPath.setAttribute('d','M7.14 4.3h1.72l-.17 5.02H7.3zm.86 5.96a.97.97 0 1 0 0 1.94.97.97 0 0 0 0-1.94Z');}
    else{outline.setAttribute('d','M4.6 1.9h6.8a2.7 2.7 0 0 1 2.7 2.7v6.8a2.7 2.7 0 0 1-2.7 2.7H4.6a2.7 2.7 0 0 1-2.7-2.7V4.6a2.7 2.7 0 0 1 2.7-2.7Z');markPath.setAttribute('d','M5.35 4.25h5.35v1.52H7.05v1.45h3.05v1.48H7.05v1.52h3.72v1.53H5.35Z');}
    badge.append(outline,markPath);info.append(badge);track.append(trackName,info);transport.append(play,track,like);
    const caption=el('div','ws-caption'),notice=el('p','ws-notice'),retry=button('ws-retry','Повторить загрузку');retry.textContent='Попробовать ещё';retry.hidden=true;caption.append(notice,retry);
    const wheel=el('section','ws-wheel','Рекомендации и станции'),rail=el('div','ws-rail','Колесо рекомендаций');rail.setAttribute('role','group');rail.classList.toggle('ws-timeline',timeline);wheel.append(rail);
    stage.append(bg,head,hall,transport,caption,wheel);host.replaceChildren(stage);host.scrollTop=0;
    doc.documentElement.classList.add('ymm-wave-stage');
    const sessionOn=()=>live&&stage.isConnected;
    const frameNow=fn=>w.requestAnimationFrame(()=>{if(sessionOn())fn();});
    function setSrc(img, value) {if(value)img.setAttribute('src',api.image(value));else img.removeAttribute('src');}
    function getTrack(){return api.current()||(preview?.items||[])[0]||null;}
    function fit(){
      if(!sessionOn()||!title.clientWidth)return;
      const ww=title.clientWidth,hh=title.clientHeight;if(!hh)return;
      // The reference keeps a three-line name inside a compact block rather
      // than inflating every word to fill the whole gap above the cover.
      const block=Math.min(hh,stage.clientWidth*.48);
      let low=11,high=Math.min(116,ww*.245,hh*1.12),good=low;
      for(let i=0;i<7;i++){const n=(low+high)/2;titleText.style.fontSize=n+'px';
        if(titleText.scrollHeight<=block+1&&titleText.scrollWidth<=ww+1){good=n;low=n;}else high=n;}
      titleText.style.fontSize=Math.floor(good*10)/10+'px';
    }
    function loadPortrait(t,ticket){
      const fallback=[t.cutoutCover,t.artistList?.[0]?.cutoutCover], tried=new Set();
      const id=api.artistId(t);let lookedUp=false;
      function next(){
        if(ticket!==generation||!sessionOn())return;
        let src='';while(fallback.length&&!src){const raw=fallback.shift();if(!raw)continue;
          const candidate=api.image(raw);if(candidate&&!tried.has(candidate)&&candidate!==api.image(api.cover(t)||''))src=candidate;
        }
        if(!src){
          if(id&&!lookedUp){lookedUp=true;api.artistCutout(id).then(raw=>{if(raw){fallback.push(raw);next();}}).catch(()=>{});}
          return;
        }
        tried.add(src);const candidate=new w.Image();candidate.decoding='async';
        candidate.onload=()=>{if(ticket!==generation||!sessionOn())return;portrait.src=src;portrait.hidden=false;stage.classList.add('is-portrait');fit();};
        candidate.onerror=next;candidate.src=src;
      }
      next();
    }
    function palette(value,ticket,preferred){
      if(ticket!==generation||!sessionOn()||!value)return;
      const rgb=value.map(x=>Math.max(0,Math.min(255,Number(x)||0)));
      const hi=Math.max(...rgb),lo=Math.min(...rgb),chroma=hi-lo;
      const vivid=chroma>58&&hi>70,base=vivid?rgb.map(c=>Math.round(c*.67+12)):rgb.map(c=>Math.round(c*.16+18));
      const key=vivid&&preferred?'#ffffff':'#ffed00';
      stage.style.setProperty('--stage-light',base.join(','));stage.style.setProperty('--stage-ink',key);api.top('rgb('+base.join(',')+')');
    }
    function status(){
      const t=data,current=api.current(),same=!!(t&&current&&String(t.id)===String(current.id)),playing=same&&api.playing(),on=!!(t&&api.liked(t));
      const playLabel=playing?'Пауза':'Слушать';if(play.getAttribute('aria-label')!==playLabel||!play.firstChild){play.setAttribute('aria-label',playLabel);icon(play,playing?'pause':'play');}
      stage.dataset.paused=String(!playing);
      if(like.getAttribute('aria-pressed')!==String(on)){like.setAttribute('aria-pressed',String(on));like.setAttribute('aria-label',on?'Убрать из «Мне нравится»':'Нравится');icon(like,on?'heartf':'heart');}
      if(!like.firstChild)icon(like,'heart');
      play.disabled=(!t&&loading)||busy;track.disabled=(!t&&loading)||busy;cover.disabled=(!t&&loading)||busy;like.disabled=!t;
      if(t&&on){caption.classList.remove('is-spark');notice.textContent='♥  Из вашей коллекции';}
      else if(t&&selected?.id&&selected.id!=='user:onyourwave'){caption.classList.remove('is-spark');notice.textContent='Волна: '+(selected.name||'выбранная станция');}
      else if(t){caption.classList.add('is-spark');notice.textContent='✦';}
      else {caption.classList.remove('is-spark');notice.textContent=loading?'Подбираем музыку…':(failed?'Не удалось загрузить рекомендации':'Пока нет рекомендаций');}
      if(!t)trackName.textContent=loading?'Подбираем музыку':'Включить волну';
      retry.hidden=!!t||loading;info.hidden=!t?.explicit;
    }
    function refresh(){
      if(!sessionOn())return;
      const t=getTrack(),key=t?[t.id,api.cover(t),t.artist,t.title,t.cutoutCover,t.artistList?.[0]?.cutoutCover,t.explicit].join('|'):'none';data=t;
      if(key===artKey){status();return;}
      artKey=key;const ticket=++generation;portrait.hidden=true;portrait.removeAttribute('src');stage.classList.remove('is-portrait');
      let artist=t?.artist||((t?.artists||[]).join(', '))||'Моя волна';
      titleText.textContent=artist;title.dataset.oneWord=String(!/\s/.test(artist));title.disabled=!t||!api.artistId(t);title.setAttribute('aria-label','Открыть исполнителя: '+artist);
      trackName.textContent=t?.title||(loading?'Подбираем музыку':'Включить волну');track.title=t?.title||'Включить волну';track.setAttribute('aria-label',t?'Открыть плеер: '+t.title+(t.explicit?', ненормативная лексика':''):'Открыть плеер');
      coverImg.onerror=()=>{coverImg.onerror=null;coverImg.src=api.image('/img/track-fallback.png');};
      setSrc(coverImg,t?(api.cover(t)||'/img/track-fallback.png'):'/img/vibe-cover.png');
      stage.style.removeProperty('--stage-light');stage.style.removeProperty('--stage-ink');api.top('#222f3f');
      if(t){
        const src=api.cover(t),solo=(!t.artistList||t.artistList.length<=1)&&(!t.artists||t.artists.length<=1);
        if(src)api.color(src,rgb=>palette(rgb,ticket,solo));
        loadPortrait(t,ticket);
      }
      if(!reduce.matches){titleText.classList.remove('ws-content-change');void titleText.offsetWidth;titleText.classList.add('ws-content-change');}
      fit();frameNow(fit);status();
    }
    function uniqueCards(){
      const local=[],seen=new Set();const add=s=>{if(!s||!s.name||!s.id||seen.has(String(s.id)))return;seen.add(String(s.id));local.push(s);};
      const real=stations.filter(x=>x.wheelSource||x.type!=='track'&&x.id!=='user:onyourwave');
      if(real.some(x=>x.wheelSource)){
        real.forEach(add);
        if(!local.some(s=>s.type==='return'))local.unshift({id:'.usual',type:'action',name:'Назад к привычному'});
        if(!local.some(s=>s.id==='.shake'))local.splice(Math.min(1,local.length),0,{id:'.shake',type:'action',name:'Встряхнуть Мою волну'});
        return local.slice(0,62);
      }
      add({id:'.shake',type:'action',name:'Встряхнуть Мою волну',glyph:'shuffle'});
      add({id:'.usual',type:'action',name:'Назад к привычному',glyph:'back'});
      const head=real.slice(0,4);
      if(head.some(x=>x.type==='artist'))head.forEach(add);
      else {add(head[0]);add(waveArtists[0]);add(head[1]);add(waveArtists[1]);head.slice(2).forEach(add);}
      [...real.slice(4),...waveArtists].forEach(add);
      return local.slice(0,62);
    }
    // With scroll timelines the compositor keeps the arc attached to native
    // scrolling (including inertial flings): zero JS paint/style writes per tick.
    // Older engines get two direct layer transforms only for visible cards.
    function arc(){
      if(!sessionOn()||timeline||reduce.matches||!centers.length)return;
      const mid=rail.scrollLeft+wheelWidth/2, step=rail._step||1;
      const nearest=Math.round((mid-centers[0]._mid)/step),vis=new Set();
      for(let i=Math.max(0,nearest-3);i<Math.min(centers.length,nearest+4);i++){
        const card=centers[i],x=Math.max(-2.2,Math.min(2.2,(card._mid-mid)/step));vis.add(card);
        const dy=Math.round(Math.abs(x)**1.5*wheelRise),t='translate3d(0,'+dy+'px,0)';
        if(card._face.style.transform!==t)card._face.style.transform=t;
        if(card._surface){const rot='perspective(610px) rotateY('+(x*5.2).toFixed(1)+'deg) rotate('+(x*1.35).toFixed(1)+'deg)';if(rot!==card._tilt){card._surface.style.transform=rot;card._tilt=rot;}}
      }
      for(const c of previousVisible)if(!vis.has(c)){c._face.style.removeProperty('transform');c._surface?.style.removeProperty('transform');c._tilt='';}
      previousVisible=vis;
    }
    function measureWheel(){centers=Array.from(rail.children);if(!centers.length)return;wheelWidth=rail.clientWidth;wheelRise=Math.min(20,stage.clientHeight*.024);for(const c of centers)c._mid=c.offsetLeft+c.offsetWidth/2;
      rail._step=centers[1]?Math.abs(centers[1]._mid-centers[0]._mid):centers[0].offsetWidth;arc();}
    function declaredColour(value){
      let v=String(value||'').trim();if(/^[\da-f]{6}$/i.test(v))v='#'+v;
      if(!/^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\))$/i.test(v)||!w.CSS?.supports('color',v))return '';
      let rgb;if(v[0]==='#'){let hex=v.slice(1);if(hex.length<=4)hex=Array.from(hex,ch=>ch+ch).join('');if(hex.length===8&&parseInt(hex.slice(6),16)<80)return '';rgb=[0,2,4].map(i=>parseInt(hex.slice(i,i+2),16));}
      else{const values=v.match(/[\d.]+%?/g)||[];if(values[3]&&parseFloat(values[3])/(values[3].endsWith('%')?100:1)<.32)return '';rgb=values.slice(0,3).map(n=>parseFloat(n)*(n.endsWith('%')?2.55:1));}
      if(rgb.length!==3||!rgb.every(Number.isFinite))return '';const peak=Math.max(...rgb),min=Math.min(...rgb),d=peak-min;
      if(d<9)return ''; // A black placeholder is not an authoritative accent.
      if(peak>=217&&min/peak<.30)return v;
      // Preserve the supplied hue, but illuminate dark station metadata as
      // pigmented enamel instead of rendering a nearly black disc.
      const light=Math.max(227,peak),floor=Math.min(35,min/peak*light);
      return 'rgb('+rgb.map(ch=>Math.round(floor+(ch-min)/d*(light-floor))).join(',')+')';
    }
    function stableHue(id){const tones=['#e2076b','#134df3','#006d9c','#18a420','#b52fce','#ed6403','#007e82'];let k=0;for(const c of String(id))k=(k*31+c.charCodeAt(0))>>>0;return tones[k%tones.length];}
    function sampleArt(img){
      try{const c=doc.createElement('canvas');c.width=c.height=18;const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(img,0,0,18,18);const pixels=g.getImageData(0,0,18,18).data,bins=Array.from({length:18},()=>[0,0,0,0]);
        for(let i=0;i<pixels.length;i+=4){const r=pixels[i],gr=pixels[i+1],b=pixels[i+2],a=pixels[i+3]/255,hi=Math.max(r,gr,b),lo=Math.min(r,gr,b),diff=hi-lo;if(a<.58||diff<22||hi<48)continue;
          const h=((hi===r?(gr-b)/diff:hi===gr?(b-r)/diff+2:(r-gr)/diff+4)+6)%6,score=a*diff*hi/255,v=bins[Math.floor(h*3)%18];v[0]+=score;v[1]+=score*r;v[2]+=score*gr;v[3]+=score*b;}
        const win=bins.reduce((a,b)=>a[0]>b[0]?a:b);if(!win[0])return '';const v=win.slice(1).map(x=>x/win[0]),hi=Math.max(...v),lo=Math.min(...v);
        return 'rgb('+v.map(n=>Math.round(9+(n-lo)*229/(hi-lo))).join(',')+')';
      }catch(_){return '';}
    }
    function artistPicture(id){const key=String(id);if(avatars.has(key))return Promise.resolve(avatars.get(key));if(!avatarRequests.has(key)){
      const job=Promise.resolve().then(()=>api.artistPhoto(key)).then(src=>{if(live)avatars.set(key,src||'');return src||'';}).catch(()=>'').finally(()=>avatarRequests.delete(key));avatarRequests.set(key,job);}
      return avatarRequests.get(key);
    }
    // Do not fetch a whole page of portraits on entry. Only actual visible
    // stations (and their immediate neighbours) hydrate; repeated copies share
    // one account-scoped artist request.
    const stationsInView=typeof w.IntersectionObserver==='function'?new w.IntersectionObserver(entries=>{
      for(const e of entries)if(e.isIntersecting){stationsInView.unobserve(e.target);e.target._loadPicture?.();}
    },{root:rail,rootMargin:'0px 55%'}):null;
    // Do not keep animation timelines active for twenty off-screen stations.
    const near=timeline&&typeof w.IntersectionObserver==='function'?new w.IntersectionObserver(entries=>{
      for(const entry of entries)entry.target.classList.toggle('ws-near',entry.isIntersecting);
    },{root:rail,rootMargin:'0px 55%'}):null;
    function selectButton(card,s){
      card.classList.toggle('is-artist',s.type==='artist');card.classList.toggle('is-action',s.type==='action'||s.type==='return');if(s.unavailable){card.setAttribute('aria-disabled','true');card.title='Эта рекомендация пока не поддерживается текущим плеером';}
      const face=el('span','ws-station-face'),art=el('span','ws-station-art'),caption=el('b','ws-station-name');caption.textContent=s.name;card.dataset.station=s.id;if(!card.hasAttribute('aria-hidden'))card.dataset.id=s.id;
      if(s.type==='artist'&&/^\S{10,}$/u.test(String(s.name).trim()))caption.classList.add('ws-station-mononym');
      const explicit=declaredColour(s.color);
      if(s.type==='action'||s.type==='return'){
        const src=s.wheelArt?.[0]?.url||api.actionArt(s.id==='.usual'||s.type==='return')[0],mark=el('img');mark.alt='';mark.onerror=()=>mark.remove();setSrc(mark,src);art.append(mark);
      }else {
        const surface=el('span','ws-station-surface');const coat=el('span','ws-station-coat');coat.setAttribute('aria-hidden','true');surface.append(coat);face.append(surface);card._surface=surface;card.style.setProperty('--c',explicit||stableHue(s.id));card.dataset.palette=explicit?'station':'fallback';
        const official=Boolean(s.wheelSource),sources=(s.wheelArt||[]).filter(a=>a.kind===(s.type==='artist'?'portrait':'agent')).map(a=>a.url);
        const legacyPortrait=!official&&s.type==='artist'?s.image:'';
        const fallback=()=>{art.replaceChildren();if(s.type==='artist'){const m=el('span','ws-station-initial');m.textContent=String(s.name).trim().slice(0,1);art.append(m);}};
        const picture=src=>{if(!src)return fallback();const pic=el('img');pic.alt='';pic.decoding='async';pic.loading='lazy';
          pic.onload=()=>{if(!live||explicit)return;let col=swatches.get(src);if(col===undefined){col=sampleArt(pic);swatches.set(src,col);}if(col){card.style.setProperty('--c',col);card.dataset.palette='artwork';}};
          pic.onerror=()=>{if(sources.length)picture(sources.shift());else fallback();};setSrc(pic,src);art.replaceChildren(pic);};
        if(sources.length)picture(sources.shift());else if(legacyPortrait)picture(legacyPortrait);else if(official||s.type!=='artist')fallback();else{
          fallback();const id=String(s.tag||s.id.slice(s.id.indexOf(':')+1));
          card._loadPicture=()=>{if(!live||!card.isConnected)return;artistPicture(id).then(src=>{if(src&&sessionOn()&&card.isConnected)picture(src);});};
          if(stationsInView)stationsInView.observe(card);else frameNow(card._loadPicture);
        }
      }
      face.append(art);
      if(s.type==='artist'){const k=el('small');k.textContent=s.artistCaption||'Артист';face.append(k);}
      face.append(caption);card.append(face);card._face=face;if(s.type!=='action'&&s.type!=='return'&&!card.hasAttribute('aria-hidden'))card.setAttribute('aria-pressed',String(selected?.id===s.id));
    }
    function drawWheel(){
      if(!sessionOn())return;
      const cards=uniqueCards(),key=cards.map(s=>s.id+'|'+s.name+'|'+(s.image||'')+'|'+(s.color||'')+'|'+JSON.stringify([s.type,s.artistCaption,s.unavailable,s.target,s.wheelArt])).join('~');
      if(key===wheelKey){for(const card of rail.children)if(!card.classList.contains('is-action')&&!card.hasAttribute('aria-hidden'))card.setAttribute('aria-pressed',String(card.dataset.station===selected?.id));return;}
      const old=rail.children.length?Array.from(rail.children).reduce((a,c)=>Math.abs(c._mid-rail.scrollLeft-rail.clientWidth/2)<Math.abs(a._mid-rail.scrollLeft-rail.clientWidth/2)?c:a).dataset.station:null;
      const hasData=cards.some(c=>c.type!=='action');wheelKey=key;stationsInView?.disconnect();near?.disconnect();rail.replaceChildren();
      const pad=cards.length>1?cards.length:0;
      function put(s,i,ghost){const card=button('ws-station',s.type==='artist'?'Волна по исполнителю '+s.name:s.name);
        if(ghost){card.setAttribute('aria-hidden','true');card.tabIndex=-1;card.addEventListener('mousedown',e=>e.preventDefault());}
        card.style.zIndex=String(60-rail.childElementCount);card.dataset.n=String(i);selectButton(card,s);rail.append(card);if(near)near.observe(card);else if(timeline)card.classList.add('ws-near');}
      if(pad)cards.slice(-pad).forEach((s,j)=>put(s,cards.length-pad+j,true));
      cards.forEach((s,i)=>put(s,i,false));
      if(pad)cards.slice(0,pad).forEach((s,j)=>put(s,j,true));
      rail._pad=pad;rail._count=cards.length;measureWheel();let ix=cards.findIndex(s=>s.id===old);
      if(!hasData||ix<0||(old==='.shake'||old==='.usual')&&!rail.dataset.interacted)ix=hasData?Math.min(cards.findIndex(c=>c.type!=='action')+1,cards.length-1):0;
      const first=rail.children[pad+ix];if(first)rail.scrollLeft=first._mid-rail.clientWidth/2;arc();
    }
    function getArtists(items){const seen=new Set(),out=[];
      for(const t of items||[]){for(const a of t.artistList||[]){if(!a.id||!a.name||seen.has(String(a.id)))continue;seen.add(String(a.id));out.push({id:'artist:'+a.id,type:'artist',name:a.name,image:a.cover||'',color:a.color||''});}
        if(!t.artistList?.length&&api.artistId(t)&&t.artist&&!seen.has(String(api.artistId(t)))){seen.add(String(api.artistId(t)));out.push({id:'artist:'+api.artistId(t),type:'artist',name:t.artist,image:api.avatar(t)||''});}}
      return out;
    }
    async function fetchChoice(choice,playIt){
      const epoch=++request,changed=selected?.id!==choice.id;selected=choice;if(changed)loadStations();loading=true;failed=false;preview=null;busy=playIt;refresh();drawWheel();
      try{
        const batch=await api.fetch(choice);if(!sessionOn()||epoch!==request)return;
        preview={items:Array.isArray(batch?.items)?batch.items:[],station:batch?.station||choice.id,batchId:batch?.batchId||''};
        if(!api.current()&&preview.items[0])artKey='';
        if(!waveArtists.length&&preview.items.length)waveArtists=getArtists(preview.items);
        if((playIt||playPending)&&preview.items.length){playPending=false;api.start(preview,choice);}
      }catch(_){if(epoch===request)failed=true;}
      finally{if(sessionOn()&&epoch===request){loading=false;busy=false;playPending=false;refresh();drawWheel();}}
    }
    function playOrOpen(showPlayer){
      const current=api.current();
      if(current){if(showPlayer)api.openPlayer();else api.toggle();return;}
      if(preview?.items?.length){api.start(preview,selected);refresh();if(showPlayer)api.openPlayer();return;}
      if(loading){playPending=true;return;}fetchChoice(selected,true);
    }
    // Process only user-authorized motion while the stage is visible. Two
    // impulses suppress ordinary handling; never retain or transmit samples.
    if(api.motionOn()&&'DeviceMotionEvent' in w){
      let prior=null,hit=0,last=0;
      hook(w,'devicemotion',e=>{if(!sessionOn()||doc.hidden||doc.querySelector('#full.on')||busy){prior=null;hit=0;return;}
        const a=e.accelerationIncludingGravity||e.acceleration;if(!a||![a.x,a.y,a.z].every(Number.isFinite))return;
        const now=Date.now(),v=[a.x,a.y,a.z];const d=prior?Math.hypot(...v.map((n,i)=>n-prior[i])):0;prior=v;
        if(d>18&&now-last>1800){if(hit&&now-hit<550&&now-hit>42){hit=0;last=now;fetchChoice(selected,true);}else if(!hit||now-hit>550)hit=now;}
      },{passive:true});
    }
    hook(menu,'click',api.settings);hook(search,'click',api.search);
    hook(title,'click',()=>{if(data&&api.artistId(data))api.openArtist(api.artistId(data));});
    hook(play,'click',()=>playOrOpen(false));hook(cover,'click',()=>playOrOpen(true));hook(track,'click',()=>playOrOpen(true));
    hook(like,'click',async()=>{if(!data||like.disabled)return;like.disabled=true;const t=data;await api.like(t,!api.liked(t));if(sessionOn()){like.disabled=false;refresh();}});
    hook(retry,'click',()=>fetchChoice(selected,false));
    hook(rail,'click',e=>{const b=e.target.closest('.ws-station');if(!b)return;const s=uniqueCards().find(x=>x.id===b.dataset.station);if(!s)return;rail.dataset.interacted='1';
      if(s.unavailable)return;
      if(s.type==='setting'){api.settings();return;}
      if(s.type==='album'){api.openAlbum(s.albumId);return;}
      if(s.type==='promo'){const [kind,target]=String(s.target||'').split(':');if(kind==='album')api.openAlbum(target);else if(kind==='artist')api.openArtist(target);return;}
      const target=s.id==='.usual'||s.type==='return'?api.standard():(s.id==='.shake'?selected:s);if(s.id!=='.shake')api.saveChoice(target);
      fetchChoice(target,true);});
    function settleWheel(){if(fingerDown||!rail._pad||!sessionOn())return;
      const anchor=rail.children[rail._pad]._mid-rail.clientWidth/2,step=rail._step||1,n=rail._count,relative=Math.round((rail.scrollLeft-anchor)/step);
      if(relative<0||relative>=n){const normal=((relative%n)+n)%n;rail.scrollLeft+=(normal-relative)*step;arc();}}
    const nativeEnd='onscrollend' in rail;
    if(nativeEnd)hook(rail,'scrollend',settleWheel,{passive:true});
    if(!timeline||!nativeEnd)hook(rail,'scroll',()=>{
      if(!timeline&&!reduce.matches&&!frame)frame=w.requestAnimationFrame(()=>{frame=0;arc();});
      if(!nativeEnd){w.clearTimeout(timer);timer=w.setTimeout(settleWheel,220);}
    },{passive:true});
    hook(rail,'pointerdown',()=>{fingerDown=true;rail.dataset.interacted='1';},{passive:true});
    const up=()=>{fingerDown=false;};hook(w,'pointerup',up,{passive:true});hook(w,'pointercancel',up,{passive:true});
    hook(reduce,'change',()=>{for(const card of previousVisible){card._face.style.removeProperty('transform');card._surface?.style.removeProperty('transform');card._tilt='';}previousVisible.clear();arc();});
    hook(rail,'keydown',e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();
      const a=Array.from(rail.querySelectorAll('.ws-station:not([aria-hidden])')),i=Math.max(0,a.indexOf(doc.activeElement));const k=e.key==='Home'?0:e.key==='End'?a.length-1:(i+(e.key==='ArrowRight'?1:-1)+a.length)%a.length;
      a[k]?.focus({preventScroll:true});if(a[k])rail.scrollTo({left:a[k]._mid-rail.clientWidth/2,behavior:reduce.matches?'auto':'smooth'});});
    // Native scrolling on the station row; only a deliberate swipe on the
    // performer area changes tracks. Do not steal iOS' screen-edge Back.
    let touch=null,suppress=0;
    hook(hall,'touchstart',e=>{const p=e.touches[0];touch=e.touches.length===1&&p.clientX>24&&p.clientX<w.innerWidth-24?[p.clientX,p.clientY]:null;},{passive:true});
    hook(hall,'touchend',e=>{if(!touch)return;const p=e.changedTouches[0],dx=p.clientX-touch[0],dy=p.clientY-touch[1];touch=null;
      if(!api.current())return;if(Math.abs(dx)>58&&Math.abs(dx)>Math.abs(dy)*1.5){suppress=Date.now()+320;api.skip(dx<0);}
      else if(dy < -65&&Math.abs(dy)>Math.abs(dx)*1.4){suppress=Date.now()+320;api.openPlayer();}},{passive:true});
    hook(hall,'touchcancel',()=>{touch=null;},{passive:true});
    hook(hall,'click',e=>{if(Date.now()<suppress){e.preventDefault();e.stopImmediatePropagation();}},true);
    hook(w,'resize',()=>{w.clearTimeout(resizeTimer);resizeTimer=w.setTimeout(()=>{if(sessionOn()){fit();measureWheel();}},70);});
    if(doc.fonts?.load)Promise.all([doc.fonts.load('700 18px "YSMusic-HeadlineBold"'),doc.fonts.ready]).then(()=>{if(sessionOn())fit();}).catch(()=>{});
    function loadStations(){const seq=++wheelRequest;api.stations(selected.id).then(s=>{if(sessionOn()&&seq===wheelRequest){stations=Array.isArray(s)?s:[];drawWheel();}}).catch(()=>{});}
    loadStations();
    refresh();drawWheel();fetchChoice(selected,false);
    return {refresh, destroy(){if(!live)return;live=false;request++;generation++;cleanup.forEach(fn=>fn());stationsInView?.disconnect();near?.disconnect();w.cancelAnimationFrame(frame);w.clearTimeout(timer);w.clearTimeout(resizeTimer);doc.documentElement.classList.remove('ymm-wave-stage');}};
  }
  root.ymmMobileHomeStage={mount};
})(window);
