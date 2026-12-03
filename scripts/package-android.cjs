'use strict';
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
require('./package-ios-shell.cjs');
const source=path.join(root,'build/ios-shell'),dest=path.join(root,'android/app/src/main/assets/www');
fs.rmSync(dest,{recursive:true,force:true});fs.mkdirSync(dest,{recursive:true});fs.cpSync(source,dest,{recursive:true});
for(const name of ['android-bridge.js','android-player.js'])fs.copyFileSync(path.join(root,'android/web',name),path.join(dest,'js',name));
for(const name of ['app.html','index.html','login.html']){let html=fs.readFileSync(path.join(dest,name),'utf8');html=html.replace('<head>','<head>\n<script src="/js/android-bridge.js"></script>');if(name!=='login.html')html=html.replace('</body>','<script src="/js/android-player.js"></script>\n</body>');fs.writeFileSync(path.join(dest,name),html);}
const app=path.join(dest,'js/app.js');let code=fs.readFileSync(app,'utf8');
if(!code.includes('qi=-1, audio=new Audio()'))throw Error('Review Android player binding: shared Audio initialization changed');
code=code.replace('qi=-1, audio=new Audio()','qi=-1, audio=window.ymmAndroid.createAudio()');
// Native playlist resolution happens independently of the WebView.
code=code.replace(/if\(window\.ymmDirectStream&&[^\n]+?try\{await ensureDirectStream\(t\.id\);if\(queue\[qi\]!==t\)return;\}catch\(e\)\{toast\(e\.message\|\|'Не удалось загрузить аудио'\);return;\}\}/,"if(false){}");
// Shared requestAudioPlay checks for an assigned source; native IDs are the source.
code=code.replace('function streamUrl(id){','function streamUrl(id){if(window.ymmAndroid&&!(window.ymmLocalAudio&&window.ymmLocalAudio.has(id)))return "ymm://track/"+encodeURIComponent(id);');
fs.writeFileSync(app,code);
fs.appendFileSync(path.join(dest,'css/app.css'),'\n@media(max-width:899px){html.ymm-android{--mobile-safe-top:24px}html.ymm-android #full .f-top{padding-top:12px!important}html.ymm-android .artist-mobile-page{--artist-color:#252525}}\n');
console.log('Packaged Android UI:',dest);
