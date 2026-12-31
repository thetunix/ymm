(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(typeof window!=='undefined')window.ymmLocalExportTags=api;
})(typeof globalThis==='undefined'?this:globalThis,function(){
  'use strict';
  // Only metadata is inspected. Audio bytes are passed through as a Blob slice,
  // never decoded, re-encoded, fetched, or written back to the original file.
  const MAX_TAG=16*1024*1024;
  const MAX_TEXT=512;
  function text(value){
    if(typeof value!=='string')return '';
    if(value.length>MAX_TEXT*8)return '';
    const clean=value.trim();if(!clean||/[\u0000-\u001f\u007f]/.test(clean))return '';
    const chars=Array.from(clean);
    if(chars.some(ch=>ch.length===1&&/[\ud800-\udfff]/.test(ch)))return '';
    return chars.slice(0,MAX_TEXT).join('');
  }
  function positive(v){
    if(typeof v==='string'&&!/^[1-9][0-9]{0,4}$/.test(v))return 0;
    if(typeof v!=='number'&&typeof v!=='string')return 0;
    const n=Number(v);return Number.isSafeInteger(n)&&n>=1&&n<=99999?n:0;
  }
  function position(n,total){n=positive(n);total=positive(total);return n?String(n)+(total>=n?'/'+total:''):'';}
  function metadata(t){
    const artist=text(t?.artist)||(Array.isArray(t?.artistList)?text(t.artistList.slice(0,30).map(a=>text(a?.name)).filter(Boolean).join(', ')):'');
    const year=/^\d{4}$/.test(text(t?.year))?text(t.year):/^\d{4}/.test(text(t?.releaseDate))?text(t.releaseDate).slice(0,4):'';
    const fields=new Map([['TIT2',text(t?.title)],['TPE1',artist],['TALB',text(typeof t?.album==='string'?t.album:t?.album?.title)],['TRCK',position(t?.trackNumber,t?.trackTotal)],['TPOS',position(t?.discNumber,t?.discTotal)],['YEAR',year],['TCON',text(typeof t?.genre==='string'?t.genre:Array.isArray(t?.genre)?text(t.genre[0]):'')]]);
    for(const [id,value] of fields)if(!value)fields.delete(id);
    return fields;
  }
  function frameIdFor(key,version){return key==='YEAR'?(version===4?'TDRC':'TYER'):key;}
  function fieldKey(id,fields){if(fields.has(id))return id;if((id==='TYER'||id==='TDRC')&&fields.has('YEAR'))return 'YEAR';return null;}
  function coverFrame(cover,version){
    if(!cover||!(cover.bytes instanceof Uint8Array)||!cover.bytes.length||cover.bytes.length>8*1024*1024)return null;
    const mime=/^image\/(?:jpeg|png|gif|webp|bmp)$/.test(String(cover.mime||''))?String(cover.mime):'';
    if(!mime)return null;
    const mimeBytes=new TextEncoder().encode(mime);
    const payload=new Uint8Array(1+mimeBytes.length+1+1+1+cover.bytes.length);
    payload[0]=0;payload.set(mimeBytes,1);payload[1+mimeBytes.length]=0;payload[2+mimeBytes.length]=3;payload[3+mimeBytes.length]=0;payload.set(cover.bytes,4+mimeBytes.length);
    const out=new Uint8Array(10+payload.length);out.set([65,80,73,67],0); // "APIC"
    if(version===4)putSynch(out,4,payload.length);else new DataView(out.buffer).setUint32(4,payload.length,false);
    out.set(payload,10);return out;
  }
  function synch(bytes,at){
    let value=0;for(let i=0;i<4;i++){const b=bytes[at+i];if(b===undefined||(b&0x80)!==0)return -1;value=value*128+b;}return value;
  }
  function putSynch(bytes,at,value){for(let i=3;i>=0;i--){bytes[at+i]=value&127;value=Math.floor(value/128);}}
  function frameSize(bytes,at,version){return version===4?synch(bytes,at):new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(at,false);}
  function frameId(bytes,at){return String.fromCharCode(bytes[at],bytes[at+1],bytes[at+2],bytes[at+3]);}
  function equal(a,b){if(a.length!==b.length)return false;for(let i=0;i<a.length;i++)if(a[i]!==b[i])return false;return true;}
  function makeTextFrame(id,value,version){
    let payload;
    if(version===4){const encoded=new TextEncoder().encode(value);payload=new Uint8Array(encoded.length+1);payload[0]=3;payload.set(encoded,1);}
    else{
      // ID3v2.3 accepts UTF-16 with BOM (encoding 1), including Cyrillic and
      // surrogate pairs. UTF-8 is reserved for v2.4 only.
      payload=new Uint8Array(3+value.length*2);payload.set([1,0xff,0xfe]);
      for(let i=0;i<value.length;i++){const c=value.charCodeAt(i);payload[3+i*2]=c&255;payload[4+i*2]=c>>>8;}
    }
    const out=new Uint8Array(10+payload.length);for(let i=0;i<4;i++)out[i]=id.charCodeAt(i);
    if(version===4)putSynch(out,4,payload.length);else new DataView(out.buffer).setUint32(4,payload.length,false);
    out.set(payload,10);return out;
  }
  async function apply(blob,ext,track,cover){
    const unchanged=()=>({blob,tagged:false});
    try{
      if(ext!=='mp3'||!(blob instanceof Blob)||blob.size<4)return unchanged();
      const fields=metadata(track);if(!fields.size&&!cover)return unchanged();
      const header=new Uint8Array(await blob.slice(0,10).arrayBuffer());
      const tagged=header[0]===0x49&&header[1]===0x44&&header[2]===0x33;
      let version=3,offset=0,body=null;
      if(tagged){
        if(header.length!==10||(header[3]!==3&&header[3]!==4)||header[4]!==0||header[5]!==0)return unchanged();
        version=header[3];const size=synch(header,6);
        // Unsupported whole-tag unsynchronisation, extended headers and
        // footers are never rebuilt: preserving them requires more parsing.
        if(size<0||size>MAX_TAG||10+size>=blob.size)return unchanged();
        offset=10+size;body=new Uint8Array(await blob.slice(10,offset).arrayBuffer());
      }
      const picture=coverFrame(cover,version);if(!fields.size&&!picture)return unchanged();
      const frames=[],seen=new Set();let padding=null,changed=!tagged,count=0,apicSeen=false;
      if(body){
        for(let at=0;at<body.length;){
          if(++count>16384)return unchanged();
          if(body[at]===0){padding=body.subarray(at);if(padding.some(v=>v!==0))return unchanged();break;}
          if(at+10>body.length)return unchanged();
          const id=frameId(body,at);if(!/^[A-Z0-9]{4}$/.test(id))return unchanged();
          const size=frameSize(body,at+4,version),status=body[at+8],format=body[at+9];
          if(size<=0||size>body.length-at-10)return unchanged();
          if(version===3?((status&0x1f)||(format&0x1f)):((status&0x8f)||(format&0xb0)))return unchanged();
          const old=body.subarray(at,at+10+size);at+=old.length;
          if(id==='APIC'&&picture){
            if(status||format)return unchanged();
            if(apicSeen){changed=true;continue;}
            apicSeen=true;if(equal(old,picture))frames.push(old);else{frames.push(picture);changed=true;}
            continue;
          }
          const key=fieldKey(id,fields);
          if(!key){frames.push(old);continue;}
          // Tagged target fields with encryption, compression, group/status
          // flags or per-frame unsync are unsupported. Fail open rather than
          // modifying them or discarding data we cannot safely interpret.
          if(status||format)return unchanged();
          if(seen.has(key)){changed=true;continue;}
          seen.add(key);
          const replacement=makeTextFrame(frameIdFor(key,version),fields.get(key),version);
          if(equal(old,replacement))frames.push(old);else{frames.push(replacement);changed=true;}
        }
      }
      for(const [key,value] of fields)if(!seen.has(key)){frames.push(makeTextFrame(frameIdFor(key,version),value,version));changed=true;}
      if(picture&&!apicSeen){frames.push(picture);changed=true;}
      if(!changed)return unchanged();
      if(padding)frames.push(padding);
      const size=frames.reduce((n,f)=>n+f.length,0);if(size>MAX_TAG)return unchanged();
      const outHeader=new Uint8Array([0x49,0x44,0x33,version,0,0,0,0,0,0]);putSynch(outHeader,6,size);
      const output=new Blob([outHeader,...frames,blob.slice(offset)],{type:blob.type||'audio/mpeg'});
      return {blob:output,tagged:true};
    }catch(_){return unchanged();}
  }
  return {apply};
});
