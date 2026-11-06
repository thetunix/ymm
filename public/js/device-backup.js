/* ZIP reader over Blob slices: the archive never goes into one ArrayBuffer.
   Store and raw DEFLATE only; no remote requests or executable archive paths. */
(function () {
  'use strict';
  var table = new Uint32Array(256);
  for (var i=0;i<256;i++) { var c=i;for(var k=0;k<8;k++)c=(c>>>1)^(0xedb88320&-(c&1));table[i]=c>>>0; }
  function invalid(message) { throw new Error(message || 'Повреждён ZIP-бэкап'); }
  function within(start,length,total) { if(!Number.isSafeInteger(start)||!Number.isSafeInteger(length)||start<0||length<0||start+length>total)invalid(); }
  async function view(file,start,length) { within(start,length,file.size);return new DataView(await file.slice(start,start+length).arrayBuffer()); }
  async function open(file) {
    if(!file||file.size<22)invalid('Выберите ZIP-бэкап');
    var base=Math.max(0,file.size-65557),tail=await view(file,base,file.size-base),end=-1;
    for(var j=tail.byteLength-22;j>=0;j--)if(tail.getUint32(j,true)===0x06054b50&&j+22+tail.getUint16(j+20,true)===tail.byteLength){end=j;break;}
    if(end<0)invalid('Не удалось прочитать каталог ZIP');
    if(tail.getUint16(end+4,true)||tail.getUint16(end+6,true))invalid('Многотомный ZIP не поддерживается');
    var count=tail.getUint16(end+10,true),length=tail.getUint32(end+12,true),offset=tail.getUint32(end+16,true);
    if(count===65535||length===0xffffffff||offset===0xffffffff)invalid('ZIP64 не поддерживается. Экспортируйте обычный ZIP');
    if(count>50000||length>16*1024*1024)invalid('Слишком большой каталог ZIP');
    within(offset,length,base+end);
    var central=await view(file,offset,length),entries=new Map(),decoder=new TextDecoder('utf-8',{fatal:true}),p=0;
    for(var n=0;n<count;n++){
      within(p,46,central.byteLength);
      if(central.getUint32(p,true)!==0x02014b50)invalid();
      var flags=central.getUint16(p+8,true),method=central.getUint16(p+10,true),size=central.getUint32(p+24,true),packed=central.getUint32(p+20,true);
      var nameLength=central.getUint16(p+28,true),extra=central.getUint16(p+30,true),comment=central.getUint16(p+32,true),local=central.getUint32(p+42,true);
      within(p+46,nameLength+extra+comment,central.byteLength);
      if(flags&1)invalid('ZIP с паролем не поддерживается');
      if(size===0xffffffff||packed===0xffffffff||local===0xffffffff)invalid('ZIP64 не поддерживается');
      var name=decoder.decode(new Uint8Array(central.buffer,p+46,nameLength)).replace(/\\/g,'/');
      if(name.startsWith('/')||name.split('/').some(function(part){return part==='..';}))invalid('Недопустимый путь внутри ZIP');
      if(!name.endsWith('/')){
        if(entries.has(name))invalid('В ZIP повторяются имена файлов');
        entries.set(name,{name:name,method:method,size:size,packed:packed,local:local,crc:central.getUint32(p+16,true)});
      }
      p+=46+nameLength+extra+comment;
    }
    if(p!==central.byteLength)invalid();
    async function read(entry,limit,onChunk) {
      if(!entry)invalid('В бэкапе отсутствует файл');
      if(entry.size>limit)invalid('Файл '+entry.name+' превышает допустимый размер');
      var header=await view(file,entry.local,30);
      if(header.getUint32(0,true)!==0x04034b50||header.getUint16(8,true)!==entry.method)invalid();
      var start=entry.local+30+header.getUint16(26,true)+header.getUint16(28,true);
      within(start,entry.packed,offset);
      var stream=file.slice(start,start+entry.packed).stream();
      if(entry.method===8){
        var decompress;
        try{decompress=new DecompressionStream('deflate-raw');}catch(_){invalid('Это устройство не поддерживает сжатый ZIP. Пересохраните архив без сжатия');}
        stream=stream.pipeThrough(decompress);
      }else if(entry.method!==0)invalid('Не поддерживается метод сжатия '+entry.method);
      var reader=stream.getReader(),chunks=[],total=0,crc=0xffffffff;
      try{
        while(true){var next=await reader.read();if(next.done)break;var bytes=next.value;total+=bytes.byteLength;
          if(total>limit||total>entry.size)invalid('Неверный размер файла '+entry.name);
          for(var b=0;b<bytes.length;b++)crc=(crc>>>8)^table[(crc^bytes[b])&255];
          chunks.push(bytes);if(onChunk)onChunk(bytes.byteLength);
        }
      }catch(error){await reader.cancel().catch(function(){});throw error;}finally{reader.releaseLock();}
      if(total!==entry.size||((crc^0xffffffff)>>>0)!==entry.crc)invalid('Повреждён файл '+entry.name+' (размер или CRC)');
      return new Blob(chunks);
    }
    var manifests=Array.from(entries.keys()).filter(function(name){return /(?:^|\/)manifest\.json$/i.test(name);});
    var manifestName=entries.has('manifest.json')?'manifest.json':manifests.length===1?manifests[0]:'';
    if(!manifestName)invalid(manifests.length?'В ZIP несколько бэкапов':'В ZIP нет manifest.json');
    var manifest;
    try{manifest=JSON.parse((await (await read(entries.get(manifestName),16*1024*1024)).text()).replace(/^\uFEFF/,''));}catch(error){invalid('Не удалось прочитать manifest.json: '+error.message);}
    if(!manifest||manifest.type!=='ymm-backup')invalid('Неверный формат бэкапа');
    if(manifest.tracks!=null&&!Array.isArray(manifest.tracks)||manifest.covers!=null&&!Array.isArray(manifest.covers))invalid('Неверный список файлов бэкапа');
    var prefix=manifestName.slice(0,manifestName.lastIndexOf('/')+1);
    function entry(name){name=String(name||'').replace(/\\/g,'/');return entries.get(name)||entries.get(prefix+name);}
    return {manifest:manifest,entry:entry,read:read};
  }
  async function checksum(blob){var crc=0xffffffff,reader=blob.stream().getReader();try{while(true){var chunk=await reader.read();if(chunk.done)break;for(var i=0;i<chunk.value.length;i++)crc=(crc>>>8)^table[(crc^chunk.value[i])&255];}}finally{reader.releaseLock();}return (crc^0xffffffff)>>>0;}
  async function write(entries){
    var local=[],central=[],offset=0,encoder=new TextEncoder();
    if(entries.length>=65535)invalid('Слишком много файлов для обычного ZIP');
    for(var i=0;i<entries.length;i++){
      var e=entries[i],name=encoder.encode(e.name),data=e.blob,crc=Number.isInteger(e.crc)?e.crc:await checksum(data);
      if(offset+30+name.length+data.size>=0xffffffff)invalid('Бэкап превышает 4 ГБ');
      var header=new Uint8Array(30),h=new DataView(header.buffer),directory=new Uint8Array(46),d=new DataView(directory.buffer);
      h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(6,0x800,true);h.setUint32(14,crc,true);h.setUint32(18,data.size,true);h.setUint32(22,data.size,true);h.setUint16(26,name.length,true);
      d.setUint32(0,0x02014b50,true);d.setUint16(4,20,true);d.setUint16(6,20,true);d.setUint16(8,0x800,true);d.setUint32(16,crc,true);d.setUint32(20,data.size,true);d.setUint32(24,data.size,true);d.setUint16(28,name.length,true);d.setUint32(42,offset,true);
      local.push(header,name,data);central.push(directory,name);offset+=30+name.length+data.size;
    }
    var directoryBlob=new Blob(central),end=new Uint8Array(22),v=new DataView(end.buffer);
    v.setUint32(0,0x06054b50,true);v.setUint16(8,entries.length,true);v.setUint16(10,entries.length,true);v.setUint32(12,directoryBlob.size,true);v.setUint32(16,offset,true);
    return new Blob(local.concat([directoryBlob,end]),{type:'application/zip'});
  }
  window.ymmDeviceBackup={open:open,write:write};
})();
