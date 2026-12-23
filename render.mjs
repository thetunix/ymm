// Start a local HTTP server in the Pages working directory before running this file.
import {createRequire} from 'node:module';
import {writeFile} from 'node:fs/promises';
const {chromium}=createRequire(import.meta.url)('playwright-core');
const b=await chromium.launch(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{channel:'chrome'});
try{
  const page=await b.newPage({viewport:{width:840,height:628},deviceScaleFactor:1});
  await page.goto(new URL('showcase.html',process.env.SITE_URL||'http://127.0.0.1:8080/').href);
  await page.evaluate(()=>window.ready);
  for(const id of ['compare','lyrics','list','compare-mobile']){
    if(id==='compare-mobile'){await page.setViewportSize({width:480,height:568});await page.goto(new URL('showcase.html?stack=1',process.env.SITE_URL||'http://127.0.0.1:8080/').href);await page.evaluate(()=>window.ready)}
    const png=await page.locator('#'+id.replace('-mobile','')).screenshot();
    const images=await page.evaluate(async data=>{
      const image=new Image();image.src=data;await image.decode();
      return (image.width<=480?[480]:[840,480]).map(width=>{const c=document.createElement('canvas');c.width=width;c.height=Math.round(image.height*width/image.width);
        const ctx=c.getContext('2d');ctx.imageSmoothingQuality='high';ctx.drawImage(image,0,0,c.width,c.height);
        return c.toDataURL('image/webp',.91).split(',')[1]});
    },'data:image/png;base64,'+png.toString('base64'));
    await Promise.all(images.map((s,i)=>writeFile('screen-'+id+(i?'-sm':'')+'.webp',Buffer.from(s,'base64'))));
  }
}finally{await b.close()}
