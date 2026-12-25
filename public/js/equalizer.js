/* Device-local equalizer and native audio-session bridge. */
(function(){
  'use strict';
  var KEY='ymm.equalizer.v1',frequencies=[60,170,350,1000,3500,10000];
  var presets={flat:{name:'Без изменений',bands:[0,0,0,0,0,0]},bass:{name:'Больше баса',bands:[5,3,0,-1,0,1]},vocal:{name:'Вокал',bands:[-2,-1,1,3,2,0]},rock:{name:'Рок',bands:[3,2,-1,-1,2,3]},electronic:{name:'Электроника',bands:[4,2,0,-1,2,3]},soft:{name:'Мягкий звук',bands:[1,1,0,0,-2,-3]}};
  var profiles=Object.create(null),route={id:'browser:default',name:'Системное устройство',kind:'default'},graph=null,pending=new Map(),requestId=0;
  try{var saved=JSON.parse(localStorage.getItem(KEY)||'{}');Object.keys(saved).slice(0,100).forEach(function(key){profiles[key]=normalize(saved[key]);});}catch(_){}
  function normalize(value){value=value||{};return {enabled:!!value.enabled,limiter:value.limiter!==false,preset:String(value.preset||'flat'),name:String(value.name||''),bands:frequencies.map(function(_,i){var n=Number((value.bands||[])[i]);return Number.isFinite(n)?Math.max(-12,Math.min(12,n)):0;})};}
  function profile(){if(!profiles[route.id])profiles[route.id]=normalize();profiles[route.id].name=route.name;return profiles[route.id];}
  function save(){try{localStorage.setItem(KEY,JSON.stringify(profiles));return true;}catch(_){toast('Не удалось сохранить эквалайзер: хранилище заполнено.','error');return false;}}
  // Magnitude of the same Web Audio peaking biquads, calculated from the
  // requested (NOT the previously rendered) AudioParam values. Dividing the
  // transfer function by z^-1 gives the compact real/imaginary form below.
  var lastDesign;
  function design(bands,sampleRate){
    var key=sampleRate+':'+bands.join(',');
    if(lastDesign&&lastDesign.key===key)return lastDesign;
    var limit=sampleRate/2,k=2*Math.PI/sampleRate,filters=[];
    bands.forEach(function(g,i){
      var f=frequencies[i];if(!g||f>=limit)return;
      var w=k*f,alpha=Math.sin(w)/2,A=Math.pow(10,g/40);
      filters.push({cos:Math.cos(w),num:Math.pow(alpha*A,2),den:Math.pow(alpha/A,2)});
    });
    function raw(hz){
      if(!filters.length||hz<=0||hz>=limit)return 0;
      var cos=Math.cos(k*hz),sin2=Math.pow(Math.sin(k*hz),2),power=1;
      for(var i=0;i<filters.length;i++){var f=filters[i],d=Math.pow(cos-f.cos,2);power*=(d+f.num*sin2)/(d+f.den*sin2);}
      return 10*Math.log10(power);
    }
    var peak=0;
    if(bands.some(function(v){return v>0;})){
      // Cover DC through Nyquist, retain band centers, then refine each
      // local maximum. The highest slider alone misses overlapping boosts.
      var fmin=Math.min(1,limit/2),hz=[0],i;
      for(i=0;i<=384;i++)hz.push(fmin*Math.pow(limit/fmin,i/384));
      frequencies.forEach(function(f){if(f<limit)hz.push(f);});hz.sort(function(a,b){return a-b;});
      var levels=hz.map(raw);
      for(i=1;i<hz.length-1;i++){
        peak=Math.max(peak,levels[i]);
        if(levels[i]<=levels[i-1]||levels[i]<levels[i+1])continue;
        var lo=hz[i-1],hi=hz[i+1];
        for(var j=0;j<20;j++){var x=lo+(hi-lo)/3,y=hi-(hi-lo)/3;if(raw(x)<raw(y))lo=x;else hi=y;}
        peak=Math.max(peak,raw((lo+hi)/2));
      }
    }
    return lastDesign={key:key,raw:raw,peakDb:peak,preamp:Math.pow(10,-peak/20)};
  }
  function needsProcessing(){var p=profile();return p.enabled&&p.bands.some(function(v){return v!==0;});}
  function blocked(){return typeof playerFxStreamBlocked==='function'&&playerFxStreamBlocked();}
  function response(){
    var p=profile(),android=!!window.ymmAndroid,native=android&&window.ymmAndroid.equalizerStatus;
    var disabled=!p.enabled||blocked(),limiter=p.limiter!==false,bands=disabled?frequencies.map(function(){return 0;}):p.bands;
    var curve=design(bands,graph?graph.ctx.sampleRate:48000);
    if(android){
      var levels=native&&native.bandLevelsDb,centers=native&&native.bandsHz;
      var active=!disabled&&native&&['active','limited'].includes(native.state)&&levels&&centers&&levels.length===centers.length&&levels.length>0;
      return {enabled:p.enabled,limiter:limiter,blocked:blocked(),native:true,state:native&&native.state||'pending',peakDb:0,at:function(hz){
        if(!active)return 0;
        var i=0;while(i<centers.length-1&&hz>centers[i+1])i++;
        if(hz<=centers[0])return levels[0];if(i===centers.length-1||hz>=centers[centers.length-1])return levels[levels.length-1];
        var t=Math.log(hz/centers[i])/Math.log(centers[i+1]/centers[i]);return levels[i]+(levels[i+1]-levels[i])*t;
      }};
    }
    var attenuation=limiter?curve.peakDb:0;
    return {enabled:p.enabled,limiter:limiter,blocked:blocked(),native:false,peakDb:attenuation,at:function(hz){return curve.raw(hz)-attenuation;}};
  }
  function statusText(r){
    if(!r.enabled)return 'Эквалайзер выключен';
    if(r.blocked)return 'Этот поток играет без обработки';
    if(r.native){
      var states={pending:'Ожидание аудиовыхода',flat:'Без обработки · 0 дБ',active:'По полосам устройства',limited:'Диапазон ограничен устройством',unavailable:'Эквалайзер недоступен на этом выходе',inactive:'Обработка выключена'};
      var status=states[r.state]||states.pending;
      return !r.limiter&&['active','limited'].includes(r.state)?status+' · Ограничитель выкл.':status;
    }
    if(!r.limiter)return 'Ограничитель выключен · Без ослабления';
    return r.peakDb>.005?'Компенсация: −'+r.peakDb.toFixed(1).replace('.',',')+' дБ':'Без ослабления · 0 дБ';
  }
  function updatePanelStatus(){var el=document.getElementById('eqStatus');if(el)el.textContent=statusText(response());}
  // Fade down first, then up. All intermediate frequency gains and the
  // preamp are <= the matching old or new target for each half of the ramp.
  var rampSeconds=.012;
  function rampValue(r,t){
    if(t>=r.time+2*rampSeconds)return r.to;
    var u=Math.max(0,(t-r.time)/rampSeconds);
    return u<=1?r.from+(r.valley-r.from)*u:r.valley+(r.to-r.valley)*(u-1);
  }
  function apply(){
    if(!graph)return;
    var p=profile(),ctx=graph.ctx,at=ctx.currentTime;
    var levels=p.enabled&&!blocked()?p.bands.slice():frequencies.map(function(){return 0;});
    var target=levels.concat(p.limiter!==false?design(levels,ctx.sampleRate).preamp:1);
    var active=levels.some(function(v){return v!==0;});
    if(active&&graph.bypassTimer){clearTimeout(graph.bypassTimer);graph.bypassTimer=0;}
    // Fade-only starts with a direct route. Allocate the EQ only if a band
    // actually needs it; keep the media element and fade envelope intact.
    if(!graph.params){
      if(!active)return;
      installFilters(graph);
    }
    if(!active&&!graph.bypassTimer){
      var retiring=graph;
      var bypass=function(){
        retiring.bypassTimer=0;
        if(graph!==retiring||!retiring.params)return;
        if(needsProcessing()&&!blocked())return;
        // Don't shorten the 24 ms neutralisation ramp if the audio clock has
        // not advanced yet (e.g. background scheduling).
        if(ctx.state==='running'&&retiring.ramps&&ctx.currentTime<retiring.ramps[0].time+2*rampSeconds){
          retiring.bypassTimer=setTimeout(bypass,40);return;
        }
        retiring.source.disconnect(retiring.preamp);
        retiring.source.connect(retiring.destination);
        retiring.preamp.disconnect();
        retiring.filters.forEach(function(node){node.disconnect();});
        retiring.preamp=null;retiring.filters=null;retiring.params=null;retiring.ramps=null;
      };
      graph.bypassTimer=setTimeout(bypass,40);
    }
    if(graph.ramps&&target.every(function(v,i){return v===graph.ramps[i].to;}))return;
    graph.ramps=graph.params.map(function(param,i){
      var to=target[i],before=graph.ramps&&graph.ramps[i],from=before?rampValue(before,at):to,valley=Math.min(from,to);
      if(!before){param.value=to;}
      else{
        if(typeof param.cancelAndHoldAtTime==='function')param.cancelAndHoldAtTime(at);else param.cancelScheduledValues(at);
        param.setValueAtTime(from,at);
        param.linearRampToValueAtTime(valley,at+rampSeconds);
        param.linearRampToValueAtTime(to,at+2*rampSeconds);
      }
      return {from:from,valley:valley,to:to,time:at};
    });
  }
  function installFilters(g){
    var ctx=g.ctx,preamp=ctx.createGain(),filters=frequencies.map(function(hz){var node=ctx.createBiquadFilter();node.type='peaking';node.frequency.value=Math.min(hz,ctx.sampleRate/2);node.Q.value=1;return node;});
    g.preamp=preamp;g.filters=filters;g.params=filters.map(function(f){return f.gain;}).concat(preamp.gain);
    var previous=preamp;filters.forEach(function(node){previous.connect(node);previous=node;});previous.connect(g.destination);
    // Seed all bands at zero and the preamp at unity before connecting; the
    // ordinary apply ramp transitions to the requested response afterwards.
    g.ramps=g.params.map(function(param,i){var value=i===frequencies.length?1:0;param.value=value;return {from:value,valley:value,to:value,time:ctx.currentTime};});
    g.source.disconnect(g.destination);g.source.connect(preamp);
  }
  function attach(ctx,source,destination){
    graph={ctx:ctx,source:source,destination:destination,params:null,ramps:null,bypassTimer:0};
    source.connect(destination);apply();
  }
  function labelRoute(){
    var label=document.getElementById('froute'),button=document.querySelector('.f-device');
    if(label){label.textContent=!window.ymmAndroid&&(route.kind==='built-inSpeaker'||route.kind==='Speaker')?'играет iPhone':'играет '+route.name;label.hidden=!route.id.startsWith('ios:');}
    if(button){button.classList.toggle('connected',route.id.startsWith('ios:')&&!/Speaker|Receiver|unknown/i.test(route.kind));button.setAttribute('aria-label','Устройство: '+route.name+'. Эквалайзер');var holder=button.querySelector('.ic');if(holder){holder.innerHTML=route.kind.toLowerCase().indexOf('bluetooth')>=0?'<svg viewBox="0 0 24 24" aria-hidden="true" data-icon="bluetooth-device"><path d="M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h7M16 3v14l5-3.5-9-7m0 7 9-7L16 3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>':svg('cast');}}
  }
  function setRoute(value){
    if(!value.id)return;
    var changed=route.id!==value.id;route={id:String(value.id),name:String(value.name||'Устройство вывода'),kind:String(value.kind||'default')};
    profile();apply();labelRoute();
    if(changed&&!window.ymmAndroid){
      var rebuild=!needsProcessing()&&!getSetting('audioFade')&&playerFxContext;
      var released=rebuild&&typeof releaseIOSAudioFx==='function'&&releaseIOSAudioFx();
      if(rebuild&&!released)rebuildPlayerAudio();
      if(needsProcessing()&&playbackWanted)ensurePlayerAudioFx();
      var switching=released||(typeof syncIOSProcessedSource==='function'&&window.ymmIOS?.processedAudio&&syncIOSProcessedSource());
      if(!switching&&(rebuild||window.ymmIOS?.processedAudio)&&playbackWanted&&!audioInterrupted)requestAudioPlay();
    }
    window.dispatchEvent(new Event('ymm-equalizer-changed'));if(changed&&document.querySelector('#eqPanel'))render();
  }
  function activate(){
    if(!window.ymmIOS||!window.ymmIOS.activateAudio||window.ymmIOS.audioSessionOwner==='webkit')return Promise.resolve(true);
    var id=String(++requestId);
    return new Promise(function(resolve){var timer=setTimeout(function(){pending.delete(id);resolve(false);},1800);pending.set(id,function(ok){clearTimeout(timer);resolve(ok);});window.ymmIOS.activateAudio(id);});
  }
  window.addEventListener('ymm-audio-session',function(event){
    var value=event.detail||{};
    if(typeof recordAudioEvent==='function')recordAudioEvent('native-'+(value.type||'unknown'),value.began===undefined?(value.shouldResume===undefined?'':String(value.shouldResume)):String(value.began));
    // WKWebView owns media focus; app-process AVAudioSession notifications
    // describe a different session and must not pause the HTML audio element.
    if(window.ymmIOS&&window.ymmIOS.audioSessionOwner==='webkit'&&['interruption','reset','foreground'].includes(value.type))return;
    if(value.type==='route'){setRoute({id:'ios:'+(value.id||'default'),name:value.name||'iPhone',kind:value.kind||'built-inSpeaker'});return;}
    if(value.type==='activated'){var done=pending.get(String(value.id));if(done){pending.delete(String(value.id));done(!!value.ok);}return;}
    if(value.type==='interruption'){
      audioInterrupted=!!value.began;clearTimeout(audioRecoverTimer);clearTimeout(audioWaitTimer);
      if(value.began){cancelPlayerFade();audio.pause();}
      else if(value.shouldResume&&playbackWanted){audioRecoverCount=0;requestAudioPlay();}
      else if(!value.shouldResume)pausePlayback();
    }else if(value.type==='unplugged'){pausePlayback();}
    else if(value.type==='reset'){audioInterrupted=false;rebuildPlayerAudio();if(playbackWanted)requestAudioPlay();}
    else if(value.type==='foreground'&&!value.interrupted&&playbackWanted){audioInterrupted=false;requestAudioPlay();}
  });
  function markup(){
    var p=profile(),native=window.ymmIOS&&window.ymmIOS.audioRoutes;
    return '<section id="eqPanel" aria-labelledby="eqTitle"><header class="eq-head"><div><h2 id="eqTitle">Эквалайзер</h2><p id="eqRoute">'+esc(route.name)+'</p></div><button type="button" aria-label="Закрыть эквалайзер" onclick="closeSheet()">'+svg('close')+'</button></header>'+
      (native&&typeof window.ymmIOS.routePicker==='function'?'<button type="button" class="eq-output" onclick="window.ymmIOS.routePicker()">'+svg('cast')+'<span>Устройство вывода</span>'+svg('next')+'</button>':window.ymmAndroid?'<p class="eq-hint">Полосы применяются через системный эквалайзер Android.</p>':'<p class="eq-hint">Браузер не сообщает название Bluetooth-наушников. Здесь используется профиль системного выхода.</p>')+
      (native&&!window.ymmAndroid&&window.ymmIOS.audioSessionOwner==='webkit'&&typeof reconnectIOSOutput==='function'&&cur_track()&&audio.src?'<button type="button" class="eq-output" id="iosRestoreAudio" onclick="reconnectIOSOutput(true);closeSheet()">'+svg('repeat')+'<span>Восстановить звук</span></button>':'')+
      '<label class="eq-enable">Включить эквалайзер<span class="eq-switch"><input id="eqEnabled" type="checkbox" '+(p.enabled?'checked':'')+'><i aria-hidden="true"></i></span></label><label class="eq-enable">Ограничитель<span class="eq-switch"><input id="eqLimiter" type="checkbox" aria-describedby="eqLimiterHint" '+(p.limiter!==false?'checked':'')+'><i aria-hidden="true"></i></span></label><p class="eq-hint eq-limiter-hint" id="eqLimiterHint">Снижает общий уровень при усилении частот, чтобы избежать перегрузки. Без ограничителя на громких треках возможны искажения.</p><label class="eq-preset" for="eqPreset">Пресет<select id="eqPreset">'+Object.keys(presets).map(function(key){return '<option value="'+key+'" '+(p.preset===key?'selected':'')+'>'+presets[key].name+'</option>';}).join('')+'<option value="custom" '+(p.preset==='custom'?'selected':'')+'>Свои настройки</option></select></label><div class="eq-bands">'+frequencies.map(function(hz,i){var text=hz>=1000?(hz/1000)+' кГц':hz+' Гц';return '<label class="eq-band" for="eqBand'+i+'"><span>'+text+'</span><input id="eqBand'+i+'" data-band="'+i+'" type="range" min="-12" max="12" step="1" value="'+p.bands[i]+'" aria-label="'+text+'" aria-valuetext="'+p.bands[i]+' дБ"><output for="eqBand'+i+'">'+db(p.bands[i])+'</output></label>';}).join('')+'</div><p class="eq-hint">Настройки сохраняются автоматически для этого выхода. При подключении других наушников включится их профиль.</p><button type="button" class="eq-reset" id="eqReset">Сбросить этот профиль</button><p id="eqStatus" role="status" aria-live="polite"></p></section>';
  }
  function db(value){return (value>0?'+':'')+value+' дБ';}
  function changed(){
    save();
    // Bypass must restore the native media output, not leave a flat but still
    // interruptible Web Audio graph attached to the element.
    var release=!needsProcessing()&&!getSetting('audioFade')&&playerFxContext;
    var released=release&&typeof releaseIOSAudioFx==='function'&&releaseIOSAudioFx();
    if(release&&!released)rebuildPlayerAudio();
    if(!released)ensurePlayerAudioFx();apply();window.dispatchEvent(new Event('ymm-equalizer-changed'));
    const changingSource=released||(typeof syncIOSProcessedSource==='function'&&syncIOSProcessedSource());
    if(!changingSource&&playbackWanted&&!audioInterrupted&&(!audio||audio.paused))requestAudioPlay();
  }
  function render(){
    var sheet=document.getElementById('sheet');sheet.innerHTML=markup();updatePanelStatus();
    document.getElementById('eqEnabled').onchange=function(){profile().enabled=this.checked;changed();};
    document.getElementById('eqLimiter').onchange=function(){
      profile().limiter=this.checked;save();
      // A gain-only change: keep the current stream, playback intent and
      // volume slider. In particular do not restart a paused track.
      if(window.ymmAndroid)ensurePlayerAudioFx();
      apply();window.dispatchEvent(new Event('ymm-equalizer-changed'));
    };
    document.getElementById('eqPreset').onchange=function(){var p=profile();p.preset=this.value;if(presets[this.value])p.bands=presets[this.value].bands.slice();changed();render();document.getElementById('eqPreset').focus();};
    sheet.querySelectorAll('[data-band]').forEach(function(input){input.oninput=function(){var p=profile(),i=Number(this.dataset.band);p.bands[i]=Number(this.value);p.preset='custom';this.nextElementSibling.textContent=db(p.bands[i]);this.setAttribute('aria-valuetext',db(p.bands[i]));document.getElementById('eqPreset').value='custom';changed();};});
    document.getElementById('eqReset').onclick=function(){profiles[route.id]=normalize();changed();render();document.getElementById('eqReset').focus();};
  }
  var previousFocus=null;
  window.openEqualizer=function(anchor){
    previousFocus=anchor||document.activeElement;closeSheet();var sheet=document.getElementById('sheet');sheet.classList.add('eq-sheet');render();sheet.classList.add('on');document.getElementById('veil').classList.add('on');sheet.setAttribute('role','dialog');sheet.setAttribute('aria-modal','true');sheet.setAttribute('aria-label','Эквалайзер');document.getElementById('eqEnabled').focus();
    if(window.ymmIOS&&window.ymmIOS.audioRoute)window.ymmIOS.audioRoute();
  };
  var originalClose=window.closeSheet;
  window.closeSheet=function(){var sheet=document.getElementById('sheet'),was=sheet.classList.contains('eq-sheet');originalClose();sheet.classList.remove('eq-sheet');if(was){sheet.removeAttribute('role');sheet.removeAttribute('aria-modal');sheet.removeAttribute('aria-label');if(previousFocus&&previousFocus.isConnected)previousFocus.focus();}};
  document.addEventListener('keydown',function(event){var sheet=document.querySelector('#sheet.eq-sheet.on');if(!sheet)return;if(event.key==='Escape'){event.preventDefault();closeSheet();}else if(event.key==='Tab'){var buttons=Array.from(sheet.querySelectorAll('button,input,select')).filter(function(e){return !e.disabled;});var first=buttons[0],last=buttons[buttons.length-1];if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}}});
  window.ymmEqualizer={enabled:function(){return profile().enabled;},needsProcessing:needsProcessing,response:response,statusText:statusText,disableForStream:function(){apply();window.dispatchEvent(new Event('ymm-equalizer-changed'));if(document.querySelector('#eqPanel'))render();},attach:attach,detach:function(){if(graph&&graph.bypassTimer)clearTimeout(graph.bypassTimer);graph=null;},apply:apply,activate:activate,setRoute:setRoute,profile:profile};
  window.addEventListener('ymm-equalizer-changed',updatePanelStatus);
  window.addEventListener('ymm-android-equalizer-status',updatePanelStatus);
  function requestNativeRoute(){try{if(window.ymmIOS&&window.ymmIOS.audioRoute)window.ymmIOS.audioRoute();}catch(_){}}
  if(window.ymmIOS&&window.ymmIOS.audioRoute){requestNativeRoute();setTimeout(requestNativeRoute,250);setTimeout(requestNativeRoute,1200);window.addEventListener('pageshow',requestNativeRoute);document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible')requestNativeRoute();});}
  else if(navigator.mediaDevices&&navigator.mediaDevices.addEventListener)navigator.mediaDevices.addEventListener('devicechange',function(){if(typeof refreshDesktopAudioRoute==='function')refreshDesktopAudioRoute();});
})();

