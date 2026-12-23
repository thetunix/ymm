'use strict';
// Disposable loopback fixture for the native renderer test. Never bundled in the product.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {YMM_QA_PUBLIC:pub,YMM_QA_DIR:dir,YMM_QA_PAGE:probe,YMM_QA_NONCE:key,YMM_READY_FILE:ready}=process.env;
if(![pub,dir,probe].every(p=>p&&path.isAbsolute(p))||!key||!ready)throw Error('Missing isolated test paths');
const rows=Array.from({length:48},(_,i)=>({id:String(i+1),title:'Тестовый трек '+(i+1),artist:'Исполнитель',artistId:'77',albumId:'88',cover:'/img/vibe-cover.png',durationMs:160000}));
const artist={id:'77',name:'Тестовый исполнитель',cover:'/img/vibe-cover.png'},album={id:'88',title:'Тестовый альбом',cover:artist.cover,artistId:'77',artist:artist.name},playlist={id:'12:4',uid:'12',kind:'4',title:'Тестовый плейлист',cover:artist.cover,trackCount:rows.length};
const fixture={'/api/me':{me:{uid:'12',name:'Проверка интерфейса'},stats:{}},'/api/library':{items:rows,total:rows.length,hasMore:false},'/api/playlists':{items:[playlist],hasMore:false},'/api/playlist':{items:rows,total:rows.length,hasMore:false},'/api/album':{album,items:rows},'/api/artist':{info:{artist,popularTracks:rows.slice(0,5),albums:[album]}},'/api/artist/familiar':{collection:[],wave:[]},'/api/search/landing':{blocks:[{type:'more-new',title:'Альбомы',items:[{...album,entityType:'album'}]}]}};
const mime={'.png':'image/png','.css':'text/css','.js':'text/javascript','.json':'application/json','.html':'text/html','.svg':'image/svg+xml','.woff2':'font/woff2','.jpg':'image/jpeg','.webp':'image/webp','.mp3':'audio/mpeg'};
let event=0;
const server=http.createServer(async(req,res)=>{try{
 const origin='http://127.0.0.1:18770';if(req.headers.host!=='127.0.0.1:18770'||(req.headers.origin&&req.headers.origin!==origin))return res.writeHead(403).end();
 const p=decodeURIComponent(new URL(req.url,origin).pathname);
 function send(type,value){res.setHeader('content-type',type);res.setHeader('cache-control','no-store');res.end(value)}
 const file=(f)=>{if(!fs.existsSync(f)||!fs.statSync(f).isFile())return res.writeHead(404).end();send(mime[path.extname(f)]||'application/octet-stream',fs.readFileSync(f));};
 if(p==='/'||p==='/index.html'){
  // Keep the mock renderer local. The IPC aliases belong to WebView2/Tauri, not external hosts.
  res.setHeader('content-security-policy',"connect-src 'self' ipc: http://ipc.localhost https://ipc.localhost; img-src 'self' data: blob:; media-src 'self' blob: data:; font-src 'self' data:; frame-src 'none'; form-action 'none'");
  const h=fs.readFileSync(path.join(pub,'app.html'),'utf8');return send('text/html; charset=utf-8',h.replace('</body>','<script src="/_qa/probe.js"></script></body>'))}
 if(p==='/_qa/probe.js')return send('text/javascript; charset=utf-8','const QA_NONCE='+JSON.stringify(key)+';\n'+fs.readFileSync(probe,'utf8'));
 if(p.startsWith('/_qa/')){
  if(req.headers['x-ymm-test']!==key)return res.writeHead(403).end();
  if(p==='/_qa/control'&&req.method==='GET'){let c={};try{c=JSON.parse(fs.readFileSync(path.join(dir,'control.json'),'utf8'))}catch{}return send('application/json',JSON.stringify(c));}
  if(p==='/_qa/event'&&req.method==='POST'){let b='';for await(const chunk of req){b+=chunk;if(b.length>40000)return res.writeHead(413).end();}const v=JSON.parse(b);const id=++event,base=path.join(dir,'event-'+id);fs.writeFileSync(base+'.tmp',JSON.stringify(v));fs.renameSync(base+'.tmp',base+'.json');return send('application/json',JSON.stringify({id}));}
  return res.writeHead(404).end();
 }
 if(p==='/api/img')return file(path.join(pub,'img/vibe-cover.png'));
 if(p==='/api/vibe-shader')return file(path.join(pub,'js/vibe-shader.json'));
 if(p.startsWith('/api/'))return send('application/json; charset=utf-8',JSON.stringify({ok:true,...(fixture[p]||{ids:[],items:[],blocks:[]})}));
 const f=path.resolve(pub,'.'+p);if(!f.startsWith(path.resolve(pub)+path.sep))return res.writeHead(403).end();return file(f);
}catch{if(!res.headersSent)res.writeHead(500);res.end();}});
server.on('error',e=>{console.error(e.message);process.exit(1)});
server.listen(18770,'127.0.0.1',()=>fs.writeFileSync(ready,'ready',{flag:'wx'}));
setInterval(()=>{try{process.kill(Number(process.env.YMM_PARENT_PID),0)}catch{process.exit(0)}},1500).unref();
