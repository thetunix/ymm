/* One session credential per service. Opt-in Windows vault, never browser storage. */
'use strict';
(() => {
 const ymMirrors=['ymToken','artistOAuth','albumToken','refOAuth','editOAuth','aaYmToken','recordOAuth','recordLinkToken','wizardOAuth','officialOAuth','officialManageOAuth'];
 const ghMirrors=['aaToken'],fields={github:'token',yandex:'ymSharedToken'},notes={github:'githubVaultStatus',yandex:'yandexVaultStatus'},remember={github:'rememberGithub',yandex:'rememberYandex'},forget={github:'forgetGithub',yandex:'forgetYandex'};
 const nonce=document.querySelector('meta[name="ymm-local-nonce"]')?.content||'';
 const local=location.protocol==='http:'&&location.hostname==='127.0.0.1'&&/^[A-Za-z0-9_-]{32,100}$/.test(nonce);
 let supported=false,loading=true,syncing=false;const stored={github:false,yandex:false},bridges=[];
 const value=service=>$(fields[service]).value.trim();
 function note(service,message,error=false){const e=$(notes[service]);e.textContent=message;e.classList.toggle('error',error);}
 function render(){
   const gh=!!value('github'),ym=!!value('yandex');$('taskConnectionDot').classList.toggle('set',gh&&ym);$('taskConnectionLabel').textContent=gh&&ym?'Оба токена введены':gh?'GitHub введён · OAuth не введён':ym?'OAuth введён · GitHub не введён':'Настрой доступ один раз';
   for(const node of bridges){node.status.textContent=ym?'OAuth уже введён — используется во всех поисках':'Для поиска нужен общий OAuth Яндекс Музыки';node.button.textContent=ym?'Изменить':'Настроить';}
   for(const service of Object.keys(fields))$(remember[service]).disabled=busy||loading||!supported||!value(service);
 }
 function mirroring(service){for(const id of service==='yandex'?ymMirrors:ghMirrors){const e=$(id);if(e)e.value=value(service);}}
 function setValue(service,token,notify=true){syncing=true;try{$(fields[service]).value=token;mirroring(service);if(notify&&service==='github')$('token').dispatchEvent(new Event('input',{bubbles:true}));}finally{syncing=false;}render();}
 function prompt(service){const ids=service==='github'?ghMirrors:ymMirrors;const modal=[...document.querySelectorAll('dialog[open]')].find(d=>ids.some(id=>d.contains($(id))));
   if(modal){const field=ids.map(id=>$(id)).find(e=>e&&modal.contains(e)&&!e.hidden);if(field){field.value=value(service);field.closest('details')?.setAttribute('open','');field.focus();return;}}
   $('connectionPanel').open=true;$(fields[service]).focus();}
 function change(service,token){if(syncing)return;setValue(service,token);note(service,stored[service]?'Изменён в текущем сеансе. Нажми «Запомнить», чтобы обновить сохранённый.':'Только текущий сеанс');}
 async function vault(action,body){if(!local)throw Error('Запоминание доступно только через START.bat на Windows.');const response=await fetch('/api/credentials/'+action,{method:'POST',headers:{'Content-Type':'application/json','X-YMM-Local-Nonce':nonce},body:JSON.stringify(body),cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(6000)}),data=await response.json();if(!response.ok)throw Error(data.error||'Защищённое хранилище недоступно.');return data;}
 async function restore(){
   if(!local){loading=false;$('vaultNote').textContent='HTML открыт без локального помощника. Токены работают только в текущем сеансе; для безопасного запоминания запусти START.bat на Windows.';render();return;}
   try{const r=await vault('read',{});supported=r.supported===true;if(!supported){$('vaultNote').textContent='Система не предоставляет защищённое хранилище Windows. Токены можно использовать только в текущем сеансе; они не будут записаны в файл.';return;}
     for(const service of Object.keys(fields)){const token=typeof r.tokens?.[service]==='string'?r.tokens[service]:'';stored[service]=!!token;if(token&&!value(service)){setValue(service,token);note(service,'Восстановлен из защищённого хранилища Windows.');}else if(token)note(service,'В хранилище есть токен. Для его обновления нажми «Запомнить».');}
   }catch(_){$('vaultNote').textContent='Защищённое хранилище Windows не ответило. Можно использовать токены в текущем сеансе.';}finally{loading=false;render();}}
 async function save(service){if(!supported||loading||!value(service))return;const token=value(service);$(remember[service]).disabled=true;
   try{await vault('save',{service,token});stored[service]=true;note(service,value(service)===token?'Сохранён для текущего пользователя Windows.':'Сохранён прежний токен; нажми «Запомнить» ещё раз, чтобы обновить.');}
   catch(e){note(service,e.message,true);}finally{render();}}
 async function remove(service){const saved=stored[service];setValue(service,'');note(service,'Очищен из памяти страницы.');if(supported){try{await vault('forget',{service});stored[service]=false;note(service,'Удалён из защищённого хранилища и текущего сеанса.');}catch(e){if(saved)note(service,'Токен убран из страницы, но не удалён из хранилища. Повтори «Забыть».',true);else note(service,e.message,true);}}render();}
 function bridge(id){const e=$(id);if(!e||e.closest('dialog'))return;const label=document.querySelector('label[for="'+id+'"]'),wrapper=e.closest('.field');if(label)label.hidden=true;e.hidden=true;e.autocomplete='off';
   // Only hide password input/label, not siblings such as a search explanation.
   const block=document.createElement('div'),s=document.createElement('span'),b=document.createElement('button');block.className='credential-reference';s.className='hint';b.type='button';b.className='textbtn';b.onclick=()=>prompt('yandex');block.append(s,b);e.after(block);bridges.push({status:s,button:b});}
 document.addEventListener('DOMContentLoaded',()=>{
   for(const id of ymMirrors){bridge(id);const e=$(id);e?.addEventListener('input',()=>change('yandex',e.value.trim()));}
   for(const id of ghMirrors){const e=$(id);e?.addEventListener('input',()=>{if(!syncing)change('github',e.value.trim());});}
   $('ymSharedToken').addEventListener('input',()=>change('yandex',value('yandex')));$('token').addEventListener('input',()=>{if(!syncing)change('github',value('github'));});
   $('showYmSharedToken').onclick=()=>{const el=$('ymSharedToken'),visible=el.type==='password';el.type=visible?'text':'password';$('showYmSharedToken').textContent=visible?'Скрыть':'Показать';};
   for(const service of Object.keys(fields)){$(remember[service]).onclick=()=>save(service);$(forget[service]).onclick=()=>remove(service);}
   const watcher=new MutationObserver(records=>{for(const r of records)if(r.target.open){mirroring('yandex');mirroring('github');}});for(const d of document.querySelectorAll('dialog'))watcher.observe(d,{attributes:true,attributeFilter:['open']});
   new MutationObserver(render).observe($('connText'),{childList:true,subtree:true,characterData:true});render();restore();
 });
 window.YMMCredentials={prompt,render};
})();
