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
const html=fs.readFileSync(path.join(root,'vibe-shader.html'),'utf8');
const match=html.match(/<script[^>]*id=["']fragsrc["'][^>]*>([\s\S]*?)<\/script>/i);
if(!match)throw Error('Shader source missing');
fs.writeFileSync(path.join(out,'js/vibe-shader.json'),JSON.stringify({ok:true,source:match[1].trim()}));
fs.copyFileSync(path.join(out,'app.html'),path.join(out,'index.html'));
const vendor=path.join(root,'node_modules/@ybouane/liquidglass/dist/index.js');
if(!fs.existsSync(vendor))throw Error('Install production dependencies before packaging the static shell');
fs.mkdirSync(path.join(out,'js/vendor'),{recursive:true});
fs.copyFileSync(vendor,path.join(out,'js/vendor/liquidglass.js'));
const license=path.join(path.dirname(vendor),'LICENSE');
if(fs.existsSync(license))fs.copyFileSync(license,path.join(out,'js/vendor/liquidglass.LICENSE'));
console.log('Static IPA shell: '+out);
