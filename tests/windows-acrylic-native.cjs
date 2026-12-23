'use strict';
// A fresh, account-free native Tauri renderer and Microsoft WebView2, not headless Chrome.
// The tested EXE is copied unmodified. Its temporary backend serves the exact bundle's
// public files, adds a geometry probe, and replaces every account/catalog request with fixtures.
// No remote debugging flags, system settings changes, personal storage or desktop capture.
const fs=require('node:fs'),path=require('node:path'),net=require('node:net'),assert=require('node:assert/strict');
const {randomUUID,createHash}=require('node:crypto'),{spawn,spawnSync}=require('node:child_process');
const pause=ms=>new Promise(r=>setTimeout(r,ms)),sha=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const [exeArg,outArg]=process.argv.slice(2);
if(process.platform!=='win32'||!exeArg||!outArg)throw Error('Usage on Windows: node windows-acrylic-native.cjs <ymm-rust.exe> <NEW results folder>');
const exe=fs.realpathSync(exeArg),out=path.resolve(outArg),runtime=path.join(path.dirname(exe),'runtime'),pub=path.join(runtime,'public');
assert.equal(path.basename(exe).toLowerCase(),'ymm-rust.exe');assert.ok(fs.existsSync(path.join(pub,'app.html')));
const ps=(cmd,vars={})=>{const p=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',cmd],{windowsHide:true,encoding:'utf8',env:{...process.env,...vars}});if(p.status!==0)throw Error(p.stderr||'Win32 call failed');return p.stdout.trim();};
const base=path.join(__dirname,'windows-acrylic-geometry.cs');
const native=(method,vars)=>JSON.parse(ps('Add-Type -ReferencedAssemblies System.Drawing -Path $env:YMM_WIN_GEOMETRY;'+method,{YMM_WIN_GEOMETRY:base,...vars}));
const bind=()=>new Promise((yes,no)=>{const s=net.createServer();s.once('error',no);s.listen(18770,'127.0.0.1',()=>s.close(yes));});
async function run(){
 if(fs.existsSync(out))throw Error('Results must be a NEW folder');
 assert.equal(ps("if (Get-Process 'ymm-rust' -ErrorAction SilentlyContinue) { 'busy' } else { 'free' }"),'free','YMM is already open; no process was touched');
 await bind();fs.mkdirSync(out,{recursive:true});const qa=path.join(out,'control'),profile=path.join(out,'isolated-app'),data=path.join(profile,'data'),webview=path.join(profile,'webview'),bin=path.join(out,'bin'),rt=path.join(bin,'runtime');
 for(const d of [qa,data,webview,path.join(rt,'src'),path.join(rt,'scripts')])fs.mkdirSync(d,{recursive:true});
 const candidate=path.join(bin,'ymm-rust.exe');fs.copyFileSync(exe,candidate);fs.copyFileSync(path.join(runtime,'node.exe'),path.join(rt,'node.exe'));
 fs.copyFileSync(path.join(runtime,'src/router.js'),path.join(rt,'src/router.js'));fs.copyFileSync(path.join(__dirname,'windows-acrylic-fixture.cjs'),path.join(rt,'scripts/tauri-server.cjs'));
 const expected=JSON.parse(fs.readFileSync(path.join(runtime,'package.json'),'utf8')).version;assert.equal(sha(candidate),sha(exe));
 const start=new Date(),report={started:start.toISOString(),appSha256:sha(candidate),version:expected,physicalSizing:'Win32 SetWindowPos/GetClientRect; no viewport emulation',screenshot:'PrintWindow of test HWND only; no desktop or screen capture',session:'packaged assets and production binary; disposable local server and synthetic account',records:[],pictures:[]},save=()=>fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));save();
 const child=spawn(candidate,[],{cwd:bin,stdio:'ignore',windowsHide:true,env:{...process.env,YMM_ISOLATED_PROFILE_DIR:profile,YMM_DATA_DIR:data,WEBVIEW2_USER_DATA_FOLDER:webview,YMM_QA_PUBLIC:pub,YMM_QA_PAGE:path.join(__dirname,'windows-acrylic-page.js'),YMM_QA_DIR:qa,YMM_QA_NONCE:randomUUID()}});
 const env={YMM_TEST_PID:String(child.pid)};let i=0;
 try{for(;;){let e;const f=path.join(qa,'event-'+(++i)+'.json');for(let j=0;j<320;j++){if(fs.existsSync(f)){e=JSON.parse(fs.readFileSync(f,'utf8'));break}if(child.exitCode!==null)throw Error('Native child exited: '+child.exitCode);await pause(100)}
  assert.ok(e,'No event '+i+' from test window');let ack={id:i};
  if(e.type==='failure')throw Error(e.message);
  if(e.type==='ready'){assert.equal(e.native.tauri,true);assert.ok(e.native.version.includes(expected));assert.match(e.native.ua,/Edg\//);report.native=e.native;}
  else if(e.type==='resize'){assert.ok([1440,2560].includes(e.width));ack.win32=native('[YmmWindowGeometry]::Resize([int]$env:YMM_TEST_PID,[int]$env:YMM_TEST_WIDTH,[int]$env:YMM_TEST_HEIGHT)',{...env,YMM_TEST_WIDTH:String(e.width),YMM_TEST_HEIGHT:e.width===1440?'900':'1360'});}
  else if(e.type==='photo'){assert.match(e.label,/^(1440|2560)-(frame|full)-(home|liked|album|playlist)$/);const g=e.geometry||{},d=e.dpr||1,round=k=>String(Math.round((g[k]??-1)*d));
   ack.pixels=native('[YmmWindowGeometry]::Capture([int]$env:YMM_TEST_PID,$env:YMM_TEST_IMAGE,[int]$env:YMM_X,[int]$env:YMM_Y,[int]$env:YMM_TAIL)',{...env,YMM_TEST_IMAGE:path.join(out,e.label+'.png'),YMM_X:round('sampleX'),YMM_Y:round('navBottom'),YMM_TAIL:round('heroBottom')});
   report.pictures.push({label:e.label,pixels:ack.pixels});if(e.geometry && ack.pixels[0]>=0)assert.ok(ack.pixels[0]<=8&&ack.pixels[1]<=8,e.label+' discontinuous native colours '+JSON.stringify(ack.pixels));
  } else if(e.type==='record'){report.records.push(e.row);console.log(JSON.stringify({width:e.row.width,material:e.row.material,full:e.row.full,cssWidth:e.row.screen.cssWidth,waveGap:e.row.pages.wave.gap,likedGap:e.row.pages.liked.gap}));}
  else if(e.type!=='finish'&&e.type!=='ready')throw Error('Unexpected event '+e.type);
  fs.writeFileSync(path.join(qa,'control.json'),JSON.stringify(ack));save();if(e.type==='finish'){assert.equal(report.records.length,8);report.ok=true;break;}
 }}catch(e){report.failure=String(e.stack||e);throw e;}
 finally{
  // Close only our child by handle; never kill the user's YMM or installed backend.
  try{ps('$p=Get-Process -Id $env:YMM_TEST_PID -ErrorAction SilentlyContinue;if($p -and $p.ProcessName -eq "ymm-rust") { [void]$p.CloseMainWindow() }',env)}catch{}
  for(let n=0;n<24&&child.exitCode===null;n++)await pause(100);if(child.exitCode===null)child.kill();
  report.ended=new Date().toISOString();report.seconds=(Date.now()-start.getTime())/1000;save();
 }
}
run().catch(e=>{console.error(e.message||e);process.exitCode=1;});
