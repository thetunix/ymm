'use strict';
const fs=require('node:fs'),path=require('node:path'),https=require('node:https'),crypto=require('node:crypto'),{execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),lock=JSON.parse(fs.readFileSync(path.join(root,'package-lock.json'),'utf8'));
const pkg=lock.packages['node_modules/@ybouane/liquidglass'];
if(!pkg||!pkg.resolved||!pkg.integrity)throw Error('Liquid Glass must be pinned in package-lock.json');
const location=new URL(pkg.resolved);if(location.protocol!=='https:'||location.hostname!=='registry.npmjs.org')throw Error('Unexpected package registry');
https.get(location,res=>{
  if(res.statusCode!==200){res.resume();throw Error('Package HTTP '+res.statusCode);}
  const parts=[];let size=0;
  res.on('data',chunk=>{size+=chunk.length;if(size>16*1024*1024)res.destroy(Error('Package size limit'));else parts.push(chunk);});
  res.on('error',e=>{console.error(e);process.exitCode=1;});
  res.on('end',()=>{
    const data=Buffer.concat(parts),expected=pkg.integrity.split('sha512-')[1];
    if(!expected||crypto.createHash('sha512').update(data).digest('base64')!==expected)throw Error('Package integrity mismatch');
    const build=path.join(root,'build');fs.mkdirSync(build,{recursive:true});const archive=path.join(build,'liquidglass.tgz');fs.writeFileSync(archive,data);
    const target=path.join(root,'node_modules/@ybouane/liquidglass/dist');fs.mkdirSync(target,{recursive:true});
    const code=execFileSync('tar',['-xOf',archive,'package/dist/index.js']);fs.writeFileSync(path.join(target,'index.js'),code);
    const members=execFileSync('tar',['-tzf',archive],{encoding:'utf8'}).split('\n'),license=members.find(m=>/^package\/(LICENSE|LICENCE)(\.txt|\.md)?$/i.test(m));
    if(license)fs.writeFileSync(path.join(target,'LICENSE'),execFileSync('tar',['-xOf',archive,license]));
    console.log('Verified Liquid Glass '+pkg.version+'; install scripts were not executed.');
  });
}).on('error',e=>{console.error(e);process.exitCode=1;});
