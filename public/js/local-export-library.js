/* Own-file source for export, independently from playback and public catalogs.
   File objects only; selecting a folder grants this page access until reload.
   No filesystem paths from JSON, no remote URL or fetch. */
(function(){
  'use strict';
  const idPattern=/^u?\d{1,20}$/;
  const maxBytes=512*1024*1024,validExt=new Set(['mp3','wav','m4a','aac','flac','ogg','opus','webm']);
  function candidate(file){
    const rel=String(file?.webkitRelativePath||'').split('/');
    // Select the tracks folder itself, or a root containing tracks/<ID>.
    if(rel.length!==2&&!(rel.length===3&&rel[1]==='tracks'))return '';
    if(rel.some(part=>!part||part==='.'||part==='..'||part.includes('\\')))return '';
    const match=/^(u?\d{1,20})(?:\.(mp3|wav|m4a|aac|flac|ogg|opus|webm))?$/i.exec(rel.at(-1));
    if(!match||rel.at(-1)!==file.name||file.size<1||file.size>maxBytes)return '';
    return match[1];
  }
  function index(files){
    const byId=new Map(),ambiguous=new Set();
    for(const f of files){
      const id=candidate(f);if(!id||ambiguous.has(id))continue;
      if(byId.has(id)){byId.delete(id);ambiguous.add(id);continue;}byId.set(id,f);
    }
    return {byId,ambiguous};
  }
  async function extension(file){
    if(!(file instanceof Blob)||file.size<4||file.size>maxBytes)throw Error('Файл недоступен или больше 512 МБ');
    const data=new Uint8Array(await file.slice(0,64).arrayBuffer()),header=String.fromCharCode(...data);
    const declared=String(file.name||'').split('.').pop().toLowerCase();
    let found='';
    if(header.startsWith('RIFF')&&header.slice(8,12)==='WAVE')found='wav';
    else if(header.startsWith('fLaC'))found='flac';
    else if(header.startsWith('OggS'))found=declared==='opus'||header.includes('OpusHead')?'opus':'ogg';
    else if(header.slice(4,8)==='ftyp')found='m4a';
    else if(data[0]===0x1a&&data[1]===0x45&&data[2]===0xdf&&data[3]===0xa3)found='webm';
    else if((data[0]===0xff&&(data[1]&0xf6)===0xf0))found='aac';
    else if(header.startsWith('ID3')||data[0]===0xff&&(data[1]&0xe0)===0xe0)found='mp3';
    if(!validExt.has(found))throw Error('Не удалось определить формат вашего аудиофайла');
    // Match the source container, not a possibly misleading file extension.
    return found;
  }
  function create(){
    let account='',folder='',files=new Map(),ambiguous=new Set(),manual=new Map();
    function sync(uid){
      uid=String(uid||'');if(uid!==account){account=uid;folder='';files.clear();ambiguous.clear();manual.clear();}
      return !!uid;
    }
    function attach(uid,list){
      if(!sync(uid))throw Error('Войдите в аккаунт');
      if(!list?.length)return false; // dismissed picker leaves current selection alone
      const next=index(list);
      if(!next.byId.size&&!next.ambiguous.size)throw Error('В папке нет файлов с ID треков. Выберите папку tracks или её родительскую папку.');
      files=next.byId;ambiguous=next.ambiguous;manual.clear();folder=String(list[0].webkitRelativePath||'').split('/')[0];
      return true;
    }
    function attachFile(uid,id,file){
      if(!sync(uid)||!idPattern.test(String(id))||!(file instanceof Blob)||file.size<1||file.size>maxBytes)throw Error('Недопустимый аудиофайл');
      manual.set(String(id),file);
    }
    function get(uid,id){
      if(!sync(uid))return null;
      id=String(id);return manual.get(id)||files.get(id)||null;
    }
    function info(uid,id){
      sync(uid);return{folder,count:files.size,ambiguous:ambiguous.has(String(id))&&!manual.has(String(id))};
    }
    function clear(uid){if(sync(uid)){folder='';files.clear();ambiguous.clear();manual.clear();}}
    return {attach,attachFile,get,info,clear};
  }
  const api={create,extension,index};
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(typeof window!=='undefined')window.ymmLocalExportLibrary=create(),window.ymmLocalExportLibraryFormat=extension;
})();
