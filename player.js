'use strict';
const $=id=>document.getElementById(id);
const all=s=>[...document.querySelectorAll(s)];
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const frames=[
  ['Музыка','без цензуры','Общая база полных версий треков, удалённые релизы и тексты песен в привычном интерфейсе Яндекс Музыки.','var(--yellow)'],
  ['Тексты','к песням','Нет слов в Яндекс Музыке? YMM ищет текст в общей библиотеке и на других сервисах. Синхронные строки движутся в такт песне.','#73d6ff'],
  ['Удалённые','треки','Для некоторых артистов в YMM доступны песни и альбомы, которые пропали из каталога Яндекс Музыки.','#ff7094']
];
let slide=0;
function select(n){
  slide=(n+3)%3;
  const [title,accent,body,color]=frames[slide];
  $('top').style.setProperty('--accent',color);
  const em=document.createElement('em');em.textContent=accent;
  document.querySelector('h1').replaceChildren(title,document.createElement('br'),em);
  document.querySelector('#message p').textContent=body;
  if(!reduced.matches)$('message').animate([{opacity:.15,transform:'translateY(12px)'},{opacity:1,transform:'none'}],{duration:380});
  $('index').textContent='0'+(slide+1);
  $('more').href=slide===1?'#lyrics':'#library';
  all('.choices button').forEach((b,i)=>b.setAttribute('aria-pressed',i===slide));
  all('.photos img').forEach((b,i)=>b.classList.toggle('on',i===slide));
}
$('more').onclick=()=>mode(slide===2?1:0);
all('.choices button').forEach((b,i)=>b.onclick=()=>select(i));
$('left').onclick=()=>select(slide-1);$('right').onclick=()=>select(slide+1);
let start;
$('top').addEventListener('touchstart',e=>{start=e.touches.length===1?e.touches[0]:null},{passive:true});
$('top').addEventListener('touchend',e=>{
  if(!start)return;
  const end=e.changedTouches[0],x=start.clientX-end.clientX,y=start.clientY-end.clientY;
  if(Math.abs(x)>Math.max(58,Math.abs(y)*1.8))select(slide+Math.sign(x));
  start=null;
},{passive:true});
function menu(open){
  $('burger').setAttribute('aria-expanded',open);
  $('menu').classList.toggle('open',open);
}
$('burger').onclick=()=>menu(!$('menu').classList.contains('open'));
document.addEventListener('click',e=>{if(!e.target.closest('#burger'))menu(false)});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){menu(false);showEq(false)}});
for(let i=0;i<22;i++){
  const spark=document.createElement('i');
  spark.style.cssText='left:'+(32+Math.random()*65)+'%;top:'+(24+Math.random()*55)+'%;animation-delay:-'+Math.random()*7+'s';
  $('sparks').append(spark);
}
// Fictional instrumental previews. No tracks, lyrics, artwork or requests from the community database.
const pictures=['live.webp','voice.webp','crowd.webp'];
const songs=['Свет сцены','Синий час','Последний ряд'];
const lines=[
 ['Пока за кулисами тихо','Слышу, как дышит зал','Вспыхнет один прожектор','И я забуду слова','Ты подхватишь припев','Громче, чем все колонки','Я поймаю твой голос','Даже в последнем ряду'],
 ['Гаснет свет на платформе','И последний трамвай','Разрезает туман','Я рисую на стёклах','Всё, что вижу во сне','Синий час над рекой','Где-то там за мостом','Ты уже ждёшь меня'],
 ['Мне достался билет','На последний ряд','С этой высоты','Виден каждый огонь','Словно весь этот город','Помещается здесь','Между взмахом руки','И ударом барабана']
];
const notes=[[48,55,62,64,67,62,55,60,45,52,59,64,67,64,59,52],[50,57,65,69,62,65,57,53,46,53,60,65,62,57,53,50],[52,59,62,66,69,66,62,59,48,55,59,62,67,62,59,55]];
let current=0,ctx,source,started=0,position=0,filters=[],lineIndex=-1;
const length=32;
function artwork(){
  $('track').textContent=songs[current];
  $('sleeve').src=pictures[current];
  $('player').style.setProperty('--art','url('+pictures[current]+')');
  const box=document.createElement('div');
  lines[current].forEach((s,i)=>{
    const b=document.createElement('button');b.textContent=s;
    b.onclick=()=>{stop();position=i*4;play();update()};
    box.append(b);
  });
  $('words').replaceChildren(box);lineIndex=-1;update();
}
function syncText(n){
  if(lineIndex===n)return;
  lineIndex=n;
  const box=$('words').firstChild;
  const line=box.children[n];
  for(const b of box.children)b.setAttribute('aria-current',b===line);
  box.style.transform='translateY(-'+(line.offsetTop+line.offsetHeight/2)+'px)';
}
new ResizeObserver(()=>{lineIndex=-1;update()}).observe($('words'));
const likes=new Set();
let tab=0;
function mode(n){
  tab=n;
  all('.modes button').forEach((b,i)=>b.setAttribute('aria-pressed',i===n));
  all('.tabs button').forEach((b,i)=>b.setAttribute('aria-pressed',i===Number(n===1)));
  $('rows').replaceChildren();
  for(const i of n===1?[1,2]:[0,1,2]){
    const row=document.createElement('div');row.className='row';row.dataset.track=i;
    const label=n===2&&i===0?'Моя замена':i===0?'Без цензуры':n===1?'':'Загружен';
    row.innerHTML='<button><img alt=""><span></span></button>'+(label?'<span class="badge">'+label+'</span>':'')+'<time>0:32</time><button aria-label="Нравится"><svg><use href="#heart"/></svg></button>';
    row.querySelector('img').src=pictures[i];
    row.querySelector('button span').textContent=songs[i];
    const by=document.createElement('small');by.textContent='Северный эфир';row.querySelector('button span').append(by);
    row.firstChild.onclick=()=>toggle(i);
    const like=row.lastChild;
    like.setAttribute('aria-label','Нравится · '+songs[i]);
    like.setAttribute('aria-pressed',likes.has(i));
    like.onclick=()=>{if(likes.has(i))likes.delete(i);else likes.add(i);like.setAttribute('aria-pressed',likes.has(i))};
    $('rows').append(row);
  }
  refreshList();
}
function toggle(i){
  if(i===current){if(source)stop();else play()}
  else{change(i-current);if(!source)play()}
}
function refreshList(){
  for(const row of all('.row')){
    const i=+row.dataset.track,active=!!source&&current===i;
    row.classList.toggle('active',active);
    row.firstChild.setAttribute('aria-label',(active?'Пауза · ':'Слушать · ')+songs[i]);
  }
  $('listen').innerHTML=source?'Ⅱ　Пауза':'<svg><use href="#playicon"/></svg>Слушать';
}
$('listen').onclick=()=>toggle(source?current:tab===1?1:0);
all('.modes button,.tabs button').forEach((b,i)=>b.onclick=()=>mode(i%3));
function showEq(open){$('eq').hidden=!open;$('mix').setAttribute('aria-expanded',open)}
$('mix').onclick=()=>showEq($('eq').hidden);
const knobs=all('#eq input');
function equalize(){filters.forEach((f,i)=>f.gain.setTargetAtTime(+knobs[i].value,ctx.currentTime,.01))}
knobs.forEach(k=>k.oninput=equalize);
$('reset').onclick=()=>{knobs.forEach(k=>k.value=0);equalize()};
function init(){
  ctx=new AudioContext();
  filters=[120,1100,4800].map((freq,i)=>{
    const f=ctx.createBiquadFilter();f.type=['lowshelf','peaking','highshelf'][i];f.frequency.value=freq;return f;
  });
  const volume=ctx.createGain();volume.gain.value=.45;
  filters[0].connect(filters[1]).connect(filters[2]).connect(volume).connect(ctx.destination);equalize();
}
function synth(){
  const rate=24000,b=ctx.createBuffer(2,rate*length,rate),notes=notes[current];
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
  refreshList();document.body.classList.remove('playing');
  $('play').setAttribute('aria-label','Воспроизвести демо');
  $('play').querySelector('path').setAttribute('d','M7 4v16l13-8z');
}
let buffer;
function play(){
  if(!ctx)init();ctx.resume();
  buffer??=synth();
  source=ctx.createBufferSource();source.buffer=buffer;source.connect(filters[0]);
  if(position>=length)position=0;
  started=ctx.currentTime-position;source.start(0,position);
  source.onended=()=>change(1);
  refreshList();document.body.classList.add('playing');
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
  const fraction=Math.min(1,source?(ctx.currentTime-started)/length:position/length);
  $('time').textContent='0:'+String(Math.floor(32*fraction)).padStart(2,'0');
  syncText(Math.min(7,Math.floor(fraction*8)));
  $('progress').value=fraction*1000;
  $('progress').style.setProperty('--p',fraction*100+'%');
}
let resume=false;
$('progress').oninput=()=>{resume=resume||!!source;stop();position=length*$('progress').value/1000;update();};
$('progress').onchange=()=>{if(resume)play();resume=false;};
setInterval(()=>{if(source&&!document.hidden)update();},100);
artwork();mode(0);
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
