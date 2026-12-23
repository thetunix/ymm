'use strict';
// Material is simulated with a wallpaper BEHIND the actual renderer. No native
// DWM, live account, or streamed music is involved in this browser regression.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {setup}=require('./mobile-home-stage.browser.cjs');
const labels=['.dws-stage-name strong','.dws-artist-credit'];
const metadata='.dws-stage-name,.dws-stage-name *,.dws-artist-credit,.dws-artist-credit *';

function cssLuma(rgb){
  const c=rgb.map(v=>{const s=v/255;return s<=.04045?s/12.92:((s+.055)/1.055)**2.4;});
  return .2126*c[0]+.7152*c[1]+.0722*c[2];
}
function contrast(a,b){return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);}

async function inkPixels(pg,sel){
  // Render the same pixels three times: what ships, bare backdrop, and the
  // same glyphs with known ink. If a box/shadow gets painted outside the glyph
  // mask, an element screenshot or computed backgroundColor alone can miss it.
  const box=await pg.locator(sel).boundingBox(),pad=3;
  const clip={x:Math.floor(box.x)-pad,y:Math.floor(box.y)-pad,width:Math.ceil(box.width)+2*pad+1,height:Math.ceil(box.height)+2*pad+1};
  const ink=await pg.locator(sel).evaluate(e=>getComputedStyle(e).color.match(/[\d.]+/g).slice(0,3).map(Number));
  async function shot(){return (await pg.screenshot({clip})).toString('base64');}
  const actual=await shot();
  const bareStyle=await pg.addStyleTag({content:metadata+'{visibility:hidden!important}'});
  const base=await shot();await bareStyle.evaluate(e=>e.remove());
  const maskStyle=await pg.addStyleTag({content:metadata+'{background:transparent!important;color:magenta!important;text-shadow:none!important;box-shadow:none!important;filter:none!important;backdrop-filter:none!important}'});
  const mask=await shot();await maskStyle.evaluate(e=>e.remove());
  const stats=await pg.evaluate(async images=>{
    async function read(src){const img=new Image();img.src='data:image/png;base64,'+src;await img.decode();const c=document.createElement('canvas');c.width=img.width;c.height=img.height;const g=c.getContext('2d');g.drawImage(img,0,0);return {pixels:g.getImageData(0,0,c.width,c.height).data,w:c.width,h:c.height};}
    const [paint,back,glyph]=await Promise.all(images.map(read)),rgb=(a,i)=>[a[i],a[i+1],a[i+2]];
    const delta=(a,b,i)=>Math.max(...[0,1,2].map(j=>Math.abs(a[i+j]-b[i+j])));
    let outside=0,ink=0;const localBack=[];
    for(let i=0;i<back.pixels.length;i+=4){
      const maskDelta=delta(back.pixels,glyph.pixels,i),paintDelta=delta(paint.pixels,back.pixels,i);
      if(maskDelta<2&&paintDelta>4)outside++;
      if(maskDelta>120){ink++;if(i%28===0)localBack.push(rgb(back.pixels,i));}
    }
    return {outside,ink,localBack};
  },[actual,base,mask]);
  assert.ok(stats.ink>90,'real glyphs must be painted: '+sel);
  assert.ok(stats.outside<=2,'pixels outside glyphs on '+sel+': '+stats.outside);
  const ratios=stats.localBack.map(p=>contrast(cssLuma(p),cssLuma(ink))).sort((a,b)=>a-b);
  return ratios[Math.floor((ratios.length-1)*.1)];
}

async function run(browser){
  const {ctx,pg,errors}=await setup(browser,'desktop');
  const captures=process.env.YMM_WAVE_TEXT_CAPTURES;
  if(captures)fs.mkdirSync(captures,{recursive:true});
  try{
    await pg.addInitScript(()=>{
      window.ymmDesktop={setWindowMaterial: async n=>{window.materialRequest=n;}};
      localStorage.setItem('ymm.setting.desktopMaterial','1');localStorage.setItem('ymm.setting.desktopFullTranslucent','1');
      localStorage.setItem('ymm.desktop-wave.v1.12','1');localStorage.setItem('ymm.desktop-wave.v1.12.visual','cover');
    });
    let count=0,pixelSets=0,minContrast=Infinity;
    for(const mode of ['cover','portrait','none']){
      await pg.goto('https://ymm.test/');const stage=pg.locator('.desktop-wave-stage');
      if(await stage.getAttribute('data-visual')!==mode){
        await pg.locator('#side [data-v=settings]').click();await pg.locator('#setDesktopWaveVisual').selectOption(mode);await pg.locator('#side [data-v=home]').click();
      }
      await pg.locator('.desktop-wave-stage[data-visual="'+mode+'"]').waitFor();await pg.waitForFunction(()=>document.querySelector('.dws-cover img')?.naturalWidth>0);await pg.evaluate(()=>document.fonts.ready);
      if(mode==='portrait') {await pg.locator('.dws-play').click();await pg.locator('.has-portrait .dws-portrait').waitFor();await pg.evaluate(()=>audio.pause());}
      await pg.addStyleTag({content:'body::before{content:"";position:fixed;inset:0;z-index:-1;pointer-events:none;background:var(--test-wall,#383548)}'});
      // A deterministic shader/palette contract. The colour extractor has its
      // own tests; vary only the backdrop and exact bright/white pigment hints here.
      for(const [w,h] of [[989,741],[1440,900],[2560,1440]]){
        await pg.setViewportSize({width:w,height:h});
        for(const theme of ['dark','light']){
          await pg.emulateMedia({colorScheme:theme});
          for(const material of ['acrylic','mica'])for(const full of [false,true])for(const pigment of [
            {name:'yellow',rgb:'235,217,45',bright:true,white:false},
            {name:'white',rgb:'178,178,178',bright:true,white:true},
            {name:'neutral-gray',rgb:'140,140,140',bright:false,white:false},
            {name:'violet',rgb:'89,45,158',bright:false,white:false},
            {name:'red',rgb:'168,36,47',bright:false,white:false},
            {name:'blue',rgb:'31,65,194',bright:false,white:false}
          ]){
            await pg.evaluate(({theme,material,full,pigment})=>{
              const html=document.documentElement,s=document.querySelector('.desktop-wave-stage');
              html.classList.toggle('ymm-acrylic-mode',material==='acrylic');html.classList.toggle('ymm-mica-mode',material==='mica');html.classList.toggle('ymm-full-translucent',full);
              html.style.setProperty('--test-wall',theme==='light'?'#d7cdb5':'#515162');
              s.dataset.brightPigment=String(pigment.bright);s.dataset.whitePigment=String(pigment.white);s.style.setProperty('--dws-pigment','rgb('+pigment.rgb+')');
            },{theme,material,full,pigment});
            const labelsNow=mode==='cover'?labels:[labels[0]];
            const info=await pg.evaluate(({labelsNow,metadata})=>{
              const bounds=sel=>{const b=document.querySelector(sel).getBoundingClientRect();return [b.x,b.y,b.right,b.bottom];};
              const clear=[...document.querySelectorAll(metadata)].every(el=>{
                const s=getComputedStyle(el);return s.backgroundColor==='rgba(0, 0, 0, 0)'&&s.backgroundImage==='none'&&s.textShadow==='none'&&s.boxShadow==='none'&&s.filter==='none'&&['::before','::after'].every(p=>['none','normal'].includes(getComputedStyle(el,p).content));
              });
              return {clear,ink:labelsNow.map(sel=>getComputedStyle(document.querySelector(sel)).color),menu:bounds('.dws-menu'),scene:bounds('.desktop-wave-stage')};
            },{labelsNow,metadata});
            assert.ok(info.clear,'all label boxes, links and pseudo-elements must be unpainted');
            assert.deepEqual(info.ink,(pigment.white?['rgb(29, 28, 34)','rgb(50, 48, 57)']:['rgb(255, 255, 255)','rgb(208, 206, 214)']).slice(0,labelsNow.length));
            assert.ok(info.menu[0]>=info.scene[0]&&info.menu[2]<=info.scene[2]+1&&info.menu[3]<=info.scene[3]+1,'ellipsis cut off: '+JSON.stringify(info));
            if(mode==='cover'&&full&&((w===989&&theme==='dark'&&material==='acrylic')||(w===1440&&theme==='light'&&material==='mica'&&['yellow','white'].includes(pigment.name))||(w===2560&&theme==='dark'&&material==='mica'&&['yellow','white'].includes(pigment.name)))){
              for(const sel of labelsNow){
                const ratio=await inkPixels(pg,sel);minContrast=Math.min(minContrast,ratio);assert.ok(ratio>=3,sel+' ink contrast '+ratio.toFixed(2)+' : 1 for '+[material,theme,pigment.name]);pixelSets++;
              }
              if(captures&&w===1440)await pg.screenshot({path:path.join(captures,'wave-'+material+'-'+theme+'-'+pigment.name+'.png')});
            }
            count++;
          }
        }
      }
    }
    assert.deepEqual(errors,[]);console.log('Wave text: '+count+' material/theme/viewport/portrait combinations; '+pixelSets+' pixel masks; minimum sampled large-type contrast '+minContrast.toFixed(2)+':1.');
  }finally{await ctx.close();}
}
module.exports={run};
if(require.main===module)(async()=>{const p=require(process.env.YMM_PLAYWRIGHT||'playwright'),engine=process.env.YMM_TEST_ENGINE||'chromium',executablePath=engine==='webkit'?process.env.YMM_WEBKIT:process.env.YMM_CHROMIUM;const b=await p[engine].launch({executablePath});try{await run(b)}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1;});
