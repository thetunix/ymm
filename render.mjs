import {chromium} from 'playwright-core';
import {writeFile} from 'node:fs/promises';
const b=await chromium.launch({channel:'chrome'});
try{
 const page=await b.newPage({viewport:{width:860,height:754},deviceScaleFactor:1.5});
 await page.goto('http://127.0.0.1:8080/showcase.html');
 await page.evaluate(()=>window.ready);
 for(const id of ['compare','lyrics','list']){
 const png=await page.locator('#'+id).screenshot({omitBackground:true});
 const img=await page.evaluate(async data=>{
 const image=new Image();image.src=data;await image.decode();
 const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
 canvas.getContext('2d').drawImage(image,0,0);
 return canvas.toDataURL('image/webp',.94).split(',')[1];
 },'data:image/png;base64,'+png.toString('base64'));
 await writeFile('screen-'+id+'.webp',Buffer.from(img,'base64'));
 }
}finally{await b.close()}