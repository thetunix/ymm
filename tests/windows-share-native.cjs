'use strict';
// Run ONLY in the disposable GitHub-hosted Windows installer smoke job.
// Uses the installed binary and registered URI scheme, with a temporary local
// account-free renderer fixture and no media/network requests.
const fs=require('node:fs'),path=require('node:path'),net=require('node:net');
const {spawnSync}=require('node:child_process'),assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const [exeArg,outArg]=process.argv.slice(2);
const norm=p=>path.resolve(p).toLowerCase();
if(process.platform!=='win32'||process.env.GITHUB_ACTIONS!=='true'||process.env.RUNNER_ENVIRONMENT!=='github-hosted'||!exeArg||!outArg||!process.env.RUNNER_TEMP)
  throw Error('Run only in disposable GitHub-hosted Windows installer CI');
const root=fs.realpathSync(process.env.RUNNER_TEMP),exe=fs.realpathSync(exeArg),out=path.resolve(outArg);
const under=p=>norm(p).startsWith(norm(root)+path.sep);
assert.ok(under(exe)&&under(out)&&!fs.existsSync(out),'Installer and new results directory must be under RUNNER_TEMP');
assert.equal(path.basename(exe).toLowerCase(),'ymm-rust.exe');
const launchScript=path.join(path.dirname(exe),'runtime','scripts','tauri-server.cjs');
assert.ok(fs.existsSync(launchScript)&&under(fs.realpathSync(launchScript)));
const prior=fs.readFileSync(launchScript);
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const ps=(cmd,env={})=>{
  const p=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',cmd],{env:{...process.env,...env},windowsHide:true,encoding:'utf8',timeout:20000});
  if(p.error||p.status!==0)throw Error(String(p.stderr||p.error||p.status));return p.stdout.trim();
};
const command=ps("(Get-Item -LiteralPath 'Registry::HKEY_CLASSES_ROOT\\ymm\\shell\\open\\command').GetValue('')");
assert.ok(command.toLowerCase().includes(exe.toLowerCase())&&/%1/.test(command),'Installed URI registration must point to the exact installer executable and forward the URI: '+command);
assert.equal(ps("if (Get-Process 'ymm-rust' -ErrorAction SilentlyContinue) { 'busy' } else { 'free' }"),'free','No existing YMM may be running');
const bind=()=>new Promise((yes,no)=>{const s=net.createServer();s.once('error',no);s.listen(18770,'127.0.0.1',()=>s.close(yes));});
const config=(dir,key)=>({YMM_ISOLATED_PROFILE_DIR:path.join(out,'profile'),YMM_DATA_DIR:path.join(out,'profile','data'),YMM_SHARE_QA_DIR:dir,YMM_SHARE_QA_NONCE:key});
async function run(){
 await bind();fs.mkdirSync(out,{recursive:true});
 const qa=path.join(out,'control');fs.mkdirSync(qa);const key=randomUUID();
 const env=config(qa,key);let phase=0,appPid=0,events=0;
 const ctrl=()=>fs.writeFileSync(path.join(qa,'control.json'),JSON.stringify({phase}));

 function send(uri){
   ps('$ErrorActionPreference="Stop"; Start-Process -FilePath $env:YMM_TEST_URI',{...env,YMM_TEST_URI:uri});
 }
 async function event(){
   const f=path.join(qa,'event-'+(++events)+'.json');
   for(let i=0;i<600;i++){
     if(fs.existsSync(f))return JSON.parse(fs.readFileSync(f,'utf8'));
     await pause(100);
   }
   throw Error('Missing native renderer event '+events+'; see isolated startup.log under '+out);
 }
 async function expect(type,trackId,albumId){
   const e=await event();assert.equal(e.type,type);
   if(type==='received')assert.deepEqual(e.link,{trackId,albumId});
   console.log(type,trackId||'',albumId||'');
 }
 const fixture=fs.readFileSync(path.join(__dirname,'windows-share-fixture.cjs'));
 try{
   ctrl();fs.writeFileSync(launchScript,fixture);
   send('ymm://track/123?album=456');
   await expect('ready');await expect('received','123','456');
   appPid=Number(ps("(Get-Process 'ymm-rust' -ErrorAction Stop | Where-Object Path -eq $env:YMM_QA_EXE | Select-Object -First 1).Id",{YMM_QA_EXE:exe}));assert.ok(appPid>0);
   send('ymm://track/u1789457498633213');
   await expect('received','u1789457498633213','');
   // The renderer reload simulates switching from login to a ready consumer.
   // Native pending delivery must survive a new WebView document.
   phase=1;ctrl();await expect('ready');await expect('received','u1789457498633213','');
   // Acknowledge in the actual native bridge then reattach: no stale delivery.
   phase=2;ctrl();await expect('ready');
   await pause(1700);assert.ok(!fs.existsSync(path.join(qa,'event-'+(events+1)+'.json')),'Consumed link unexpectedly replayed');
   send('ymm://track/not-a-track');
   await pause(1300);assert.ok(!fs.existsSync(path.join(qa,'event-'+(events+1)+'.json')),'Malformed link delivered');
   send('ymm://track/987');
   await expect('received','987','');
   const lastPid=Number(ps("(Get-Process 'ymm-rust' -ErrorAction Stop | Where-Object Path -eq $env:YMM_QA_EXE | Select-Object -First 1).Id",{YMM_QA_EXE:exe}));
   assert.equal(lastPid,appPid,'Warm link should be delivered to existing native application');
   phase=3;ctrl();
   const copy=await event();assert.equal(copy.type,'clipboard');
   assert.equal(copy.link.invalidRejected,true);assert.equal(copy.link.result?.ok,true);
   const shape=ps("Add-Type -Name Window -Namespace QACopy -MemberDefinition '[DllImport(\"user32.dll\")] public static extern bool IsIconic(IntPtr hWnd);'; $w=(Get-Process -Id ([int]$env:YMM_PID)).MainWindowHandle; [QACopy.Window]::IsIconic($w)",{YMM_PID:String(appPid)});
   assert.equal(shape.toLowerCase(),'true','Actual WebView window must be minimized');
   assert.equal(ps("Get-Clipboard -Raw"),copy.link.url,'Actual Windows clipboard after delayed native write while minimized');

   fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({ok:true,platform:'Windows NSIS',test:'real registered Windows URI -> installed Tauri binary -> actual WebView2 bridge',fixture:'disposable synthetic document; no account or playback',cold:true,warm:true,custom:true,replay:true,ack:true,malformedRejected:true,backgroundClipboard:true,executable:exe,registration:command,events},null,2));
 }finally{
   // Restore runtime bytes. Close only processes created from the disposable installed path.
   try{ps('$p=Get-Process "ymm-rust" -ErrorAction SilentlyContinue | Where-Object Path -eq $env:YMM_QA_EXE; foreach ($x in $p) { [void]$x.CloseMainWindow(); if (!$x.WaitForExit(5000)) { Stop-Process -Id $x.Id -Force } }',{YMM_QA_EXE:exe})}finally{fs.writeFileSync(launchScript,prior)}
 }
}
run().catch(e=>{console.error(e.stack||e);process.exitCode=1;});
