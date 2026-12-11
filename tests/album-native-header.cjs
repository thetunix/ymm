const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const sent=[],listeners={},classes=new Set();let collapsed=false,album=true,full=false,blocked=false,more='',searched=0,backs=0;
const doc={readyState:'complete',body:{classList:{contains:n=>n==='full-open'&&full}},documentElement:{classList:{contains:n=>classes.has(n),toggle(n,on){on?classes.add(n):classes.delete(n);}}},
 getElementById:id=>['mobile-dock','bar'].includes(id)?{}:null,
 querySelector:q=>q==='.album-page[data-album-id]'&&album?{querySelector:()=>({getBoundingClientRect:()=>({bottom:collapsed?20:300})})}:q.includes('#sheet.on')&&blocked?{}:null,addEventListener(){}};
const bridge={albumHeader:true,nativeGlass:false,chrome:s=>sent.push(s)};
const c={window:{ymmIOS:bridge,innerWidth:390,_albumPageMeta:{id:'12',title:'Альбом'},addEventListener:(n,f)=>listeners[n]=f},document:doc,history:{length:2,back(){backs++;}},MutationObserver:class{observe(){}},requestAnimationFrame:f=>f(),getSetting:()=>0,searchCurrentAlbum:()=>searched++,openAlbumSheet:id=>more=id,go(){}};
vm.runInNewContext(fs.readFileSync('public/js/native-chrome.js','utf8'),c);
assert(sent.at(-1).albumHeader.visible);assert(!sent.at(-1).visible,'header works with glass disabled');assert.equal(sent.at(-1).albumHeader.title,'');
collapsed=true;listeners['ymm-album-changed']();assert.equal(sent.at(-1).albumHeader.title,'Альбом');
listeners['ymm-native-action']({detail:'albumSearch'});listeners['ymm-native-action']({detail:'albumMore'});listeners['ymm-native-action']({detail:'albumBack'});assert.equal(searched,1);assert.equal(more,'12');assert.equal(backs,1);
full=true;listeners['ymm-album-changed']();assert(!sent.at(-1).albumHeader.visible,'full player hides album header');
full=false;album=false;listeners['ymm-album-changed']();assert(!classes.has('native-album-header'));assert(!sent.at(-1).albumHeader.visible,'leaving album restores original chrome');
console.log('PASS: UIKit album header state, collapsed title, glass-off mode, actions and navigation cleanup');
