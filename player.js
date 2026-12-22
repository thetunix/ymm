'use strict';
const $=id=>document.getElementById(id);
const tracks=[
  ['Solar Echo','#ffce46','#ff6821','#240f18',[48,55,62,64,67,62,55,60,45,52,59,64,67,64,59,52]],
  ['Blue Hour','#8cf9ed','#4251fa','#080e38',[50,57,65,69,62,65,57,53,46,53,60,65,62,57,53,50]],
  ['Rose City','#ffb3da','#ef2562','#280b30',[52,59,62,66,69,66,62,59,48,55,59,62,67,62,59,55]]
];
function paint(canvas,n){
  const [,sky,haze,ink]=tracks[n],c=canvas.getContext('2d'),size=canvas.width;
  let seed=6301+n;
  const rand=()=>((seed=seed*16807%2147483647)/2147483647);
  c.save();c.scale(size,size);
  const grad=c.createLinearGradient(0,0,0,.8);
  grad.addColorStop(0,sky);grad.addColorStop(.85,haze);grad.addColorStop(1,ink);
  c.fillStyle=grad;c.fillRect(0,0,1,1);
  c.fillStyle='#fff5cc';c.beginPath();c.arc(.62-n*.11,.4,.233,0,Math.PI*2);c.fill();
  // Layer seeded ridgelines and a halftone grain, like a record sleeve print.
  for(let j=0;j<9;j++){
    const phase=rand()*6;
    c.fillStyle=j<2?haze:ink;c.globalAlpha=.35+j*.08;
    c.beginPath();c.moveTo(0,1);
    let rough=0;
    for(let i=0;i<=size;i++){
      const x=i/size;
      rough=rough*.962+(rand()-.5)*.012;
      const y=.42+j*.052+.09*Math.sin(x*5+phase)+.025*Math.cos(x*16+phase*2)+rough;
      c.lineTo(x,y);
    }
    c.lineTo(1,1);c.fill();
  }
  c.restore();
  const data=c.getImageData(0,0,size,size);
  for(let i=0;i<data.data.length;i+=4){
    const grain=(rand()+rand()-1)*49;
    for(let channel=0;channel<3;channel++)data.data[i+channel]+=grain;
  }
  c.putImageData(data,0,0);
}
document.querySelectorAll('.covers canvas').forEach((el,i)=>paint(el,(i+1)%3));
for(let i=0;i<24;i++){
  const bar=document.createElement('i');
  bar.style.height=(24+Math.abs(Math.sin(i*.53))*120)+'px';
  bar.style.animationDelay=(-i*.23)+'s';
  document.querySelector('.eq').append(bar);
}
let current=0,ctx,source,started=0,position=0;
const length=32;
function artwork(){
  const [name,color]=tracks[current];
  document.documentElement.style.setProperty('--tint',color);
  $('album').innerText=name.replace(' ','\n');
  $('track').innerText=name;
  $('side').innerText='SIDE '+['A','B','C'][current]+'\n00'+(current+1);
  paint(document.querySelector('.cover canvas'),current);
}
artwork();
// Original stereo synth miniatures. Render on demand, no external audio or tracking.
function synth(){
  const rate=24000,b=ctx.createBuffer(2,rate*length,rate),notes=tracks[current][4];
  for(let channel=0;channel<2;channel++){
    const samples=b.getChannelData(channel);
    for(let k=0;k<64;k++){
      const note=notes[k%16]+(k>=32&&k%4===3?12:0);
      const freq=2*Math.PI*440*2**((note-69)/12)*(1+channel*.001);
      const offset=k*rate/2;
      for(let j=0;j<Math.min(rate*2,samples.length-offset);j++){
        const t=j/rate;
        const tone=Math.sin(freq*t)+.18*Math.sin(freq*2*t);
        const bass=k%4?0:.14*Math.sin(freq*t/2)*Math.exp(-1.6*t);
        const kick=k%2?0:.22*Math.sin(315*t+8*(1-Math.exp(-45*t)))*Math.exp(-16*t);
        samples[offset+j]+=(.19*tone*Math.exp(-3.2*t)+bass+kick)*Math.min(t*100,1,(2-t)*10,(samples.length-offset-j)/2000);
      }
    }
  }
  return b;
}
function stop(){
  if(!source)return;
  position=Math.min(length,ctx.currentTime-started);
  source.onended=null;source.stop();source.disconnect();source=null;
  document.body.classList.remove('playing');
  $('play').setAttribute('aria-label','Воспроизвести демо');
  $('play').querySelector('path').setAttribute('d','M7 4v16l13-8z');
}
let buffer;
function play(){
  ctx??=new AudioContext();ctx.resume();
  buffer??=synth();
  source=ctx.createBufferSource();source.buffer=buffer;source.connect(ctx.destination);
  if(position>=length)position=0;
  started=ctx.currentTime-position;source.start(0,position);
  source.onended=()=>change(1);
  document.body.classList.add('playing');
  $('play').setAttribute('aria-label','Пауза');
  $('play').querySelector('path').setAttribute('d','M6 4h4v16H6zM14 4h4v16h-4z');
}
function change(step){
  const playing=!!source;stop();position=0;buffer=null;
  current=(current+step+3)%3;artwork();
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
    document.querySelector('.cover').animate([{transform:'translateX(-5%)',opacity:.6},{transform:'none',opacity:1}],{duration:420});
  if(playing)play();update();
}
$('play').onclick=()=>source?stop():play();
$('prev').onclick=()=>change(-1);$('nextSong').onclick=()=>change(1);
function update(){
  const fraction=source?(ctx.currentTime-started)/length:position/length;
  $('progress').value=fraction*1000;
  $('progress').style.setProperty('--p',fraction*100+'%');
}
let resume=false;
$('progress').oninput=()=>{resume=resume||!!source;stop();position=length*$('progress').value/1000;update();};
$('progress').onchange=()=>{if(resume)play();resume=false;};
setInterval(()=>{if(source&&!document.hidden)update();},100);
const repo='https://github.com/thetunix/ymm/releases/';
fetch('https://api.github.com/repos/thetunix/ymm/releases/latest',{credentials:'omit',cache:'no-store'})
  .then(r=>r.json()).then(data=>{
    if(!/^v[\d.]+$/.test(data.tag_name))return;
    const bundled=$('release').textContent.split(' ').pop();
    if(data.tag_name.slice(1).localeCompare(bundled,'en',{numeric:true})<0)return;
    $('release').textContent='Версия '+data.tag_name.slice(1);
    for(const a of document.querySelectorAll('[data-ext]')){
      const file=data.assets.find(f=>f.name.endsWith(a.dataset.ext));
      if(file?.browser_download_url.startsWith(repo+'download/'))a.href=file.browser_download_url;
    }
    $('status').textContent='YMM Music '+data.tag_name+' · Файлы из GitHub Releases';
  }).catch(()=>{});
