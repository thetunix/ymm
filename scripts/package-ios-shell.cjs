'use strict';
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),out=path.join(root,'build/ios-shell');
require('./build-ios-direct.cjs').bundle();
fs.rmSync(out,{recursive:true,force:true});fs.mkdirSync(out,{recursive:true});
fs.cpSync(path.join(root,'public'),out,{recursive:true});
const icons=JSON.parse(fs.readFileSync(path.join(root,'icons.json'),'utf8')),map={};
for(const item of icons){
  if(!item||!item.id||!item.svg||/_clip\d|^[^_]+_[abc]$/.test(item.id))continue;
  map[item.id]={v:item.viewBox||'0 0 24 24',p:item.svg.replace(/^<svg[^>]*>/i,'').replace(/<\/svg>\s*$/i,'').replace(/<defs[\s\S]*?<\/defs>/gi,'').replace(/\sclip-path="[^"]*"/gi,'').replace(/\sxmlns="[^"]*"/gi,'').trim()};
}
fs.writeFileSync(path.join(out,'js/original-icons.js'),'window.YM_ORIGINAL_ICONS='+JSON.stringify(map)+';');
const catalogSource=fs.readFileSync(path.join(root,'src/uncensored.js'),'utf8').replace(/module\.exports\s*=\s*\{[^}]*\};/,'');
fs.writeFileSync(path.join(out,'js/mobile-uncensored.js'), '(function(){\n'+catalogSource+
  '\nwindow.ymmMobileUncensored={findTrack:id=>findTrack(id,3500),warm:()=>loadCatalog(false,3500),peek:id=>cache?(cache.entries.get(String(id))?.url||null):undefined,allowedAudioUrl};\n})();\n');
const appPath=path.join(out,'app.html');
const appHtml=fs.readFileSync(appPath,'utf8').replace('<script src="/js/app.js?', '<script src="/js/mobile-uncensored.js"></script>\n<script src="/js/app.js?');
fs.writeFileSync(appPath,appHtml);
fs.copyFileSync(appPath,path.join(out,'index.html'));
const vendor=path.join(root,'node_modules/@ybouane/liquidglass/dist/index.js');
if(!fs.existsSync(vendor))throw Error('Install production dependencies before packaging the static shell');
fs.mkdirSync(path.join(out,'js/vendor'),{recursive:true});
fs.copyFileSync(vendor,path.join(out,'js/vendor/liquidglass.js'));
const license=path.join(path.dirname(vendor),'LICENSE');
if(fs.existsSync(license))fs.copyFileSync(license,path.join(out,'js/vendor/liquidglass.LICENSE'));
console.log('Static IPA shell: '+out);
