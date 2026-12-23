/* The alternative phone home. The host owns authentication, playback, likes,
   the station feed, and navigation; this component owns only its visible UI. */
(function (root) {
  'use strict';
  function mount(host, api) {
    const doc = host.ownerDocument, w = doc.defaultView;
    const reduce = w.matchMedia('(prefers-reduced-motion: reduce)');
    let live=true, request=0, generation=0, artKey='', data=null, preview=null, selected=api.choice(), stations=[], waveArtists=[], wheelKey='', frame=0, timer=0, resizeTimer=0, busy=false, loading=true, failed=false, playPending=false;
    const portraits=new Map(), cleanup=[];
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
    info.textContent='ⓘ';info.setAttribute('aria-hidden','true');track.append(trackName,info);transport.append(play,track,like);
    const caption=el('div','ws-caption'),notice=el('p','ws-notice'),retry=button('ws-retry','Повторить загрузку');retry.textContent='Попробовать ещё';retry.hidden=true;caption.append(notice,retry);
    const wheel=el('section','ws-wheel','Рекомендации и станции'),rail=el('div','ws-rail','Колесо рекомендаций');rail.setAttribute('role','group');wheel.append(rail);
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
    function portraitSrc(raw,id,ticket) {
      if(!raw||ticket!==generation||!sessionOn())return;
      const src=api.image(raw);if(!src||src===api.image(api.cover(data)||''))return;
      portrait.onload=()=>{if(ticket!==generation||!sessionOn())return;stage.classList.add('is-portrait');portrait.hidden=false;fit();};
      portrait.onerror=()=>{if(ticket!==generation||!sessionOn())return;portrait.hidden=true;stage.classList.remove('is-portrait');fit();};
      setSrc(portrait,raw);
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
      retry.hidden=!!t||loading;info.hidden=!t;
    }
    function refresh(){
      if(!sessionOn())return;
      const t=getTrack(),key=t?String(t.id)+'|'+api.cover(t)+'|'+(t.artist||''):'none';data=t;
      if(key===artKey){status();return;}
      artKey=key;const ticket=++generation;portrait.onload=portrait.onerror=null;portrait.hidden=true;portrait.removeAttribute('src');stage.classList.remove('is-portrait');
      let artist=t?.artist||((t?.artists||[]).join(', '))||'Моя волна';
      titleText.textContent=artist;title.dataset.oneWord=String(!/\s/.test(artist));title.disabled=!t||!api.artistId(t);title.setAttribute('aria-label','Открыть исполнителя: '+artist);
      trackName.textContent=t?.title||(loading?'Подбираем музыку':'Включить волну');track.title=t?.title||'Включить волну';
      coverImg.onerror=()=>{coverImg.onerror=null;coverImg.src=api.image('/img/track-fallback.png');};
      setSrc(coverImg,(t&&api.cover(t))||'/img/vibe-cover.png');
      stage.style.removeProperty('--stage-light');stage.style.removeProperty('--stage-ink');api.top('#222f3f');
      if(t){
        const src=api.cover(t),id=api.artistId(t),solo=(!t.artistList||t.artistList.length<=1)&&(!t.artists||t.artists.length<=1);
        if(src)api.color(src,rgb=>palette(rgb,ticket,solo));
        if(solo&&id){const direct=api.avatar(t)||portraits.get(String(id));
          if(direct)portraitSrc(direct,id,ticket);
          else if(!portraits.has(String(id))){api.artistPhoto(id).then(raw=>{if(!live)return;portraits.set(String(id),raw||'');if(raw)portraitSrc(raw,id,ticket);}).catch(()=>{});}
        }
      }
      if(!reduce.matches){titleText.classList.remove('ws-content-change');void titleText.offsetWidth;titleText.classList.add('ws-content-change');}
      fit();frameNow(fit);status();
    }
    function uniqueCards(){
      const local=[],seen=new Set();const add=s=>{if(!s||!s.name||!s.id||seen.has(String(s.id))||s.type==='track')return;seen.add(String(s.id));local.push(s);};
      const realArtists=stations.filter(x=>x.type==='artist'),topics=stations.filter(x=>!['track','artist'].includes(x.type)&&x.id!=='user:onyourwave');
      for(const s of realArtists.slice(0,2))add(s);
      for(const s of waveArtists.slice(0,2))add(s);
      for(const s of topics.slice(0,2))add(s);
      add({id:'.shake',type:'action',name:'Встряхнуть Мою волну',glyph:'shuffle'});
      add({id:'.usual',type:'action',name:'Назад к привычному',glyph:'back'});
      for(const s of [...topics.slice(2),...realArtists.slice(2),...waveArtists.slice(2)])add(s);
      return local.slice(0,24);
    }
    function arc(){
      if(!sessionOn())return;const mid=rail.scrollLeft+rail.clientWidth/2, step=(rail._step||100);
      for(const card of rail.children){const p=(card._mid-mid)/step;if(Math.abs(p)>3.6&&card._outside)continue;
        card._outside=Math.abs(p)>3.6;const amount=Math.max(-2.2,Math.min(2.2,p));
        card.style.setProperty('--arc',Math.round(Math.abs(amount)**1.5*Math.min(20,stage.clientHeight*.024))+'px');
        card.style.setProperty('--angle',(amount*4).toFixed(2)+'deg');}
    }
    function measureWheel(){const cards=Array.from(rail.children);if(!cards.length)return;for(const c of cards)c._mid=c.offsetLeft+c.offsetWidth/2;rail._step=cards[1]?Math.abs(cards[1]._mid-cards[0]._mid):cards[0].offsetWidth;arc();}
    function selectButton(card,s){
      card.classList.toggle('is-artist',s.type==='artist');card.classList.toggle('is-action',s.type==='action');
      const art=el('span','ws-station-art'),caption=el('b');caption.textContent=s.name;card.dataset.station=s.id;if(!card.hasAttribute('aria-hidden'))card.dataset.id=s.id;
      if(s.type==='action')icon(art,s.glyph);else {
        const image=s.image||(s.type!=='artist'?api.stationIcon(s,Number(card.dataset.n)):null);
        const fallback=()=>{art.replaceChildren();if(s.type==='artist'){const m=el('b');m.textContent=String(s.name).trim().slice(0,1);art.append(m);}else icon(art,'wave');};
        if(image){const pic=el('img');pic.alt='';pic.decoding='async';pic.loading='lazy';pic.onerror=fallback;setSrc(pic,image);art.append(pic);}else fallback();
      }
      if(s.type!=='action')card.style.setProperty('--c',api.stationColor(s,Number(card.dataset.n)));
      card.append(art);
      if(s.type==='artist'){const k=el('small');k.textContent='Артист';card.append(k);}
      card.append(caption);if(s.type!=='action')card.setAttribute('aria-pressed',String(selected?.id===s.id));
    }
    function drawWheel(){
      if(!sessionOn())return;
      const cards=uniqueCards(),key=cards.map(s=>s.id+'|'+s.name+'|'+(s.image||'')).join('~');
      if(key===wheelKey){for(const card of rail.children)if(!card.classList.contains('is-action'))card.setAttribute('aria-pressed',String(card.dataset.station===selected?.id));return;}
      const old=rail.children.length?Array.from(rail.children).reduce((a,c)=>Math.abs(c._mid-rail.scrollLeft-rail.clientWidth/2)<Math.abs(a._mid-rail.scrollLeft-rail.clientWidth/2)?c:a).dataset.station:null;
      const hasData=cards.some(c=>c.type!=='action');wheelKey=key;rail.replaceChildren();
      const pad=cards.length>3?Math.min(3,cards.length-1):0;
      function put(s,i,ghost){const card=button('ws-station',s.type==='artist'?'Волна по исполнителю '+s.name:s.name);
        if(ghost){card.setAttribute('aria-hidden','true');card.tabIndex=-1;}
        card.dataset.n=String(i);selectButton(card,s);rail.append(card);}
      if(pad)cards.slice(-pad).forEach((s,j)=>put(s,cards.length-pad+j,true));
      cards.forEach((s,i)=>put(s,i,false));
      if(pad)cards.slice(0,pad).forEach((s,j)=>put(s,j,true));
      rail._pad=pad;rail._count=cards.length;measureWheel();let ix=cards.findIndex(s=>s.id===old);
      if(!hasData||ix<0||(old==='.shake'||old==='.usual')&&!rail.dataset.interacted)ix=hasData?Math.min(1,cards.length-1):0;
      const first=rail.children[pad+ix];if(first)rail.scrollLeft=first._mid-rail.clientWidth/2;arc();
    }
    function getArtists(items){const seen=new Set(),out=[];
      for(const t of items||[]){for(const a of t.artistList||[]){if(!a.id||!a.name||seen.has(String(a.id)))continue;seen.add(String(a.id));out.push({id:'artist:'+a.id,type:'artist',name:a.name,image:a.cover||'',color:a.color||''});}
        if(!t.artistList?.length&&api.artistId(t)&&t.artist&&!seen.has(String(api.artistId(t)))){seen.add(String(api.artistId(t)));out.push({id:'artist:'+api.artistId(t),type:'artist',name:t.artist,image:api.avatar(t)||''});}}
      return out;
    }
    async function fetchChoice(choice,playIt){
      const epoch=++request;selected=choice;loading=true;failed=false;preview=null;busy=playIt;refresh();drawWheel();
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
      const target=s.id==='.usual'?api.standard():(s.id==='.shake'?selected:s);if(s.id!=='.shake')api.saveChoice(target);
      fetchChoice(target,true);});
    function settleWheel(){if(!rail._pad||!sessionOn())return;
      const anchor=rail.children[rail._pad]._mid-rail.clientWidth/2,step=rail._step||1,n=rail._count,relative=Math.round((rail.scrollLeft-anchor)/step);
      if(relative<0||relative>=n){const normal=((relative%n)+n)%n;rail.scrollLeft+=(normal-relative)*step;arc();}}
    hook(rail,'scroll',()=>{if(!frame)frame=w.requestAnimationFrame(()=>{frame=0;arc()});w.clearTimeout(timer);timer=w.setTimeout(settleWheel,180);},{passive:true});
    hook(rail,'pointerdown',()=>{rail.dataset.interacted='1';},{passive:true});
    hook(rail,'keydown',e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();
      const a=Array.from(rail.querySelectorAll('.ws-station:not([aria-hidden])')),i=Math.max(0,a.indexOf(doc.activeElement));const k=e.key==='Home'?0:e.key==='End'?a.length-1:Math.max(0,Math.min(a.length-1,i+(e.key==='ArrowRight'?1:-1)));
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
    api.stations().then(s=>{if(sessionOn()){stations=Array.isArray(s)?s:[];drawWheel();}}).catch(()=>{});
    refresh();drawWheel();fetchChoice(selected,false);
    return {refresh, destroy(){if(!live)return;live=false;request++;generation++;cleanup.forEach(fn=>fn());w.cancelAnimationFrame(frame);w.clearTimeout(timer);w.clearTimeout(resizeTimer);doc.documentElement.classList.remove('ymm-wave-stage');}};
  }
  root.ymmMobileHomeStage={mount};
})(window);
