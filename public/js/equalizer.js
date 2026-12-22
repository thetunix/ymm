/* Device-local equalizer and native audio-session bridge. */
(function(){
  'use strict';
  var KEY='ymm.equalizer.v1',frequencies=[60,170,350,1000,3500,10000];
  var presets={flat:{name:'Без изменений',bands:[0,0,0,0,0,0]},bass:{name:'Больше баса',bands:[5,3,0,-1,0,1]},vocal:{name:'Вокал',bands:[-2,-1,1,3,2,0]},rock:{name:'Рок',bands:[3,2,-1,-1,2,3]},electronic:{name:'Электроника',bands:[4,2,0,-1,2,3]},soft:{name:'Мягкий звук',bands:[1,1,0,0,-2,-3]}};
  var profiles=Object.create(null),route={id:'browser:default',name:'Системное устройство',kind:'default'},graph=null,pending=new Map(),requestId=0;
  try{var saved=JSON.parse(localStorage.getItem(KEY)||'{}');Object.keys(saved).slice(0,100).forEach(function(key){profiles[key]=normalize(saved[key]);});}catch(_){}
  function normalize(value){value=value||{};return {enabled:!!value.enabled,preset:String(value.preset||'flat'),name:String(value.name||''),bands:frequencies.map(function(_,i){var n=Number((value.bands||[])[i]);return Number.isFinite(n)?Math.max(-12,Math.min(12,n)):0;})};}
  function profile(){if(!profiles[route.id])profiles[route.id]=normalize();profiles[route.id].name=route.name;return profiles[route.id];}
  function save(){try{localStorage.setItem(KEY,JSON.stringify(profiles));return true;}catch(_){toast('Не удалось сохранить эквалайзер: хранилище заполнено.','error');return false;}}
  function apply(){
    if(!graph)return;
    var p=profile(),ctx=graph.ctx,at=ctx.currentTime;
    // Compute the cascade response, not just the largest individual slider.
    var sample=new Float32Array(256),magnitude=new Float32Array(256),phase=new Float32Array(256),combined=new Float32Array(256).fill(1);
    for(var i=0;i<sample.length;i++)sample[i]=20*Math.pow(Math.min(20000,ctx.sampleRate/2-1)/20,i/(sample.length-1));
    graph.filters.forEach(function(filter,i){filter.gain.cancelScheduledValues(at);filter.gain.setValueAtTime(p.enabled?p.bands[i]:0,at);filter.getFrequencyResponse(sample,magnitude,phase);for(var j=0;j<sample.length;j++)combined[j]*=magnitude[j];});
    var peak=Math.max.apply(null,combined),headroom=p.enabled?1/Math.max(1,peak*1.12):1;
    graph.preamp.gain.cancelScheduledValues(at);graph.preamp.gain.setTargetAtTime(headroom,at,.015);
  }
  function attach(ctx,source,destination){
    var preamp=ctx.createGain(),filters=frequencies.map(function(hz){var node=ctx.createBiquadFilter();node.type='peaking';node.frequency.value=hz;node.Q.value=1;return node;});
    source.connect(preamp);var previous=preamp;filters.forEach(function(node){previous.connect(node);previous=node;});previous.connect(destination);
    graph={ctx:ctx,filters:filters,preamp:preamp};apply();
  }
  function labelRoute(){
    var label=document.getElementById('froute'),button=document.querySelector('.f-device');
    if(label){label.textContent=route.kind==='built-inSpeaker'||route.kind==='Speaker'?'играет iPhone':'играет '+route.name;label.hidden=!route.id.startsWith('ios:');}
    if(button){button.classList.toggle('connected',route.id.startsWith('ios:')&&!/Speaker|Receiver|unknown/i.test(route.kind));button.setAttribute('aria-label','Устройство: '+route.name+'. Эквалайзер');var holder=button.querySelector('.ic');if(holder){holder.innerHTML=route.kind.toLowerCase().indexOf('bluetooth')>=0?'<svg viewBox="0 0 24 24" aria-hidden="true" data-icon="bluetooth-device"><path d="M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h7M16 3v14l5-3.5-9-7m0 7 9-7L16 3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>':svg('cast');}}
  }
  function setRoute(value){
    if(!value.id)return;
    var changed=route.id!==value.id;route={id:String(value.id),name:String(value.name||'Устройство вывода'),kind:String(value.kind||'default')};
    profile();apply();labelRoute();
    if(changed&&typeof syncIOSProcessedSource==='function'&&window.ymmIOS?.processedAudio){
      if(!profile().enabled&&!getSetting('audioFade')&&playerFxContext)rebuildPlayerAudio();
      if(!syncIOSProcessedSource()&&playbackWanted&&!audioInterrupted)requestAudioPlay();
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
      (native?'<button type="button" class="eq-output" onclick="window.ymmIOS.routePicker()">'+svg('cast')+'<span>Устройство вывода</span>'+svg('next')+'</button>':'<p class="eq-hint">Браузер не сообщает название Bluetooth-наушников. Здесь используется профиль системного выхода.</p>')+
      (native&&!window.ymmAndroid&&window.ymmIOS.audioSessionOwner==='webkit'&&typeof reconnectIOSOutput==='function'&&cur_track()&&audio.src?'<button type="button" class="eq-output" id="iosRestoreAudio" onclick="reconnectIOSOutput(true);closeSheet()">'+svg('repeat')+'<span>Восстановить звук</span></button>':'')+
      '<label class="eq-enable">Включить эквалайзер<span class="eq-switch"><input id="eqEnabled" type="checkbox" '+(p.enabled?'checked':'')+'><i aria-hidden="true"></i></span></label><label class="eq-preset" for="eqPreset">Пресет<select id="eqPreset">'+Object.keys(presets).map(function(key){return '<option value="'+key+'" '+(p.preset===key?'selected':'')+'>'+presets[key].name+'</option>';}).join('')+'<option value="custom" '+(p.preset==='custom'?'selected':'')+'>Свои настройки</option></select></label><div class="eq-bands">'+frequencies.map(function(hz,i){var text=hz>=1000?(hz/1000)+' кГц':hz+' Гц';return '<label class="eq-band" for="eqBand'+i+'"><span>'+text+'</span><input id="eqBand'+i+'" data-band="'+i+'" type="range" min="-12" max="12" step="1" value="'+p.bands[i]+'" aria-label="'+text+'" aria-valuetext="'+p.bands[i]+' дБ"><output for="eqBand'+i+'">'+db(p.bands[i])+'</output></label>';}).join('')+'</div><p class="eq-hint">Настройки сохраняются автоматически для этого выхода. При подключении других наушников включится их профиль. Усиление компенсируется запасом громкости.</p><button type="button" class="eq-reset" id="eqReset">Сбросить этот профиль</button><p id="eqStatus" role="status" aria-live="polite"></p></section>';
  }
  function db(value){return (value>0?'+':'')+value+' дБ';}
  function changed(){
    save();
    // Bypass must restore the native media output, not leave a flat but still
    // interruptible Web Audio graph attached to the element.
    if(!profile().enabled&&!getSetting('audioFade')&&playerFxContext)rebuildPlayerAudio();
    ensurePlayerAudioFx();apply();window.dispatchEvent(new Event('ymm-equalizer-changed'));
    const changingSource=typeof syncIOSProcessedSource==='function'&&syncIOSProcessedSource();
    if(!changingSource&&playbackWanted&&!audioInterrupted)requestAudioPlay();
  }
  function render(){
    var sheet=document.getElementById('sheet');sheet.innerHTML=markup();
    document.getElementById('eqEnabled').onchange=function(){profile().enabled=this.checked;changed();};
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
  window.ymmEqualizer={enabled:function(){return profile().enabled;},disableForStream:function(){profile().enabled=false;save();apply();if(document.querySelector('#eqPanel'))render();},attach:attach,detach:function(){graph=null;},apply:apply,activate:activate,setRoute:setRoute,profile:profile};
  function requestNativeRoute(){try{if(window.ymmIOS&&window.ymmIOS.audioRoute)window.ymmIOS.audioRoute();}catch(_){}}
  if(window.ymmIOS&&window.ymmIOS.audioRoute){requestNativeRoute();setTimeout(requestNativeRoute,250);setTimeout(requestNativeRoute,1200);window.addEventListener('pageshow',requestNativeRoute);document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible')requestNativeRoute();});}
  else if(navigator.mediaDevices&&navigator.mediaDevices.addEventListener)navigator.mediaDevices.addEventListener('devicechange',function(){if(typeof refreshDesktopAudioRoute==='function')refreshDesktopAudioRoute();});
})();

