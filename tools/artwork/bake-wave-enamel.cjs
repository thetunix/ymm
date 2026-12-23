'use strict';
// Optional design-time tool only. RGB output is linear in the original SVG's
// currentColor. Resolve two passes of that same design into a pigment matte
// (background: currentColor) below a fixed grey specular + shadow overlay.
// This keeps arbitrary station tints while avoiding live SVG mask/blur paints.
// Run with Node and sharp available: node tools/artwork/bake-wave-enamel.cjs
const fs=require('node:fs/promises'),path=require('node:path'),sharp=require(process.env.SHARP_MODULE||'sharp');
(async()=>{
  const source=await fs.readFile(path.join(__dirname,'wave-enamel.svg'),'utf8'),out=path.join(__dirname,'../../public/img');
  async function paint(c){return sharp(Buffer.from(source.replace('color="currentColor"','color="'+c+'"'))).ensureAlpha().raw().toBuffer({resolveWithObject:true});}
  const [black,white]=await Promise.all([paint('black'),paint('white')]);const raw=black.info, pigment=Buffer.alloc(raw.width*raw.height*2),light=Buffer.alloc(pigment.length);
  for(let i=0,k=0;i<black.data.length;i+=4,k+=2){
    const a=black.data[i+3]/255,b=black.data[i]/255*a,g=Math.max(0,(white.data[i]-black.data[i])/255)*a,f=Math.max(0,a-g);
    pigment[k]=255;pigment[k+1]=Math.round(255*Math.min(1,g/Math.max(1e-8,1-f)));light[k]=Math.round(255*Math.min(1,f?b/f:0));light[k+1]=Math.round(255*f);
  }
  await Promise.all([[pigment,'pigment'],[light,'light']].map(([buffer,name])=>sharp(buffer,{raw:{width:raw.width,height:raw.height,channels:2}}).toColourspace('b-w').png({compressionLevel:9}).toFile(path.join(out,'wave-enamel-'+name+'.png'))));
})().catch(err=>{console.error(err);process.exitCode=1;});
