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

// Two adjacent background shades on opposite sides of the old 225°
// boundary, yellow text at the top/bottom and a contrasting subject.
function illustratedCover(left,right,accent,natural){
  pixels=new Uint8ClampedArray(64*64*4);
  for(let y=0;y<64;y++)for(let x=0;x<64;x++){
    const c=y<7||y>=57?accent:x>=20&&x<44&&y>=14&&y<52?[215,36,178]:x<32?left:right;
    pixels.set([...c,255],(64*y+x)*4);
  }
  return context.extractImageDominantColor({},null,natural);
}
for(const natural of [true,false]){
  const blue=illustratedCover([54,92,181],[54,81,181],[246,219,8],natural);
  assert(blue[2]>blue[1]*1.6&&blue[2]>blue[0]*2,'adjacent blues must outvote yellow lettering');
  const yellow=illustratedCover([210,193,40],[211,187,39],[35,80,252],natural);
  assert(yellow[0]>yellow[2]*2&&yellow[1]>yellow[2]*2,'yellow covers must stay yellow');
  const red=illustratedCover([190,50,59],[190,59,50],[8,220,246],natural);
  assert(red[0]>red[1]*2&&red[0]>red[2]*2,'cluster crosses the hue wrap');
  const gray=illustratedCover([162,162,162],[162,162,162],[162,162,162],natural);
  assert.equal(gray[0],gray[2],'a small accent must not recolor a neutral cover');
}

vm.runInContext(source.slice(source.indexOf('function getPlayerSurface('),source.indexOf('function artColor(')),context);
const reference=[50,85,191];
const sampled=illustratedCover(reference,reference,[246,219,8],true);
assert.deepEqual([...context.getPlayerSurface(sampled)],reference);
assert.equal(context.getMobilePlayerColor(sampled),'rgb(50,85,191)');
assert.deepEqual([...context.getPlayerSurface([255,255,255])],[222,222,222]);

// An achromatic background must compete with one hue, not all unrelated
// hues added together. Approximate a dark framed illustrated cover with
// a cyan panel, magenta/green flowers and small yellow highlights.
function framedCover(background,foreground,frameWidth=12){
  pixels=new Uint8ClampedArray(64*64*4);
  for(let y=0;y<64;y++)for(let x=0;x<64;x++){
    let c=background;
    if(x>=frameWidth&&x<64-frameWidth&&y>=frameWidth&&y<64-frameWidth){
      c=foreground[Math.floor((x-frameWidth)*foreground.length/(64-frameWidth*2))];
    }
    pixels.set([...c,255],(64*y+x)*4);
  }
  return natural=>context.extractImageDominantColor({},null,natural);
}
const accents=[[240,172,0],[32,170,182],[153,32,220],[20,205,62]];
for(const natural of [true,false]){
  for(const background of [[50,50,50],[8,8,8],[244,244,244]]){
    assert.deepEqual([...framedCover(background,accents,8)(natural)],background,'frame dominates heterogeneous accents');
  }
  // Narrow borders should not desaturate a genuinely coloured artwork.
  for(const dominant of [[214,177,7],[30,76,188],[188,42,38]]){
    const color=framedCover([50,50,50],[dominant],4)(natural);
    assert(Math.max(...color)-Math.min(...color)>95,'dominant hue must survive a small neutral border');
    assert.equal(color.indexOf(Math.min(...color)),dominant.indexOf(Math.min(...dominant)));
  }
  // Almost neutral variants of the same grey should vote together.
  const noisyFrame=framedCover([48,50,52],accents,8)(natural);
  assert(Math.max(...noisyFrame)-Math.min(...noisyFrame)<=6);
}
console.log('Cover background: charcoal/black/white frames, multicoloured accents, narrow borders and saturated covers PASS');
