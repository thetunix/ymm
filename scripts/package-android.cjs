'use strict';
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
require('./package-ios-shell.cjs');
const source=path.join(root,'build/ios-shell'),dest=path.join(root,'android/app/src/main/assets/www');
fs.rmSync(dest,{recursive:true,force:true});fs.mkdirSync(dest,{recursive:true});fs.cpSync(source,dest,{recursive:true});
for(const name of ['android-bridge.js','android-platform.js','android-player.js'])fs.copyFileSync(path.join(root,'android/web',name),path.join(dest,'js',name));
for(const name of ['app.html','index.html','login.html']){let html=fs.readFileSync(path.join(dest,name),'utf8');html=html.replace('<html lang="ru"','<html lang="ru" class="ymm-android"').replace('<head>','<head>\n<script src="/js/android-bridge.js"></script>\n<script src="/js/android-platform.js"></script>');if(name!=='login.html')html=html.replace('</head>','<link rel="stylesheet" href="/css/android-insets.css">\n</head>').replace('</body>','<script src="/js/android-player.js"></script>\n</body>');fs.writeFileSync(path.join(dest,name),html);}
const app=path.join(dest,'js/app.js');let code=fs.readFileSync(app,'utf8');
if(!code.includes('qi=-1, audio=new Audio()'))throw Error('Review Android player binding: shared Audio initialization changed');
code=code.replace('qi=-1, audio=new Audio()','qi=-1, audio=window.ymmAndroid.createAudio()');
// Shared requestAudioPlay checks for an assigned source; native IDs are the source.
code=code.replace('function streamUrl(id){','function streamUrl(id){if(window.ymmAndroid&&!(window.ymmLocalAudio&&window.ymmLocalAudio.has(id)))return "ymm://track/"+encodeURIComponent(id);');
fs.writeFileSync(app,code);
console.log('Packaged Android UI:',dest);
