'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const {apply}=require('../public/js/local-export-tags.js');
// Deliberately synthetic byte payload; no audio recording is read or played.
const payload=Buffer.from([0xff,0xfb,0x90,0x64,0,1,2,3,4,0xff,0xe3,0x44,0x12,0xff]);
const blob=(...parts)=>new Blob(parts,{type:'audio/mpeg'});
const bytes=async b=>Buffer.from(await b.arrayBuffer());
const synch=n=>Buffer.from([(n>>>21)&127,(n>>>14)&127,(n>>>7)&127,n&127]);
const unsynch=b=>b.reduce((n,x)=>n*128+x,0);
function frame(version,id,data,status=0,format=0){const size=version===4?synch(data.length):Buffer.from([(data.length>>>24)&255,(data.length>>>16)&255,(data.length>>>8)&255,data.length&255]);return Buffer.concat([Buffer.from(id),size,Buffer.from([status,format]),data]);}
function tag(version,frames,flags=0,padding=Buffer.alloc(0)){const body=Buffer.concat([...frames,padding]);return Buffer.concat([Buffer.from([0x49,0x44,0x33,version,0,flags]),synch(body.length),body]);}
function parse(b){const version=b[3],end=10+unsynch(b.subarray(6,10));const frames=new Map();for(let at=10;at<end&&b[at]!==0;){const id=b.subarray(at,at+4).toString('ascii');const size=version===4?unsynch(b.subarray(at+4,at+8)):b.readUInt32BE(at+4);frames.set(id,{raw:b.subarray(at,at+10+size),data:b.subarray(at+10,at+10+size)});at+=10+size;}return {version,frames,audio:b.subarray(end)};}
function readText(f){return f.data[0]===3?f.data.subarray(1).toString('utf8'):f.data[0]===1?f.data.subarray(3).toString('utf16le'):f.data.subarray(1).toString('latin1');}
const text=(version,id,value)=>frame(version,id,version===4?Buffer.concat([Buffer.from([3]),Buffer.from(value,'utf8')]):Buffer.concat([Buffer.from([1,0xff,0xfe]),Buffer.from(value,'utf16le')]));
const track={title:'Проверка 😀',artist:'Исполнитель',album:'Альбом',trackNumber:2,trackTotal:9,discNumber:'1',discTotal:'2'};
test('new MP3 tag is v2.3 UTF-16, payload remains byte-identical',async()=>{
 const input=blob(payload),out=await apply(input,'mp3',track);assert(out.tagged);assert.notEqual(out.blob,input);
 const result=parse(await bytes(out.blob));assert.equal(result.version,3);assert.equal(readText(result.frames.get('TIT2')),track.title);assert.equal(readText(result.frames.get('TPE1')),track.artist);assert.equal(readText(result.frames.get('TALB')),track.album);assert.equal(readText(result.frames.get('TRCK')),'2/9');assert.equal(readText(result.frames.get('TPOS')),'1/2');assert.deepEqual(result.audio,payload);assert.deepEqual(await bytes(input),payload);
 const repeated=await apply(out.blob,'mp3',track);assert.equal(repeated.tagged,false);assert.equal(repeated.blob,out.blob);
});
for(const version of [3,4])test(`preserve v2.${version} APIC and unknown frames, missing fields, audio and padding`,async()=>{
 const cover=frame(version,'APIC',Buffer.from([0,105,109,97,103,101,0,3,0,0xff,0xd8,0xff,0xd9]));const unknown=frame(version,'PRIV',Buffer.from([0x31,0,0xfe,0xff,0x81]));
 const artist=text(version,'TPE1','Old artist');const album=text(version,'TALB','Old album');const disc=text(version,'TPOS','3/4');
 const input=blob(tag(version,[text(version,'TIT2','Old title'),cover,unknown,artist,album,disc],0,Buffer.alloc(17)),payload);const before=await bytes(input);
 const out=await apply(input,'mp3',{title:'Новый заголовок',trackNumber:7,trackTotal:2,discNumber:0});assert(out.tagged);const result=parse(await bytes(out.blob));assert.equal(result.version,version);assert.equal(readText(result.frames.get('TIT2')),'Новый заголовок');assert.equal(readText(result.frames.get('TRCK')),'7');assert.deepEqual(result.frames.get('APIC').raw,cover);assert.deepEqual(result.frames.get('PRIV').raw,unknown);assert.deepEqual(result.frames.get('TPE1').raw,artist);assert.deepEqual(result.frames.get('TALB').raw,album);assert.deepEqual(result.frames.get('TPOS').raw,disc);assert.deepEqual(result.audio,payload);assert.deepEqual(await bytes(input),before);
});
test('foreign formats, absent or invalid metadata and unsupported tags return original Blob unchanged',async()=>{
 const cases=[
  [blob(payload),'m4a',track],[blob(payload),'wav',track],[blob(payload),'flac',track],[blob(payload),'mp3',{}],[blob(payload),'mp3',{title:'\0bad',trackNumber:'0',discNumber:1.5}],[blob(Buffer.from('ID3')),'mp3',track],
  [blob(tag(3,[text(3,'TIT2','old')],0x40),payload),'mp3',track], // extended header
  [blob(tag(4,[text(4,'TIT2','old')],0x80),payload),'mp3',track], // whole-tag unsync
  [blob(tag(4,[text(4,'TIT2','old')],0x10),payload),'mp3',track], // footer
  [blob(tag(2,[]),payload),'mp3',track], // unknown ID3 version
  [blob(Buffer.from([0x49,0x44,0x33,3,0,0,0x80,0,0,0]),payload),'mp3',track], // invalid synchsafe tag size
  [blob(Buffer.from([0x49,0x44,0x33,3,0,0,0x7f,0x7f,0x7f,0x7f]),payload),'mp3',track], // unsafe size
  [blob(tag(3,[Buffer.from('TIT2\0\0\0\u007f\0\0x','latin1')]),payload),'mp3',track], // truncated frame
  [blob(tag(4,[frame(4,'TIT2',Buffer.from([3,1]),0,0x02)]),payload),'mp3',track], // per-frame unsync target
  [blob(tag(3,[Buffer.from([0,1,2])]),payload),'mp3',track], // invalid padding
  [blob(tag(3,[frame(3,'TIT2',Buffer.alloc(0))]),payload),'mp3',track] // invalid frame size
 ];
 for(const [input,extension,meta] of cases){const out=await apply(input,extension,meta);assert.equal(out.tagged,false);assert.equal(out.blob,input);}
});
test('audio position omitted unless explicit positive normalized track/disc numbers exist',async()=>{
 const input=blob(tag(4,[text(4,'TRCK','4/8'),text(4,'TPOS','2/2')]),payload);const out=await apply(input,'mp3',{title:'Only title',index:9,trackPosition:{index:1,volume:5},trackNumber:'-1',discNumber:'1.2'});const parsed=parse(await bytes(out.blob));assert.equal(readText(parsed.frames.get('TRCK')),'4/8');assert.equal(readText(parsed.frames.get('TPOS')),'2/2');assert.deepEqual(parsed.audio,payload);
});
