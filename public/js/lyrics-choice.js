/* Shared by the server, Direct mobile bridge and lyric UI. This module
   selects from providers supplied by the caller; it never performs I/O. */
(function(root, factory) {
  const choice = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = choice;
  if (root) root.ymmLyricsChoice = choice;
})(typeof window !== 'undefined' ? window : null, () => {
  'use strict';
  const order = Object.freeze(['library', 'yandex', 'youtube', 'lrcmux', 'lrclib']);
  const usable = text => typeof text === 'string' && /[\p{L}\p{N}]/u.test(text) &&
    !/^\s*\[[^\]]+\]\s*$/u.test(text);
  const number = value => (typeof value === 'number' || typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value.trim())) &&
    Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : null;
  function parse(raw) {
    const out=[];
    const stamp=/^\[(\d+):(\d{1,2})(?:[.:](\d+))?\]/;
    for (const original of String(raw || '').replace(/^\uFEFF/,'').split(/\r?\n/)) {
      let text=original.trim(), m;
      const times=[];
      while ((m=stamp.exec(text))) {
        const sec=Number(m[1])*60+Number(m[2])+Number('0.'+(m[3]||'0'));
        if (Number(m[2])<60 && Number.isFinite(sec)) times.push(sec);
        text=text.slice(m[0].length).trimStart();
      }
      if (!times.length && /^\[[a-z#][\w#-]*\s*:[^\]]*\]$/i.test(text)) continue;
      if (times.length) for (const t of times) out.push({t,text});
      else if (text) out.push({t:null,text});
    }
    return out;
  }
  function time(value,duration) {
    const t=number(value),secs=number(duration);
    return t!=null && (!secs || t<=secs+5) ? t : null;
  }
  function hasTiming(lines,duration) {
    if (!Array.isArray(lines)) return false;
    const words=lines.filter(line=>usable(line?.text));
    if (!words.length) return false;
    const timed=words.map(line=>time(line.t,duration)).filter(t=>t!=null);
    // A blank timed intro plus untimed text, or a stack of lines all at
    // 00:00, is not line sync. A genuine one-line cue with a real onset
    // is supported. Never hide untimed lyric lines behind a partial LRC.
    return words.length===1 ? timed.length===1 && timed[0]>0 : new Set(timed).size>=2 && timed.length===words.length;
  }
  function subscriptionNotice(lines) {
    const text=lines.map(line=>String(line?.text||'')).join(' ').replace(/[^а-яё]+/gi,' ');
    return /подключите\s+подписку(?:\s+на\s+плюс)?\s+чтобы\s+видеть\s+тексты/iu.test(text);
  }
  function normalize(value,duration,allowNotice=false) {
    if (!value) return null;
    const input=Array.isArray(value.synced) && value.synced.length ? value.synced : parse(value.plain);
    const lines=input.filter(line=>line && typeof line.text==='string').map(line=>{
      const t=time(line.t,duration),end=time(line.end,duration);
      return end!=null && t!=null && end>t ? {t,end,text:line.text.trim()} : {t,text:line.text.trim()};
    });
    if (!lines.some(line=>usable(line.text))) return null;
    const notice=subscriptionNotice(lines);
    if(notice && !allowNotice) return null;
    const isSynced=!notice && value.isSynced!==false && hasTiming(lines,duration);
    const synced=isSynced ? lines.sort((a,b)=>(a.t??Infinity)-(b.t??Infinity)) :
      lines.filter(l=>l.text).map(l=>({t:null,text:l.text}));
    return {...value,synced,isSynced};
  }
  async function auto(providers,duration,signal) {
    let plain=null;
    const cancelled=()=>!!signal?.aborted;
    const limits={library:4800,yandex:8800,youtube:8000,lrcmux:4800,lrclib:4800};
    const get=async name=>{
      if(typeof providers[name]!=='function' || cancelled())return null;
      let timer,cancel;
      try {
        const deadline=new Promise(resolve=>{
          cancel=()=>resolve(null);
          timer=setTimeout(cancel,limits[name]);
          signal?.addEventListener('abort',cancel,{once:true});
        });
        return normalize(await Promise.race([Promise.resolve().then(()=>cancelled()?null:providers[name]()),deadline]),duration);
      } catch (_) { return null; }
      finally {clearTimeout(timer);if(cancel)signal?.removeEventListener('abort',cancel);}
    };
    // Do not leak metadata to a later group once a preferred source has
    // good timing. Keep the two existing lower-priority indexes concurrent.
    for(const group of [[order[0]],[order[1]],[order[2]],order.slice(3)]) {
      if(cancelled()) return null;
      const pending=group.map(get);
      for(const promise of pending){
        const value=await promise;
        if(cancelled()) return null;
        if(value?.isSynced) return value;
        if(!plain && value) plain=value;
      }
    }
    return plain;
  }
  // Multiple views may request one track. Cancel the provider chain only
  // when its *last* consumer leaves; a late completion cannot refill a
  // cleared/account-switched entry.
  function createCache(load,{now=Date.now,limit=80}={}) {
    const entries=new Map();
    function drop(key,entry) { if(entries.get(key)===entry)entries.delete(key); }
    function clear() { for(const entry of entries.values())entry.controller?.abort();entries.clear(); }
    const aborted=()=>Object.assign(new Error('Lyrics request cancelled'),{name:'AbortError'});
    function read(key,input,signal) {
      if(signal?.aborted)return Promise.reject(aborted());
      let entry=entries.get(key);
      if(entry && entry.done && entry.expires>now()) return Promise.resolve(entry.value);
      if(!entry || entry.done) {
        entry={controller:new AbortController(),users:0,done:false};
        entries.set(key,entry);
        entry.pending=Promise.resolve().then(()=>{
          if(entry.controller.signal.aborted)throw aborted();
          return load(input,entry.controller.signal);
        }).then(value=>{
          entry.done=true;entry.value=value;
          entry.expires=now()+(value?.lyrics?.isSynced?600000:value?.lyrics?30000:15000);
          for(const [k,v] of entries)if(v.done&&(v.expires<=now() || entries.size>limit))drop(k,v);
          return value;
        },err=>{entry.done=true;drop(key,entry);throw err;});
      }
      entry.users++;
      return new Promise((resolve,reject)=>{
        let ended=false;
        function finish(fn,value){
          if(ended)return;
          ended=true;entry.users--;signal?.removeEventListener('abort',cancel);fn(value);
        }
        function cancel(){
          finish(reject,aborted());
          if(!entry.users&&!entry.done){drop(key,entry);entry.controller.abort();}
        }
        signal?.addEventListener('abort',cancel,{once:true});
        entry.pending.then(value=>finish(resolve,value),err=>finish(reject,err));
      });
    }
    return {read,clear};
  }
  return Object.freeze({order,parse,hasTiming,normalize,auto,subscriptionNotice,createCache});
});
