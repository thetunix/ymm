'use strict';
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const root=path.resolve(__dirname,'..'),runtime=path.join(root,'src-tauri/runtime');
function run(cmd,args){
  const r=cp.spawnSync(cmd,args,{cwd:root,stdio:'inherit'});
  if(r.error||r.status!==0)throw r.error||Error(cmd+' exited '+r.status);
}
if(process.platform!=='win32')throw Error('Windows is required for the Windows runtime');
// The Rust runtime contains only the Node executable and built-in-module server.
// Do not run npm ci here: it prunes the developer's Electron/devDependencies.
fs.rmSync(runtime,{recursive:true,force:true});
fs.mkdirSync(runtime,{recursive:true});
fs.copyFileSync(process.execPath,path.join(runtime,'node.exe'));
for(const name of ['src','public','icons.json','scripts','package.json'])fs.cpSync(path.join(root,name),path.join(runtime,name),{recursive:true});
run('python',['scripts/tauri-icon.py']);
