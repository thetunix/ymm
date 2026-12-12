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
