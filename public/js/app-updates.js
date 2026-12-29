(function(){
  'use strict';

  const repo='thetunix/ymm';
  const releasesPage='https://github.com/'+repo+'/releases/latest';
  const assets={
    android:'Android.apk',
    'android-next':'Android-Next.apk',
    'android-next2':'Android-Next2.apk',
    windows:'Rust-Windows-x64-Setup.exe',
    ios:'iOS-arm64-unsigned.ipa',
  };

  function versionParts(value){
    return typeof value==='string'&&/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(value)?value.split('.').map(Number):null;
  }
  function compareVersions(first,second){
    const a=versionParts(first),b=versionParts(second);
    if(!a||!b)return null;
    return a[0]-b[0]||a[1]-b[1]||a[2]-b[2];
  }
  function selectRelease(releases,platform){
    let selected=null;
    for(const release of releases){
      if(!release||release.draft!==false||!assets[platform])continue;
      const tag=release.tag_name;
      const combined=platform==='android-next2'&&/^v\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(tag);
      const next=platform==='android-next'||(platform==='android-next2'&&!combined);
      if(release.prerelease!==next)continue;
      const match=(platform==='android-next2'&&!combined?/^android-next2-v(\d{1,5}\.\d{1,5}\.\d{1,5})$/:platform==='android-next'?/^android-next-v(\d{1,5}\.\d{1,5}\.\d{1,5})$/:/^v(\d{1,5}\.\d{1,5}\.\d{1,5})(-ios)?$/).exec(tag);
      if(!match||(match[2]&&platform!=='ios'))continue;
      const [,version]=match;
      const name='YMM-Music-v'+version+'-'+assets[platform];
      const url='https://github.com/'+repo+'/releases/download/'+release.tag_name+'/'+name;
      const matching=(Array.isArray(release.assets)?release.assets:[]).find(asset=>asset&&asset.name===name&&asset.browser_download_url===url&&asset.state==='uploaded');
      if(!matching||(platform!=='ios'&&!/^sha256:[a-f0-9]{64}$/.test(matching.digest)))continue;
      if(!selected||compareVersions(version,selected.version)>0||(combined&&compareVersions(version,selected.version)===0&&selected.tag!==tag))selected={version,url,tag};
    }
    return selected;
  }

  if(typeof module==='object'&&module.exports){module.exports={compareVersions,selectRelease};return;}

  const root=document.getElementById('content');
  if(!root)return;
  const android=window.ymmAndroid;
  const desktop=window.ymmDesktop;
  const apple=!android&&(window.ymmIOS||(typeof IS_IOS!=='undefined'&&IS_IOS));
  const platform=android?'android':desktop?'windows':apple?'ios':'web';
  const updateBridge=android?window.ymmPlatform:desktop;
  const releaseChannel=android&&['android-next','android-next2'].includes(updateBridge?.releaseChannel)?updateBridge.releaseChannel:platform;
  const native=typeof updateBridge?.installUpdate==='function'?updateBridge:null;
  const canStage=typeof native?.stageUpdate==='function';
  const current=typeof appVersionLabel==='function'?(appVersionLabel().match(/\b\d+\.\d+\.\d+\b/)||[])[0]:null;
  const checkInterval=6*60*60*1000;
  const retryInterval=60000;
  let nextCheck=0,selection=null,message='',pending=null,installing=false;
  let downloading=false,progress=0,stagedVersion='',dismissed='',banner=null;

  const currentNotes=[
  "Настраиваемая нижняя панель и новый обзор коллекции на телефоне. Плейлисты оформлены в стиле альбомов.",
  "Меню трека закрывается свайпом вниз. Подборки в поиске открываются без автовоспроизведения.",
  "Кнопка «Загрузить трек» перенесена в меню альбома. У треков без обложки серая заглушка с белой нотой.",
  "База треков без цензуры доступна в настройках iPhone и Android. На iPhone обновлена передача аудио для эквалайзера.",
  "Анимация логотипа повторяется при перезагрузке. На телефонах в момент распада рамки есть короткий тактильный отклик.",
  "В настройках обновлений показано, что изменилось в установленной и следующей версии."
];
  let latestNotes=[];
  function releaseNotes(release){
    return String(release?.body||'').split(/^## Установщики/m)[0].split(/\r?\n/)
      .filter(line=>/^[-*]\s+/.test(line)).slice(0,12)
      .map(line=>line.replace(/^[-*]\s+/,'').replace(/[*`]/g,'').slice(0,450));
  }
  function showNotes(section,selector,title,items){
    const panel=section.querySelector(selector);
    if(!panel)return;
    panel.hidden=!items.length;
    panel.querySelector('h3').textContent=title;
    panel.querySelector('ul').replaceChildren(...items.map(text=>{
      const item=document.createElement('li');item.textContent=text;return item;
    }));
  }
  function ready(){return !!selection&&(!canStage||stagedVersion===selection.version+'|'+(selection.tag||''));}
  function renderBanner(){
    const visible=native&&selection&&(downloading||(canStage&&ready()))&&dismissed!==selection.version;
    if(!visible){if(banner)banner.hidden=true;return;}
    if(!banner){
      banner=document.createElement('aside');
      banner.className='app-update-banner';
      banner.setAttribute('aria-label','Обновление YMM');
      banner.innerHTML='<div class="app-update-banner-copy"><strong role="status"></strong><small></small>'+
        '<progress max="100" aria-label="Скачивание обновления"></progress></div>'+
        '<button type="button" class="app-update-apply">Установить</button>'+
        '<button type="button" class="app-update-close" aria-label="Скрыть уведомление">×</button>';
      banner.querySelector('.app-update-apply').addEventListener('click',install);
      banner.querySelector('.app-update-close').addEventListener('click',()=>{
        dismissed=selection?.version||'';
        renderBanner();
      });
      document.body.appendChild(banner);
    }
    banner.hidden=false;
    banner.querySelector('strong').textContent=downloading?'Скачиваем обновление':'Обновление готово';
    banner.querySelector('small').textContent=downloading?'Версия '+selection.version+' · '+progress+'%':message;
    const bar=banner.querySelector('progress');
    bar.hidden=!downloading;bar.value=progress;
    const apply=banner.querySelector('.app-update-apply');
    apply.hidden=!ready();apply.disabled=installing||!!pending;
  }

  async function getJson(url){
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),12000);
    try{
      const response=await fetch(url,{cache:'no-store',signal:controller.signal});
      if(!response.ok)throw Error('HTTP '+response.status);
      return await response.json();
    }finally{clearTimeout(timer);}
  }
  function announce(text){
    if(typeof toast==='function')toast(text);
  }
  function render(){
    renderBanner();
    const section=document.getElementById('settingsUpdates');
    if(!section)return;
    const status=section.querySelector('[role="status"]');
    showNotes(section,'.update-current-notes','В вашей версии '+current,currentNotes);
    const newer=selection&&compareVersions(selection.version,current)>0;
    showNotes(section,'.update-latest-notes',newer?'Что нового в '+selection.version:'',newer?latestNotes:[]);
    status.textContent=message||(current?'Установлена версия '+current:'');
    const bar=section.querySelector('progress');
    bar.hidden=!downloading;bar.value=progress;
    const check=section.querySelector('.update-check');
    const install=section.querySelector('.update-install');
    const download=section.querySelector('.update-download');
    check.hidden=false;
    check.disabled=!!pending||installing;
    install.hidden=!ready()||(!native&&platform!=='web');
    install.disabled=installing||!!pending;
    install.textContent=platform==='web'?'Обновить страницу':canStage?'Установить обновление':'Обновить YMM';
    download.hidden=!!native||platform==='web'||(!selection&&platform!=='ios');
    download.href=selection&&selection.url?selection.url:releasesPage;
    download.textContent=platform==='ios'?'Скачать IPA':platform==='android'?'Скачать APK':'Скачать установщик';
  }
  function mount(){
    const grid=document.getElementById('settingsGrid');
    if(!grid||document.getElementById('settingsUpdates'))return;
    const section=document.createElement('section');
    section.className='settings-section';
    section.id='settingsUpdates';
    section.dataset.settingsCategory='app';
    section.innerHTML='<header><span class="ic" aria-hidden="true">↓</span><div><h2>Обновления</h2><p role="status"></p></div></header>'+
      '<progress class="update-progress" max="100" aria-label="Скачивание обновления" hidden></progress>'+
      '<div class="setting-row update-notes update-current-notes" data-search="изменения текущей версии"><h3></h3><ul></ul></div>'+
      '<div class="setting-row update-notes update-latest-notes" data-search="изменения новой версии" hidden><h3></h3><ul></ul></div>'+
      '<div class="setting-row update-actions" data-search="скачать обновление версия ipa apk"><button type="button" class="settings-reset update-check">Проверить обновления</button>'+
      '<button type="button" class="settings-reset update-install" hidden></button>'+
      '<a class="settings-reset update-download" hidden></a></div>';
    grid.insertBefore(section,grid.firstChild);
    section.querySelector('.update-check').addEventListener('click',()=>check(true));
    section.querySelector('.update-install').addEventListener('click',install);
    render();
    if(platform==='ios'&&!nextCheck)check(false);
  }

  function applyWebUpdateWhenIdle(){
    if(platform!=='web'||!selection||document.visibilityState!=='visible')return;
    if(typeof playbackWanted!=='undefined'&&playbackWanted)return;
    if(document.querySelector('#sheet.on,.confirm-layer.on,#uploadTrackDialog.on,dialog[open],:focus:is(input,textarea,[contenteditable])'))return;
    location.reload();
  }
  function check(manual){
    if(pending||installing)return pending;
    if(!manual&&Date.now()<nextCheck)return;
    nextCheck=Date.now()+checkInterval;
    const previous=selection;
    if(manual){message='Проверяем обновления…';dismissed='';}
    pending=(async()=>{
      try{
        if(platform==='web'){
          const response=await getJson('/api/health');
          selection=compareVersions(response.version,current)>0?{version:response.version}:null;
          if(selection)latestNotes=releaseNotes(await getJson('https://api.github.com/repos/'+repo+'/releases/tags/v'+selection.version).catch(()=>null));
        }else{
          const releases=await getJson('https://api.github.com/repos/'+repo+'/releases?per_page=12');
          const latest=selectRelease(Array.isArray(releases)?releases:[],releaseChannel);
          selection=latest&&(platform==='ios'||compareVersions(latest.version,current)>0)?latest:null;
          latestNotes=releaseNotes(selection&&releases.find(release=>release.tag_name===selection.tag));
        }
        if(!selection){message='Установлена версия '+(current||'приложения');return;}
        message=compareVersions(selection.version,current)>0?'Доступна версия '+selection.version:'Установлена версия '+current;
        if(canStage){
          const version=selection.version;
          const stagedKey=version+'|'+(selection.tag||'');
          if(stagedVersion!==stagedKey){
            downloading=true;progress=0;
            message='Скачиваем версию '+version+'…';
            render();
            const result=await native.stageUpdate(version,value=>{
              if(!downloading||selection?.version!==version||!Number.isFinite(value))return;
              progress=Math.max(progress,Math.min(99,Math.floor(value)));
              render();
            },releaseChannel==='android-next2'?selection.tag:undefined);
            if(!result?.ok)throw Error(result?.error||'Не удалось скачать обновление');
            stagedVersion=stagedKey;
            progress=100;
          }
          message='Версия '+version+' готова к установке';
        }else if(platform!=='ios'&&(!previous||previous.version!==selection.version))announce(message);
        if(!manual)applyWebUpdateWhenIdle();
      }catch(error){
        nextCheck=Date.now()+retryInterval;
        message=downloading?'Не удалось скачать обновление. '+errorMessage(error):'Не удалось проверить обновления';
      }finally{downloading=false;pending=null;render();}
    })();
    render();
    return pending;
  }

  function errorMessage(error){
    return typeof error==='string'?error:error?.message||'Попробуйте ещё раз.';
  }

  async function install(){
    if(!ready()||pending||installing)return;
    if(platform==='web'){location.reload();return;}
    if(!native)return;
    const version=selection.version;
    installing=true;
    message=canStage?'Запускаем установку версии '+version+'…':'Скачиваем и проверяем обновление '+version+'…';
    render();
    let restarting=false;
    try{
      const result=await native.installUpdate(version,releaseChannel==='android-next2'?selection.tag:undefined);
      if(!result||!result.ok)throw Error(result?.error||'Не удалось запустить обновление');
      if(result.permissionNeeded){
        message='Разрешите установку из YMM и вернитесь в приложение. Android откроет подтверждение установки.';
      }else if(result.canceled){
        message='Доступна версия '+version;
      }else if(platform==='windows'){
        restarting=true;
        message='Устанавливаем обновление. YMM откроется снова автоматически.';
      }else{
        message='Подтвердите обновление в окне Android.';
      }
    }catch(error){
      message=errorMessage(error);
    }finally{
      installing=restarting;
      render();
    }
  }

  window.ymmAppUpdates=Object.freeze({mount});
  new MutationObserver(mount).observe(root,{childList:true});
  mount();
  if(platform!=='ios'){
    window.addEventListener('online',()=>{nextCheck=0;check(false);});
    document.addEventListener('ymm-update-permission',event=>{
      message=event.detail?'Подтвердите обновление в окне Android.':'Установка не запущена. Повторите установку обновления.';
      render();
    });
    document.addEventListener('visibilitychange',()=>{
      if(document.visibilityState==='visible')check(false);
    });
    setTimeout(()=>check(false),4000);
    setInterval(()=>{if(document.visibilityState==='visible')check(false);},retryInterval);
    if(platform==='web')setInterval(applyWebUpdateWhenIdle,15000);
  }
})();
