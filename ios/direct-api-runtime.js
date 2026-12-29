
  function response(status,body){return {status,body,ok:status>=200&&status<300,json:async()=>body,text:async()=>JSON.stringify(body)};}
  function page(items,q){
    const offset=Math.max(0,Number(q.get('offset'))||0),limit=q.has('limit')?Math.max(1,Math.min(300,Number(q.get('limit'))||20)):items.length;
    const selected=items.slice(offset,offset+limit);
    return {items:selected,offset,limit,total:items.length,nextOffset:offset+selected.length,hasMore:offset+selected.length<items.length};
  }
  const local=()=>window.ymmLocalAudio;
  let accountCache=null,wheelSession=null,directWheel=null;
  async function currentAccount(token){if(accountCache&&accountCache.token===token&&Date.now()-accountCache.time<15000)return accountCache.value;const value=await catalog.accountStatus(token);accountCache={token,time:Date.now(),value};return value;}
  const session=()=>window.ymmDirect.getToken().then(r=>r.token||'');
  async function api(token,path,options={}){
    const headers={'X-Yandex-Music-Client':options.client||'YandexMusicDesktopAppWindows/5.13.2',Accept:'*/*'};
    if(path.endsWith('/with-tracks')||path.startsWith('/landing3'))headers['Cache-Control']='no-cache';
    if(options.userAgent)headers['User-Agent']=options.userAgent;
    let body;
    if(options.form){headers['Content-Type']='application/x-www-form-urlencoded';body=new URLSearchParams(options.form).toString();}
    if(options.json!==undefined){headers['Content-Type']='application/json';body=JSON.stringify(options.json);}
    const query=options.params?new URLSearchParams(options.params).toString():'';
    const result=await window.ymmDirect.request('https://api.music.yandex.net'+path+(query?(path.includes('?')?'&':'?')+query:''),{method:options.method||'GET',headers,body});
    let parsed;try{parsed=JSON.parse(result.body||'null');}catch(_){}
    if(!result.ok){const error=new Error(parsed?.error?.message||result.error||('Яндекс: HTTP '+result.status));error.status=result.status||502;throw error;}
    return parsed?.result??(options.allowUnwrapped?parsed:null);
  }
  const LRCMUX='https://api.lrcmux.dev',LRCLIB='https://lrclib.net',LRCLIB_UA='YMM';
  async function requestLyrics(url){
    const res=await shellFetch(url,{credentials:'omit',redirect:'error',signal:AbortSignal.timeout(4000)});
    const text=await res.text();
    let json=null;
    if(url.startsWith(LRCLIB+'/'))try{json=JSON.parse(text);}catch(_){}
    return {status:res.status,text,json};
  }
  async function directLyrics(id){
    if(!/^\d+$/.test(String(id)))return null;
    const signed=await window.ymmDirect.lyricsSignature(String(id));
    if(!signed.ok)throw Error('Не удалось подписать запрос текста');
    let data;
    try{
      data=await api(null,'/tracks/'+encodeURIComponent(id)+'/lyrics',{params:{format:'LRC',timeStamp:signed.timestamp,sign:signed.sign},client:'YandexMusicAndroid/24023621',userAgent:'Yandex-Music-API'});
    }catch(error){if(error.status===404)return null;throw error;}
    if(!data?.downloadUrl)return null;
    const raw=await window.ymmDirect.request(data.downloadUrl,{});
    if(!raw.ok)throw Error('Не удалось скачать текст Яндекса');
    return lyricsResult('yandex',raw.body,raw.body);
  }
  const userKey=(uid,name)=>'ymm.direct.'+uid+'.'+name;
  function readMap(key){try{return JSON.parse(localStorage.getItem(key)||'{}');}catch(_){return {};}}
  function storeMap(key,value){localStorage.setItem(key,JSON.stringify(value));}
  function override(items){return local()?local().decorate(items):items;}
  window.ymmDirectStream=async (id,processed)=>{const r=await window.ymmDirect.streamInfo(String(id),processed);if(!r.ok)throw Error(r.error||'Яндекс не выдал аудиоссылку');return r.url;};
  window.ymmDirectApi=async function(path,opts={}){
    const u=new URL(path,location.href),p=u.pathname,q=u.searchParams,method=opts.method||'GET';
    const body=()=>{
      let value;
      try{value=typeof opts.body==='string'?JSON.parse(opts.body||'{}'):{};}catch(_){}
      if(!value||typeof value!=='object'||Array.isArray(value)){const e=Error('Нужен JSON-объект');e.status=400;throw e;}
      return value;
    };
    try{
      if(p==='/api/logout'){accountCache=null;wheelSession=null;await window.ymmDirect.clearToken();return response(200,{ok:true});}
      if(p==='/api/vibe-shader'){const r=await shellFetch('/js/vibe-shader.json');return response(r.status,await r.json());}
      const token=await session();if(!token)return response(401,{ok:false,error:'auth',authRequired:true});
      const id=q.get('id')||'';
      const result=x=>response(200,Object.assign({ok:true},x));
      if(p==='/api/lyrics'||p==='/api/lyrics/variants'){
        const source=q.get('source')||'auto',variants=p.endsWith('/variants');
        const allowExternal=localStorage.getItem('ymm.setting.externalLyrics')==='1';
        if(!['auto','yandex','library'].includes(source)&&!allowExternal)
          return response(409,{ok:false,error:'Разрешите внешний поиск в настройках текста'});
        const meta={artist:q.get('artist')||'',title:q.get('title')||'',album:q.get('album')||'',durationSec:Number(q.get('dur'))/1000};
        const providers={library:()=>libraryLyrics(id),yandex:()=>directLyrics(id)};
        if(allowExternal)for(const name of lyricChoice.order.slice(2))
          providers[name]=async()=>{
            if(localStorage.getItem('ymm.setting.externalLyrics')!=='1'||opts.signal?.aborted)return null;
            const value=await externalLyrics(name,meta);
            return localStorage.getItem('ymm.setting.externalLyrics')==='1'&&!opts.signal?.aborted?value:null;
          };
        if(!variants){
          if(source==='auto')return result({lyrics:await lyricChoice.auto(providers,meta.durationSec,opts.signal)});
          return result({lyrics:Object.hasOwn(providers,source)?lyricChoice.normalize(await providers[source](),meta.durationSec):null});
        }
        const items=[];
        for(const provider of lyricChoice.order){
          if(!Object.hasOwn(providers,provider)||opts.signal?.aborted)continue;
          try{
            const value=lyricChoice.normalize(await providers[provider](),meta.durationSec);
            if(value)items.push({...value,key:provider,title:meta.title,artist:meta.artist,lineCount:value.synced.length});
          }catch(_){}
        }
        return result({items});
      }
      const account=await currentAccount(token),uid=String(account.uid||'');
      if(!uid)return response(502,{ok:false,error:'Яндекс временно не вернул данные аккаунта'});
      if(p==='/api/presaves'){const reply=await catalog.presavesRequest(token,uid,method,q);return response(reply.status,reply.body);}
      if(p==='/api/me'){
        let avatar='';try{const r=await window.ymmDirect.request('https://login.yandex.ru/info?format=json',{headers:{Authorization:'OAuth '+token}});const profile=JSON.parse(r.body||'{}');if(r.ok&&!profile.is_avatar_empty&&profile.default_avatar_id)avatar='https://avatars.yandex.net/get-yapic/'+profile.default_avatar_id+'/islands-200';}catch(_){}
        return result({me:{...account,uid,name:account.name||account.login,avatar,admin:false},stats:local()?.counts()||{}});
      }
      if(p.startsWith('/api/rename/')){
        const tid=decodeURIComponent(p.slice('/api/rename/'.length));if(!local())throw Error('Локальное хранилище недоступно');
        if(method==='DELETE')await local().removeRename(tid);else await local().setRename(tid,body().title);
        return result({title:body().title||'',local:true});
      }
      if(p.startsWith('/api/cover/')){
        const tid=decodeURIComponent(p.slice('/api/cover/'.length));if(!local())throw Error('Локальное хранилище недоступно');
        if(method==='DELETE')await local().removeCover(tid);else if(method==='POST')await local().setCover(tid,opts.body);else return response(405,{ok:false,error:'Используется локальный URL обложки'});
        return result({local:true});
      }
      if(p.startsWith('/api/replace/')){
        const tid=decodeURIComponent(p.slice('/api/replace/'.length));if(!local())throw Error('Локальное хранилище недоступно');
        if(method==='DELETE'){if(local().list().some(t=>String(t.id)===tid&&t.uploaded))await local().deleteTrack(tid);else await local().remove(tid);}
        else if(method==='PATCH')await local().setEnabled(tid,!!body().enabled);
        else if(method==='POST')await local().put(tid,opts.body);
        else return response(405,{ok:false,error:'method'});
        return result({enabled:local().has(tid),local:true});
      }
      if(p==='/api/mytracks'||p==='/api/uploaded')return result({items:[],counts:{}});
      if(p==='/api/library'){
        const ids=await catalog.likedTrackIds(token,uid),localLikes=readMap(userKey(uid,'likes')),refs=[...Object.keys(localLikes).filter(id=>!ids.includes(id)),...ids],slice=page(refs,q),wanted=slice.items.filter(id=>!localLikes[id]);
        const fetched=[];for(let i=0;i<wanted.length;i+=300)fetched.push(...await catalog.getTracks(token,wanted.slice(i,i+300)));const byId=new Map(fetched.map(t=>[String(t.id),t]));
        return result({...slice,items:override(slice.items.map(id=>localLikes[id]||byId.get(id)).filter(Boolean))});
      }
      if(p==='/api/likes')return result({ids:[...new Set([...(await catalog.likedTrackIds(token,uid)),...Object.keys(readMap(userKey(uid,'likes')))])]});
      if(p.startsWith('/api/like/')){
        const tid=decodeURIComponent(p.slice('/api/like/'.length)),on=method!=='DELETE';
        if(/^\d+$/.test(tid)){
          const ok=on?await catalog.likeTracks(token,uid,[tid]):await catalog.unlikeTracks(token,uid,[tid]);
          if(!ok)return response(502,{ok:false,error:'Яндекс не подтвердил отметку трека'});
        }
        else{const key=userKey(uid,'likes'),bag=readMap(key);if(on)bag[tid]=Object.assign({id:tid},body());else delete bag[tid];storeMap(key,bag);}
        return result({liked:on});
      }
      const library=window.ymmSharedLibrary;
      if(library&&p==='/api/album'&&library.custom(id)){
        const view=await library.albumView(await library.load(),id,ids=>catalog.getTracks(token,ids));
        return response(view.ok?200:404,view);
      }
      if(p==='/api/tracks'&&q.get('canonical')==='1'){
        const ids=[...new Set((q.get('ids')||'').split(',').filter(Boolean))];
        if(!ids.length||ids.length>50||ids.some(k=>!/^\d{1,20}$/.test(k)))return response(400,{ok:false});
        return result({items:await catalog.getTracks(token,ids)});
      }
      if(p==='/api/tracks'&&(q.get('ids')||'').includes('u')){
        const ids=[...new Set(q.get('ids').split(','))];
        if(!library||ids.length>50||ids.some(k=>!/^u?\d{1,20}$/.test(k)))return response(400,{ok:false});
        const items=await library.trackList(await library.load(),ids,keys=>catalog.getTracks(token,keys),
          k=>local()?.list().find(t=>String(t.id)===k));
        return result({items:override(items)});
      }
      if(p==='/api/tracks')return result({items:override(await catalog.getTracks(token,(q.get('ids')||'').split(',').filter(Boolean)))});
      if(p==='/api/track'||p==='/api/track/info'){
        const upload=/^u\d+$/.test(id);
        const own=local()?.list().find(t=>String(t.id)===id)||(upload&&library&&(await library.load()).uploads.get(id));
        const track=own||(!upload&&(await catalog.getTracks(token,[id]))[0]);
        if(!track)return response(404,{ok:false,error:'Трек не найден'});
        let credits=[];if(p==='/api/track/info'&&!own)try{credits=await catalog.trackCredits(token,id);}catch(_){}
        return result({track:override({...track}),credits});
      }
      if(p==='/api/searchall'){const data=await catalog.searchAll(token,q.get('q')||'');data.tracks=override(data.tracks);return result(data);}
      if(p==='/api/search')return result({items:override(await catalog.search(token,q.get('q')||'',q.get('type')||'track',Number(q.get('page')||0)))});
      if(p==='/api/search/landing')return result({blocks:await catalog.searchLanding(token)});
      if(p==='/api/feed')return result({blocks:await catalog.feedBlocks(token,q.get('refresh')==='1')});
      if(p==='/api/chart'){const chart=await catalog.chartTracks(token,id||'russia');chart.items=override(chart.items);return result({chart});}
      if(p==='/api/similar')return result({items:override(await catalog.similarTracks(token,id))});
      if(/^\/api\/collection\/(albums|artists|playlists|recap|mobile)$/.test(p))return result({items:await catalog.collectionShelf(token,uid,p.split('/').pop())});
      if(p==='/api/playlists')return result(page(await catalog.userPlaylists(token,uid),q));
      if(p==='/api/playlist'){const [owner,kind]=id.split(':');if(!owner||!kind)return response(400,{ok:false,error:'Неверный плейлист'});const data=page(await catalog.playlistTracks(token,owner,kind),q);return result({...data,items:override(data.items)});}
      if(p==='/api/playlist/create'){const b=body();return result({item:await catalog.createPlaylist(token,uid,b.title,b.visibility)});}
      if(p==='/api/playlist/name'){const b=body();return response(200,{ok:await catalog.renamePlaylist(token,uid,String(b.kind).split(':').pop(),b.title)});}
      if(p==='/api/playlist/delete')return response(200,{ok:await catalog.deletePlaylist(token,uid,String(body().kind).split(':').pop())});
      if(p==='/api/playlist/add-tracks'){
        if(method!=='POST')return response(405,{ok:false,error:'Требуется POST'});
        try{return result(await catalog.addTracksToPlaylist(token,uid,body()));}
        catch(e){return response(e.status||502,{ok:false,error:e.status===409?'Плейлист изменился. Повторите добавление':e.message});}
      }
      if(p==='/api/playlist/add')return response(200,{ok:await catalog.addToPlaylist(token,uid,String(q.get('kind')||'').split(':').pop(),q.get('track'),q.get('album')||'')});
      if(p==='/api/playlist/remove'){
        if(method!=='POST')return response(405,{ok:false,error:'Требуется POST'});
        const expected={owner:q.get('owner'),track:q.get('track'),revision:q.get('revision')};
        return response(200,{ok:await catalog.removeFromPlaylist(token,uid,q.get('kind'),q.get('index'),expected)});
      }
      if(p==='/api/library/dislikes'){
        const offset=Math.max(0,Number(q.get('offset'))||0),limit=Math.max(1,Math.min(100,Number(q.get('limit'))||30));
        const data=await catalog.dislikedTracksPage(token,uid,offset,limit);
        return result({...data,items:override(data.items)});
      }
      if(p==='/api/library/entities'){const [albums,artists,playlists]=await Promise.all(['album','artist','playlist'].map(type=>catalog.likedEntityIds(token,uid,type)));return result({albums,artists,playlists});}
      if(p==='/api/entity/like')return response(200,{ok:await catalog.setEntityLike(token,uid,q.get('type'),id,method!=='DELETE'),liked:method!=='DELETE'});
      if(p==='/api/entity/dislike')return response(200,{ok:await catalog.setEntityDislike(token,uid,q.get('type'),id,method!=='DELETE'),disliked:method!=='DELETE'});
      if(p==='/api/pins')return result({items:await catalog.pins(token)});
      if(p==='/api/pin'){const b=body();return response(200,{ok:await catalog.setPin(token,b.type,b,method!=='DELETE'),pinned:method!=='DELETE'});}
      if(p==='/api/history/playback'&&method==='POST'){
        const b=body(),trackId=String(b.trackId||''),albumId=String(b.albumId||''),playId=String(b.playId||''),timestamp=Date.parse(b.timestamp);
        const {duration,played,position}=b;
        if(!uid||!/^\d{1,20}$/.test(trackId)||(albumId&&!/^\d{1,20}$/.test(albumId))||!/^[a-f0-9-]{36}$/i.test(playId)||
          !Number.isFinite(timestamp)||![duration,played,position].every(n=>Number.isFinite(n)&&n>=0&&n<=86400)||
          duration===0||played===0||position>duration)return response(400,{ok:false,error:'invalid playback event'});
        try {
        const ok=await reportCatalogPlayback(catalog,token,uid,{trackId,albumId,playId,duration,played,position,
          timestamp:new Date(timestamp).toISOString(),fromWave:b.fromWave===true,local:b.local===true,...playbackReportMetadata(b)});
        return response(ok?200:502,{ok});
        } catch(error) {
          return response(error.status===404?404:502,{ok:false,upstreamStatus:Number(error.status)||undefined});
        }
      }
      if(p==='/api/history'){const h=await catalog.musicHistoryPage(token,q.get('date')||'',Number(q.get('offset')||0),Number(q.get('limit')||20));return result({...h,items:override(h.items),hasMore:h.nextOffset<h.total});}
      if(p==='/api/stations'){
        if(['desktop-wheel','wave-wheel'].includes(q.get('view'))){if(!directWheel)directWheel=wheelTools.createOfficialWheel(api);if(!wheelSession||wheelSession.token!==token)wheelSession={token};return result({items:await directWheel(wheelSession,q.get('station'))});}
        return result({items:await catalog.rotorStations(token)});
      }
      if(p==='/api/wave'){const station=q.get('station')||'user:onyourwave',data=await catalog.waveTracks(token,station,q.get('queue')||'');return result({...data,items:override(data.items),station});}
      if(p==='/api/wave/feedback')return response(200,{ok:await catalog.waveFeedback(token,q.get('station')||'user:onyourwave',q.get('type'),q.get('track'),q.get('batch'),Number(q.get('seconds')||0))});
      if(p==='/api/album'){const data=await catalog.albumWithTracks(token,id);return data?result({album:data.album,items:override(data.tracks)}):response(404,{ok:false,error:'Альбом не найден'});}
      if(p==='/api/artist')return result({info:await catalog.artistInfo(token,id)});
      if(p==='/api/artist/tracks'){const n=Number(q.get('page')||0),limit=Number(q.get('limit')||20),items=await catalog.artistTracks(token,id,n,limit);return result({items:override(items),offset:n*limit,nextOffset:(n+1)*limit,limit,hasMore:items.length>=limit});}
      if(p==='/api/artist/albums'){const n=Number(q.get('page')||0),limit=Number(q.get('limit')||20);return result({...await catalog.artistAlbums(token,id,n,limit),offset:n*limit,nextOffset:(n+1)*limit,limit});}
      if(p==='/api/artist/familiar'){
        const [likes,history,info]=await Promise.all([catalog.likedTracks(token,uid),catalog.musicHistoryTracks(token,20),catalog.artistInfo(token,id)]),belongs=t=>(t.artistList||[]).some(a=>String(a.id)===id);
        const liked=new Set(likes.map(t=>t.id)),all=[...likes,...(info?.popularTracks||[])],unique=[...new Map(all.map(t=>[t.id,t])).values()];
        return result({collection:override(unique.filter(t=>belongs(t)&&liked.has(t.id))),wave:override(history.filter(belongs))});
      }
      if(p==='/api/lyrics/custom'){
        const key=userKey(uid,'lyrics'),bag=readMap(key);
        if(method==='GET')return result(id?{text:bag[id]||null}:{items:bag});
        if(!id)return response(400,{ok:false,error:'no id'});
        if(!['POST','PUT','DELETE'].includes(method))return response(405,{ok:false,error:'method'});
        const text=method==='DELETE'?'':body().text;
        if(typeof text!=='string')return response(400,{ok:false,error:'Нужно текстовое поле text'});
        const deleted=!text.trim();
        if(deleted)delete bag[id];else bag[id]=text.slice(0,60000);
        storeMap(key,bag);return result({saved:!deleted,deleted});
      }
      return response(501,{ok:false,error:'Маршрут недоступен в IPA: '+p});
    }catch(error){
      if(error.status===401){
        // A track/rotor endpoint can reject a request without revoking OAuth.
        // Only a separate account-status rejection may require signing in.
        try{const token=await session();if(!token)return response(401,{ok:false,authRequired:true,error:'Войдите в аккаунт'});await catalog.accountStatus(token);}
        catch(check){if(check.status===401)return response(401,{ok:false,authRequired:true,error:'Яндекс отклонил токен'});}
        return response(502,{ok:false,error:'Яндекс временно отклонил запрос. Токен сохранён.'});
      }
      return response(error.status||502,{ok:false,error:error.message||String(error)});
    }
  };
  const shellFetch=window.fetch.bind(window);
  window.fetch=function(input,opts){const u=new URL(typeof input==='string'?input:input.url,location.href);return u.origin===location.origin&&u.pathname.startsWith('/api/')?window.ymmDirectApi(u.pathname+u.search,opts||{}):shellFetch(input,opts);};

