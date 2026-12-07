(function(){
  'use strict';

  const repo='thetunix/ymm';
  const releasesPage='https://github.com/'+repo+'/releases/latest';
  const assets={
    android:'Android.apk',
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
      if(!release||release.draft!==false||release.prerelease!==false||!assets[platform])continue;
      const match=/^v(\d{1,5}\.\d{1,5}\.\d{1,5})(-ios)?$/.exec(release.tag_name);
      if(!match||(match[2]&&platform!=='ios'))continue;
      const [,version]=match;
      const name='YMM-Music-v'+version+'-'+assets[platform];
      const url='https://github.com/'+repo+'/releases/download/'+release.tag_name+'/'+name;
      const matching=(Array.isArray(release.assets)?release.assets:[]).find(asset=>asset&&asset.name===name&&asset.browser_download_url===url&&asset.state==='uploaded');
      if(!matching||(platform!=='ios'&&!/^sha256:[a-f0-9]{64}$/.test(matching.digest)))continue;
      if(!selected||compareVersions(version,selected.version)>0)selected={version,url};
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
  const native=updateBridge&&updateBridge.stageUpdate&&updateBridge.installUpdate?updateBridge:null;
  const current=typeof appVersionLabel==='function'?(appVersionLabel().match(/\b\d+\.\d+\.\d+\b/)||[])[0]:null;
  const checkInterval=6*60*60*1000;
  let lastCheck=0,selection=null,ready='',message='',pending=null,installing=false;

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
    const section=document.getElementById('settingsUpdates');
    if(!section)return;
    const status=section.querySelector('[role="status"]');
    status.textContent=message||(current?'Установлена версия '+current:'');
    const check=section.querySelector('.update-check');
    const install=section.querySelector('.update-install');
    const download=section.querySelector('.update-download');
    check.hidden=platform==='ios';
    check.disabled=!!pending||installing;
    install.hidden=platform==='web'?!selection:(!native||!selection||ready!==selection.version);
    install.disabled=installing;
    install.textContent=platform==='web'?'Обновить страницу':'Установить обновление';
    download.hidden=platform==='web'||(!selection&&platform!=='ios');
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
      '<div class="setting-row update-actions" data-search="скачать обновление версия ipa apk"><button type="button" class="settings-reset update-check">Проверить обновления</button>'+
      '<button type="button" class="settings-reset update-install" hidden></button>'+
      '<a class="settings-reset update-download" hidden></a></div>';
    grid.insertBefore(section,grid.firstChild);
    section.querySelector('.update-check').addEventListener('click',()=>check(true));
    section.querySelector('.update-install').addEventListener('click',install);
    render();
    if(platform==='ios'&&!lastCheck)check(false);
  }

  function applyWebUpdateWhenIdle(){
    if(platform!=='web'||!selection||document.visibilityState!=='visible')return;
    if(typeof playbackWanted!=='undefined'&&playbackWanted)return;
    if(document.querySelector('#sheet.on,.confirm-layer.on,#uploadTrackDialog.on,dialog[open],:focus:is(input,textarea,[contenteditable])'))return;
    location.reload();
  }
  function check(manual){
    if(pending)return pending;
    if(!manual&&lastCheck&&Date.now()-lastCheck<checkInterval)return;
    lastCheck=Date.now();
    const previous=selection;
    if(manual)message='Проверяем обновления…';
    pending=(async()=>{
      try{
        if(platform==='web'){
          const response=await getJson('/api/health');
          selection=compareVersions(response.version,current)>0?{version:response.version}:null;
        }else{
          const releases=await getJson('https://api.github.com/repos/'+repo+'/releases?per_page=12');
          const latest=selectRelease(Array.isArray(releases)?releases:[],platform);
          selection=latest&&(platform==='ios'||compareVersions(latest.version,current)>0)?latest:null;
        }
        if(!selection){message='Установлена версия '+(current||'приложения');return;}
        message='Доступна версия '+selection.version;
        if(native&&ready!==selection.version){
          message='Скачиваем обновление '+selection.version+'…';
          render();
          const response=await native.stage(selection.version);
          if(!response||!response.ok)throw Error(response?.error||'Не удалось скачать обновление');
          ready=selection.version;
          message='Версия '+selection.version+' готова к установке';
        }
        if(platform!=='ios'&&(!previous||previous.version!==selection.version))announce(message);
        if(!manual)applyWebUpdateWhenIdle();
      }catch(error){
        message=selection&&native?error.message:'Не удалось проверить обновления';
      }finally{pending=null;render();}
    })();
    render();
    return pending;
  }

  async function install(){
    if(!selection||installing)return;
    if(platform==='web'){location.reload();return;}
    if(!native||ready!==selection.version)return;
    installing=true;render();
    try{
      const result=await native.install(selection.version);
      if(!result||!result.ok)throw Error(result?.error||'Не удалось открыть установщик');
      if(result.permissionNeeded)message='Разрешите установку из YMM в настройках Android и снова нажмите «Установить обновление»';
    }catch(error){message=error.message;}
    finally{installing=false;render();}
  }

  window.ymmAppUpdates=Object.freeze({mount});
  new MutationObserver(mount).observe(root,{childList:true});
  mount();
  if(platform!=='ios'){
    window.addEventListener('online',()=>{lastCheck=0;check(false);});
    document.addEventListener('visibilitychange',()=>{
      if(document.visibilityState==='visible')check(false);
    });
    setTimeout(()=>check(false),4000);
    setInterval(()=>{if(document.visibilityState==='visible')check(false);},checkInterval);
    if(platform==='web')setInterval(applyWebUpdateWhenIdle,15000);
  }
})();
