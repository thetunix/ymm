const tok=document.getElementById('tok'),go=document.getElementById('go'),err=document.getElementById('err');
const oauthbtn=document.getElementById('oauthbtn'),deviceauth=document.getElementById('deviceauth');
const devicecode=document.getElementById('devicecode'),deviceopen=document.getElementById('deviceopen');
const devicestatus=document.getElementById('devicestatus'),devicecancel=document.getElementById('devicecancel');
let deviceTimer=0,deviceActive=false,deviceInterval=5000;

const desktopdata=document.getElementById('desktopdata'),desktopdatapath=document.getElementById('desktopdatapath');
const desktopdatastats=document.getElementById('desktopdatastats'),desktopdatachoose=document.getElementById('desktopdatachoose'),desktopdataopen=document.getElementById('desktopdataopen');
function paintDesktopData(info){if(!info)return;desktopdatapath.textContent=info.path||'';desktopdatastats.textContent=(Number(info.replacements)||0)+' замен · '+(Number(info.covers)||0)+' обложек · '+(Number(info.sessions)||0)+' аккаунтов';}
if(window.ymmDesktop&&window.ymmDesktop.getDataDirectory){
  desktopdata.hidden=false;
  window.ymmDesktop.getDataDirectory().then(paintDesktopData).catch(()=>{desktopdatastats.textContent='Не удалось прочитать папку';});
  desktopdatachoose.onclick=async()=>{try{const info=await window.ymmDesktop.selectDataDirectory();if(!info||info.canceled)return;paintDesktopData(info);if(info.restarting){desktopdatachoose.disabled=true;desktopdatachoose.textContent='Перезапуск…';}}catch(e){err.textContent=e.message||'Не удалось выбрать папку data';}};
  desktopdataopen.onclick=async()=>{try{paintDesktopData(await window.ymmDesktop.revealDataDirectory());}catch(e){err.textContent=e.message||'Не удалось открыть папку data';}};
}

function stopDeviceAuth(){deviceActive=false;if(deviceTimer)clearTimeout(deviceTimer);deviceTimer=0;}
function schedulePoll(ms){if(!deviceActive)return;if(deviceTimer)clearTimeout(deviceTimer);deviceTimer=setTimeout(pollDeviceAuth,Math.max(1000,ms||deviceInterval));}

async function startDeviceAuth(){
  stopDeviceAuth();err.textContent='';oauthbtn.disabled=true;oauthbtn.textContent='Получаю код…';
  try{
    const r=await fetch('/api/auth/yandex/device/start',{method:'POST'});const j=await r.json();
    if(!r.ok||!j.ok)throw new Error(j.error||'Не удалось начать вход');
    devicecode.textContent=j.userCode;deviceopen.href=j.verificationUrl||'https://oauth.yandex.ru/device';
    deviceInterval=Math.max(5000,Number(j.interval||5)*1000);deviceauth.hidden=false;deviceActive=true;
    oauthbtn.style.display='none';devicestatus.textContent='Жду подтверждения в Яндексе…';schedulePoll(deviceInterval);
  }catch(e){err.textContent=e.message||'Не удалось начать вход';oauthbtn.disabled=false;oauthbtn.textContent='Войти через Яндекс Музыку';}
}

async function pollDeviceAuth(){
  if(!deviceActive)return;
  try{
    const r=await fetch('/api/auth/yandex/device/poll',{method:'POST'});const j=await r.json();
    if(r.ok&&j.ok){devicestatus.textContent='Готово. Открываю музыку…';stopDeviceAuth();location.replace('/');return;}
    if(r.status===202||j.pending){devicestatus.textContent='Жду подтверждения в Яндексе…';schedulePoll(Number(j.retryAfter||0)*1000||deviceInterval);return;}
    throw new Error(j.error||'Не удалось войти');
  }catch(e){
    if(e instanceof TypeError){devicestatus.textContent='Нет связи с сервером, повторяю…';schedulePoll(deviceInterval);return;}
    stopDeviceAuth();devicestatus.textContent='';deviceauth.hidden=true;oauthbtn.style.display='';oauthbtn.disabled=false;oauthbtn.textContent='Войти через Яндекс Музыку';err.textContent=e.message||'Не удалось войти';
  }
}

devicecode.onclick=async()=>{try{await navigator.clipboard.writeText(devicecode.textContent);devicestatus.textContent='Код скопирован. Вставь его на странице Яндекса.';}catch(_){}};
devicecancel.onclick=()=>{stopDeviceAuth();deviceauth.hidden=true;oauthbtn.style.display='';oauthbtn.disabled=false;oauthbtn.textContent='Войти через Яндекс Музыку';};
async function login(){err.textContent='';const token=tok.value.trim();if(!token){err.textContent='Введи токен';return;}go.disabled=true;go.textContent='Проверяю...';
try{
  if(window.ymmDirect){
    const probe=await window.ymmDirect.request('https://api.music.yandex.net/account/status',{headers:{'Authorization':'OAuth '+token,'X-Yandex-Music-Client':'YandexMusicDesktopAppWindows/5.13.2','Accept':'*/*'}});
    let status={};try{status=JSON.parse(probe.body||'{}');}catch(_){}
    if(!probe.ok&&probe.status!==401)throw new Error(probe.error||'Яндекс временно недоступен. Токен не удалён, повтори вход позже.');
    if(!probe.ok||!status.result||!status.result.account||!status.result.account.uid)throw new Error('Токен не дал доступ к аккаунту Яндекс Музыки');
    const saved=await window.ymmDirect.setToken(token);
    if(!saved.ok)throw new Error('Не удалось сохранить токен');
    location.href='/';
  }else{
    const r=await fetch('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token})});const j=await r.json();
    if(j.ok){location.href='/';}else{err.textContent=j.error||'Не удалось войти';}
  }
}catch(e){err.textContent='Ошибка сети: '+e.message;}
go.disabled=false;go.textContent='Войти';}
go.onclick=login;tok.addEventListener('keydown',e=>{if(e.key==='Enter')login();});
// ошибка из OAuth-редиректа (?e=...)
try{const e=new URLSearchParams(location.search).get('e');if(e)err.textContent='OAuth: '+e;}catch(_){}
// В IPA OAuth Device Flow отключён: токен вводится напрямую и хранится на устройстве.
(async()=>{if(window.ymmDirect){document.querySelector('.sub').textContent='Войди по токену Яндекс Музыки. Замены и загруженные файлы хранятся на этом устройстве.';document.querySelector('details p').textContent='Токен — ключ доступа к твоему аккаунту Яндекс Музыки. Получить его можно через OAuth Яндекса или из десктоп-клиента. Введи его один раз: приложение сохранит токен в Keychain этого устройства.';oauthbtn.style.display='none';const o=document.getElementById('orline');if(o)o.style.display='none';try{const t=await window.ymmDirect.getToken();if(t&&t.token)tok.value=t.token;}catch(_){}return;}try{const c=await(await fetch('/api/auth/config')).json();if(c&&c.oauth){const o=document.getElementById('orline');oauthbtn.style.display='';oauthbtn.onclick=startDeviceAuth;if(o)o.style.display='';if(new URLSearchParams(location.search).get('device')==='1')startDeviceAuth();}}catch(_){}})();

