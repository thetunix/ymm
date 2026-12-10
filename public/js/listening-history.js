(function(){
  'use strict';

  function createOutbox({storage,send,onAccepted,record=()=>{},setTimer,clearTimer,now=Date.now}){
    const prefix='ymm.history.pending.';
    const maxEvents=80,maxAge=7*24*60*60*1000;
    let active=null,queue=[],inFlight=null,timer=null,failures=0;

    function save(){
      try {
        if(queue.length)storage.setItem(prefix+active,JSON.stringify(queue));
        else storage.removeItem(prefix+active);
      }catch(_){}
    }
    function useAccount(uid){
      if(uid===active)return;
      active=uid;queue=[];inFlight=null;failures=0;
      if(timer!==null){clearTimer(timer);timer=null;}
      try{
        const items=JSON.parse(storage.getItem(prefix+uid)||'[]');
        if(Array.isArray(items))queue=items.filter(item=>item&&item.playId&&now()-Date.parse(item.timestamp)<=maxAge).slice(-maxEvents);
      }catch(_){}
      flush(false);
    }
    function enqueue(uid,event,keepalive=false){
      if(active!==uid)useAccount(uid);
      const index=queue.findIndex(item=>item.playId===event.playId);
      if(index===-1)queue.push(event);
      else if(queue[index].played<event.played)queue[index]=event;
      if(queue.length>maxEvents)queue.shift();
      save();
      record("queued",event);
      flush(keepalive);
    }
    function flush(keepalive=false){
      if(inFlight||!active||!queue.length||timer!==null)return;
      const unexpired=queue.filter(item=>now()-Date.parse(item.timestamp)<=maxAge);
      if(unexpired.length!==queue.length){queue=unexpired;save();}
      if(!queue.length)return;
      const event=queue[0],ticket={};inFlight=ticket;
      const nextDelay=()=>Math.min(120000,3000*2**Math.min(failures++,6));
      function retry(error){
        if(inFlight!==ticket)return;
        inFlight=null;
        record("retry",event,error);
        const index=queue.findIndex(item=>item.playId===event.playId);
        if(index!==-1&&index<queue.length-1){
          queue.push(queue.splice(index,1)[0]);
          save();
        }
        timer=setTimer(()=>{timer=null;flush(false);},nextDelay());
      }
      Promise.resolve().then(()=>{if(inFlight!==ticket)return null;record("sending",event);return send(event,keepalive);}).then(response=>{
        if(inFlight!==ticket)return;
        inFlight=null;
        if(!response.ok&&response.status!==400&&response.status!==404){
          inFlight=ticket;retry(response);return;
        }
        queue=queue.filter(item=>item.playId!==event.playId||item.played>event.played);
        save();failures=0;
        record(response.ok?"accepted":"rejected",event,response);
        if(response.ok)onAccepted();
        flush(false);
      },retry);
    }
    function retryNow(){
      if(timer!==null){clearTimer(timer);timer=null;}
      flush(false);
    }
    return {useAccount,enqueue,retryNow};
  }

  if(typeof module==='object'&&module.exports){module.exports={createOutbox};return;}
  async function send(event,keepalive){
    const controller=new AbortController();
    let timer;
    try{
      return await Promise.race([
        fetch('/api/history/playback',{
          method:'POST',keepalive,signal:controller.signal,
          headers:{'Content-Type':'application/json'},body:JSON.stringify(event)
        }).then(async response=>{
          const body=await response.json().catch(()=>null);
          return {ok:response.ok&&body?.ok===true,status:response.status,upstreamStatus:body?.upstreamStatus};
        }),
        new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('History request timed out'));},15000);}),
      ]);
    }finally{clearTimeout(timer);}
  }
  const events=[];
  function record(stage,event={},response={}){
    events.push({at:new Date().toISOString(),stage,trackId:event.trackId,played:event.played,
      playId:event.playId,title:event.title,artist:event.artist,duration:event.duration??event.durationHint,
      albumKnown:!!event.albumId,http:response.status,upstreamHttp:response.upstreamStatus,
      transportError:response instanceof Error&&response.status===undefined?response.name:undefined});
    if(events.length>120)events.shift();
  }
  const outbox=createOutbox({
    record,
    storage:localStorage,send,onAccepted:()=>window.dispatchEvent(new Event('ymm-history-synced')),
    setTimer:setTimeout,clearTimer:clearTimeout
  });
  window.ymmListeningHistory={...outbox,record,diagnostics:()=>events.slice()};
  window.addEventListener('online',outbox.retryNow);
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')outbox.retryNow();});
})();
