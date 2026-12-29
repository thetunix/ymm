'use strict';
// Synthetic loopback server for the installer URI smoke. Replaces only the
// disposable installation's local backend, not the native executable/bridge.
const http=require('node:http'),path=require('node:path'),fs=require('node:fs');
const {YMM_SHARE_QA_DIR:dir,YMM_SHARE_QA_NONCE:key,YMM_READY_FILE:ready}=process.env;
if(!dir||!path.isAbsolute(dir)||!key||!ready||!process.env.YMM_PARENT_PID)throw Error('Missing isolated test settings');
let seq=0;
const probe=String.raw`
(async()=>{
 let state=await (await fetch('/control')).json(),phase=state.phase,last=null;
 const post=(type,link)=>fetch('/event',{method:'POST',headers:{'x-probe':KEY},body:JSON.stringify({type,link})});
 await post('ready');
 window.ymmDesktop.onDeepLink(link=>{last=link;post('received',link)});
 setInterval(async()=>{
   const next=await (await fetch('/control')).json();
   if(next.phase===phase)return;
   if(next.phase===3){
     phase=3;
     // The parent smoke harness has confirmed the exact native HWND is
     // minimized and not foreground before releasing phase 3.
     const began=Date.now(),focusedBefore=document.hasFocus();
     await new Promise(resolve=>setTimeout(resolve,7500));
     let invalidRejected=false;
     try{await window.ymmDesktop.copyShareLink('https://evil.example/');}catch(_){invalidRejected=true;}
     const url='https://thetunix.github.io/ymm/t/?id=91340238';
     const result=await window.ymmDesktop.copyShareLink(url);
     await post('clipboard',{url,result,invalidRejected,focusedBefore,focused:document.hasFocus(),elapsed:Date.now()-began});
     return;
   }
   if(next.phase===2&&last){
     // Await the real Tauri command before reload rather than relying on a delay.
     await window.__TAURI__.core.invoke('desktop',{action:'ymm-deep-link-consumed',payload:last.trackId});
   }
   location.reload();
 },250);
})();
`;
const server=http.createServer(async(req,res)=>{
 try{
 if(req.headers.host!=='127.0.0.1:18770')return res.writeHead(403).end();
 res.setHeader('cache-control','no-store');
 if(req.url==='/event'&&req.method==='POST'&&req.headers['x-probe']===key){
   let body='';for await(const chunk of req){body+=chunk;if(body.length>2000)return res.writeHead(413).end()}
   const event=JSON.parse(body),file=path.join(dir,'event-'+(++seq));
   fs.writeFileSync(file+'.tmp',JSON.stringify(event));fs.renameSync(file+'.tmp',file+'.json');return res.end('ok');
 }
 if(req.url==='/control'){res.setHeader('content-type','application/json');return res.end(fs.readFileSync(path.join(dir,'control.json')))}
 if(req.url==='/probe.js'){res.setHeader('content-type','text/javascript');return res.end('const KEY='+JSON.stringify(key)+';\n'+probe)}
 if(req.url==='/'){res.setHeader('content-type','text/html');res.setHeader('content-security-policy',"default-src 'self'; connect-src 'self' ipc: http://ipc.localhost https://ipc.localhost; style-src 'self' 'unsafe-inline'");return res.end('<!doctype html><html><head><meta charset="utf-8"><title>YMM URI smoke</title></head><body><main>Synthetic URI smoke fixture</main><script src="/probe.js"></script></body></html>')}
 res.writeHead(404).end();
 }catch(e){if(!res.headersSent)res.writeHead(500);res.end();}
});
server.listen(18770,'127.0.0.1',()=>fs.writeFileSync(ready,'ready',{flag:'wx'}));
setInterval(()=>{try{process.kill(Number(process.env.YMM_PARENT_PID),0)}catch{process.exit(0)}},1500).unref();
