"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const shared=require("../public/js/shared-library");
test("shared catalog safely merges uploads, audio and names",()=>{
 const c=shared.parse({tracks:{"123":{enabled:true},"456":{enabled:false},"u100":{title:"New"},"../bad":{}},uploads:{u100:{title:"New",artistName:"Artist",artists:[{id:"42",name:"Artist"}]}},renames:{"123":"New title"},covers:{u100:".jpg"}});
 assert.equal(c.tracks.size,3);
 assert.equal(c.tracks.get("456").enabled,false);
 assert.equal(c.uploads.get("u100").cover,"https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/refs/heads/main/covers/u100.jpg");
 const data=shared.decorate({ok:true,tracks:[{id:"123",title:"Old",durationMs:10}]},'/api/searchall?q=artist',c);
 assert.equal(data.tracks[0].title,"New title");
 assert.equal(data.tracks[0].sharedReplacement,true);
 assert.equal(data.tracks[1].id,"u100");
 assert.equal(shared.decorate({ok:false},'/api/track?id=u100',c).track.id,"u100");
 assert.equal(shared.decorate({ok:true,items:[]},'/api/artist/tracks?id=42&page=0',c).items.length,1);
});

test("replacement cards resolve catalog metadata by ID and survive failed lookups", async()=>{
 const fs=require("node:fs"),vm=require("node:vm");
 const source=fs.readFileSync(require.resolve("../public/js/app.js"),"utf8");
 const requests=[];
 const context=vm.createContext({jget:async path=>{
   const ids=new URL(path,"http://localhost").searchParams.get("ids").split(",");
   requests.push(ids);
   if(ids.includes("51"))throw Error("offline");
   return {items:[
     {id:"2",title:"Original single",artist:"Artist",cover:"/single.png",albumId:"12",available:true},
     {id:"1",title:"Original song",artist:"Artist and guest",cover:"/cover.png",albumId:"15",durationMs:1200,available:false}
   ]};
 }});
 vm.runInContext(source.slice(source.indexOf("async function loadReplacementMetadata("),source.indexOf("async function showMyTracks(")),context);
 const tracks=Object.fromEntries(Array.from({length:51},(_,index)=>[String(index+1),{title:"Broken file tag",enabled:index!==1}]));
 const c=shared.parse({tracks,renames:{"2":"Custom title"},covers:{"2":".png"}});
 const rows=shared.decorate({items:[]},"/api/mytracks",c).items;
 const result=await context.loadReplacementMetadata(rows,()=>true);
 assert.deepEqual(requests.map(ids=>ids.length),[50,1]);
 assert.equal(result[0].title,"Original song");
 assert.equal(result[0].cover,"/cover.png");
 assert.equal(result[0].albumId,"15");
 assert.equal(result[0].artist,"Artist and guest");
 assert.equal(result[0].durationMs,1200);
 assert.equal(result[0].available,true);
 assert.equal(result[1].title,"Custom title");
 assert.match(result[1].cover,/covers\/2\.png$/);
 assert.equal(result[1].replacementEnabled,false);
 assert.equal(result[50].title,"Трек #51");
 assert.equal(result[50].available,true);
});
