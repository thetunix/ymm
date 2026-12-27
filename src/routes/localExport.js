'use strict';
// A separate *local-only* Windows export endpoint. Never fall back to playback,
// library mirrors, shared replacements or a Yandex download handler.
const fs=require('node:fs/promises'),path=require('node:path');
const {pipeline}=require('node:stream/promises');
const {db}=require('../store'),cfg=require('../config'),{send}=require('../http');
function mine(row,s){return !!(s?.login&&s.login!=='seed'&&row?.addedBy===s.login);}
async function localFile(dir,file){
  if(typeof file!=='string'||path.basename(file)!==file||/[\\/:\0]/.test(file))throw Error('Missing local file');
  const root=await fs.realpath(dir),absolute=await fs.realpath(path.join(root,file));
  if(path.dirname(absolute)!==root)throw Error('Invalid local file');
  return absolute;
}
async function handle(ctx){
  const m=/^\/api\/local-export\/([a-z0-9_-]{1,80})$/i.exec(ctx.p);
  if(!m)return false;
  const {req,res,s}=ctx,id=m[1],row=Object.hasOwn(db.replacements,id)?db.replacements[id]:null;
  if(process.env.YMM_RUST_DESKTOP!=='1'||!['HEAD','GET'].includes(req.method)||!mine(row,s)){send(res,404,{ok:false});return true;}
  let handle;
  try {
    const ext=path.extname(row.file||'').slice(1).toLowerCase();
    if(!['mp3','m4a','aac','wav','flac','ogg','opus','webm'].includes(ext))throw Error();
    handle=await fs.open(await localFile(cfg.AUDIO_DIR,row.file),'r');
    const st=await handle.stat();if(!st.isFile()||!st.size||st.size>cfg.MAX_UPLOAD)throw Error();
    res.writeHead(200,{'Content-Type':'application/octet-stream','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Length':st.size,'X-YMM-Local-Format':ext});
    if(req.method==='HEAD'){res.end();}else{await pipeline(handle.createReadStream({autoClose:false}),res);}
  } catch(e){if(!res.headersSent)send(res,404,{ok:false});else if(!res.destroyed)res.destroy();}
  finally{if(handle)await handle.close().catch(()=>{});}
  return true;
}
module.exports={handle,mine,localFile};
