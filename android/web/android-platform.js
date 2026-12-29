(function(){
  'use strict';
  const bridge=window.ymmNativePlatform;
  if(!bridge)return;

  const pending=new Map();
  let nextId=0;
  bridge.onmessage=function(event){
    let result;
    try{result=JSON.parse(event.data);}catch(_){return;}
    const run=pending.get(result.id);
    if(!run)return;
    if(Number.isFinite(result.progress)){
      if(run.onProgress)run.onProgress(result.progress);
      return;
    }
    pending.delete(result.id);clearTimeout(run.timer);run.resolve(result);
  };
  function call(command,version,onProgress,tag){
    return new Promise(function(resolve,reject){
      const id=String(++nextId);
      const timer=setTimeout(function(){
        pending.delete(id);reject(Error('Устройство не ответило'));
      },['insets','historyDiagnostics'].includes(command)?5000:240000);
      pending.set(id,{resolve,timer,onProgress});
      bridge.postMessage(JSON.stringify({id,command,version,...(tag?{tag}:{})}));
    });
  }
  let buttons=false, backdropObserver=null, receivedInsets=false;
  function refreshBackdrop(){
    if(buttons)bridge.postMessage(JSON.stringify({id:'appearance',command:'navBackdrop'}));
  }
  function observeBackdrop(){
    if(!buttons || backdropObserver || !document.body)return;
    backdropObserver=new MutationObserver(refreshBackdrop);
    // No frame/scroll polling. Only inspect the app's visual state, not its contents.
    for(const id of ['full','fullbg','main','mobile-dock']){
      const el=document.getElementById(id);
      if(el)backdropObserver.observe(el,{attributes:true,attributeFilter:['class','style']});
    }
    backdropObserver.observe(document.body,{attributes:true,attributeFilter:['class']});
    refreshBackdrop();
  }
  function setInsets(values){
    receivedInsets=true;
    buttons=values[4]===true;
    if(buttons && !document.body)document.addEventListener('DOMContentLoaded',observeBackdrop,{once:true});
    else if(buttons)observeBackdrop();
    else if(backdropObserver){backdropObserver.disconnect();backdropObserver=null;}
    const style=document.documentElement.style;
    ['top','bottom','left','right'].forEach(function(side,i){
      const value=Number(values[i]);
      if(Number.isFinite(value)&&value>=0)style.setProperty('--android-inset-'+side,value+'px');
    });
  }
  window.ymmPlatform=Object.freeze({
    releaseChannel:'android-next2',
    setInsets,
    historyDiagnostics:()=>call('historyDiagnostics'),
    stageUpdate:(version,onProgress,tag)=>call('stageUpdate',version,onProgress,tag),
    installUpdate:(version,tag)=>call('installUpdate',version,undefined,tag),
  });
  call('insets').then(result=>{if(result.ok&&!receivedInsets)setInsets(result.insets);}).catch(function(){});
})();
