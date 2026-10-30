const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../public/js/app.js'),'utf8');
let pixels;
const context={document:{createElement:()=>({getContext:()=>({drawImage(){},getImageData:()=>({data:pixels})})})}};
vm.createContext(context);
vm.runInContext(source.slice(source.indexOf('function extractImageDominantColor('),source.indexOf('function getSafePlayerBackground(')),context);
function sample(background,subject){
  pixels=new Uint8ClampedArray(64*64*4);
  for(let y=0;y<64;y++)for(let x=0;x<64;x++){
    const c=x<32?background:subject,index=(y*64+x)*4;
    pixels.set([...c,255],index);
  }
  return context.extractImageDominantColor({},null,true);
}
let color=sample([175,38,25],[8,8,8]);
assert(color[0]>=150,'black subject must not crush red wall exposure');
assert(color[0]>color[1]*3);
color=sample([17,27,38],[8,8,8]);
assert(Math.max(...color)<40,'dark photograph stays dark');
color=sample([20,90,180],[20,90,180]);
assert(color[2]>=170,'blue cluster remains unchanged');
console.log('Cover exposure: red background/black subject, dark photography, blue cover PASS (synthetic fixtures)');
