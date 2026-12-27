'use strict';
// Exercise the shipped app, real image decode, canvas and fullscreen CSS.
// All network routes are local fixtures; no account or music is accessed.
const a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {setup}=require('./mobile-home-stage.browser.cjs');
const pw=require(process.env.YMM_PLAYWRIGHT||'playwright');
const engine=process.env.YMM_TEST_ENGINE||'chromium';
const capture=process.env.YMM_COVER_CAPTURES;
const colors={
  charcoal:'#323232',white:'#ffffff',black:'#080808',
  red:'#b32b1c',blue:'#2656bf',yellow:'#eac008'
};
function art(name){
  const framed=['charcoal','white','black'].includes(name);
  return '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320"><rect width="320" height="320" fill="'+colors[name]+'"/>'+
    (framed?'<rect x="54" y="54" width="212" height="212" fill="#33a9b8"/><circle cx="105" cy="111" r="44" fill="#7c38ef"/><circle cx="216" cy="111" r="44" fill="#ef225e"/><circle cx="105" cy="224" r="44" fill="#14cb37"/><circle cx="216" cy="224" r="44" fill="#b02ce8"/><circle cx="160" cy="160" r="35" fill="#eead01"/><circle cx="105" cy="111" r="18" fill="#eead01"/><circle cx="216" cy="111" r="18" fill="#eead01"/><circle cx="105" cy="224" r="18" fill="#eead01"/><circle cx="216" cy="224" r="18" fill="#eead01"/>':
      '<circle cx="160" cy="160" r="55" fill="#303030"/>')+'</svg>';
}
const tracks=Object.keys(colors).map((name,i)=>({id:String(93000+i),title:'Тестовая обложка',artist:'Проверка цвета',durationMs:180000,cover:'/img/cover-tone-'+name}));
function parseHex(hex){return hex.match(/[a-f0-9]{2}/gi).map(n=>parseInt(n,16));}
function cssRgb(c){return c.match(/\d+/g).map(Number);}
function contrast(a,b){const l=c=>c.map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((s,x,i)=>s+x*[.2126,.7152,.0722][i],0);return (Math.max(l(a),l(b))+.05)/(Math.min(l(a),l(b))+.05);}
async function run(browser,profile){
  const {ctx,pg,errors}=await setup(browser,profile);
  try{
    await pg.route('**/img/cover-tone-*',r=>{
      const key=new URL(r.request().url()).pathname.split('cover-tone-')[1];
      if(key==='user'&&process.env.YMM_USER_COVER)return r.fulfill({path:process.env.YMM_USER_COVER});
      return r.fulfill({contentType:'image/svg+xml',body:art(key)});
    });
    await pg.goto('https://ymm.test/');
    await pg.waitForFunction(()=>typeof me!=='undefined'&&!!me);
    await pg.waitForSelector('.startup-splash',{state:'detached'});
    await pg.evaluate(items=>{
      setSetting('mobileFsMode',1);
      // Original synthetic interface text, not lyrics from an external work.
      for(const id of [...items.map(t=>t.id),'999999']){
        lySourceMap[id]='custom';
        lyCustomMap[id]='[00:00.00]Проверка контраста\n[00:04.00]Основной оттенок обложки\n[00:08.00]Акценты не перекрашивают фон';
      }
      queue=items;qi=0;updateNow();openFull(true);
    },tracks);
    for(const [i,name] of Object.keys(colors).entries()){
      if(i)await pg.evaluate(i=>{qi=i;updateNow();},i);
      const expected=parseHex(colors[name]);
      const desktopExpected=expected.every(c=>c===255)?[222,222,222]:expected;
      await pg.waitForFunction(expected=>{
        const el=$('full');return el.style.getPropertyValue('--player-color')==='rgb('+expected.join(',')+')';
      },desktopExpected);
      await pg.waitForFunction(profile=>{
        const el=$('full'),value=el.style.getPropertyValue(profile==='desktop'?'--player-color':'--mobile-player-color');
        return getComputedStyle(el).backgroundColor.replace(/\s/g,'')===value.replace(/\s/g,'');
      },profile);
      const current=await pg.evaluate(()=>({
        color:$('full').style.getPropertyValue('--player-color'),
        mobile:$('full').style.getPropertyValue('--mobile-player-color'),
        nearWhite:$('full').classList.contains('near-white-lyrics'),
        light:$('full').classList.contains('light-player'),
        bg:getComputedStyle($('full')).backgroundColor
      }));
      a.equal(current.nearWhite,name==='white');
      if(['charcoal','black','white'].includes(name)){
        a.ok(cssRgb(current.mobile).every((v,_,arr)=>Math.abs(v-arr[0])<=12));
        if(profile==='desktop'){
          const text=await pg.locator('#lyscroll .ly-line').first().evaluate(e=>getComputedStyle(e).color);
          a.ok(contrast(cssRgb(text),desktopExpected)>=4.5,'legible fullscreen lyrics on '+name);
        }
      }
      console.log(profile,name,current.color,current.mobile);
    }
    // A user-provided artwork crop can be substituted in a private local
    // QA run without committing the image or requesting the original audio.
    if(process.env.YMM_USER_COVER){
      await pg.evaluate(()=>{queue=[{id:'999999',title:'Нихао',artist:'Lida',durationMs:180000,cover:'/img/cover-tone-user'}];qi=0;updateNow();});
      await pg.waitForFunction(()=>{
        const m=$('full').style.getPropertyValue('--player-color').match(/\d+/g)?.map(Number);
        return m&&m[0]>=40&&m[0]<=65&&Math.max(...m)-Math.min(...m)<=2;
      });
      await pg.waitForFunction(()=>{
        const bg=getComputedStyle($('full')).backgroundColor.match(/\d+/g)?.map(Number);
        return bg&&bg[0]>=40&&bg[0]<=65&&Math.max(...bg)-Math.min(...bg)<=2;
      });
      console.log(profile,'provided screenshot cover',await pg.locator('#full').evaluate(e=>e.style.getPropertyValue('--player-color')));
      if(capture){
        fs.mkdirSync(capture,{recursive:true});
        await pg.evaluate(()=>document.fonts.ready);
        await pg.screenshot({path:path.join(capture,engine+'-'+profile+'-graphite.png')});
      }
    }
    a.deepEqual(errors,[]);
  }finally{await ctx.close();}
}
(async()=>{
  const executablePath=engine==='webkit'?process.env.YMM_WEBKIT:process.env.YMM_CHROMIUM;
  const b=await pw[engine].launch(executablePath?{executablePath}:{});
  try{for(const profile of ['desktop','iphone'])await run(b,profile);console.log('Fullscreen adaptive artwork background PASS ('+engine+')');}
  finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
