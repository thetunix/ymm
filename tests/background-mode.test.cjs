// Run the actual player handlers with delayed image callbacks, not a replica.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'../public/js/app.js'),'utf8');
const nodes=new Map();
function node(id){
  if(!nodes.has(id)){
    const classes=new Set();
    nodes.set(id,{style:{setProperty(){},removeProperty(){}},classList:{
      toggle(name,on){if(on)classes.add(name);else classes.delete(name);},
      remove(...names){names.forEach(name=>classes.delete(name));},
      contains:name=>classes.has(name)
    },setAttribute(){}});
  }
  return nodes.get(id);
}
let mode=0,track={id:1,cover:'first',title:'First'},callbacks=[],auraUpdates=0;
const noop=()=>{};
const context={$:node,window:{},document:{getElementById:node},desktopPlayer:false,getSetting:()=>mode,
  cur_track:()=>track,fullCover:t=>t.cover,plCoverUrl:u=>u,
  artColor:(u,cb)=>callbacks.push(cb),scheduleMobileAura:()=>auraUpdates++,
  getPlayerSurface:()=>[100,100,100],getMobilePlayerColor:()=> 'rgb(100,100,100)',
  getMobileWaveAccent:()=> 'rgb(200,200,200)',getSafePlayerBackground:()=> 'rgb(100,100,100)',
  currentArtistId:()=>'',lyricsShown:()=>false,toast:noop,
  setSetting:(key,value)=>{mode=value;context.syncFullBackgroundMode();}
};
for(const name of ['refreshPlaybackModeButtons','refreshPlaybackProgress','applyLySourceForTrack','setBarTitle','setFullTitle',
  'setFullArtists','setBarArtists','prepareCoverSwipeArrival','updateFullArtistAvatar','updateMediaSession','reflectLike','invalidateMobileGlass'])context[name]=noop;
vm.createContext(context);
vm.runInContext(source.slice(source.indexOf('var trackCoverFallback='),source.indexOf('function trackRow(')),context);
vm.runInContext(source.slice(source.indexOf('var fullPlayerColorRequest='),source.indexOf('function markPlaying(')),context);
vm.runInContext(source.slice(source.indexOf('function cycleMobileFsMode('),source.indexOf('function openSet(')),context);
const glow=()=>node('full').classList.contains('fs-glow-mode');
context.updateNow();
context.onCoverTap();assert.equal(glow(),true,'mode applies before image loads');
callbacks.shift()('rgb(210,210,210)',false);assert.equal(glow(),true,'failed measurement cannot cancel mode');
for(let i=0;i<20;i++){context.onCoverTap();assert.equal(glow(),mode===1);}
context.updateNow();assert.equal(glow(),true,'metadata refresh retains selected mode');
const stale=callbacks.shift();
track={id:2,cover:'second',title:'Second'};context.updateNow();
context.onCoverTap();assert.equal(glow(),false);
stale('rgb(255,0,0)',true);assert.equal(glow(),false,'stale callback cannot restore old mode');
callbacks.shift()('rgb(0,0,255)',true);assert.equal(glow(),false,'current callback respects latest selection');
track={id:3,cover:'',title:'No cover'};context.updateNow();
context.onCoverTap();assert.equal(glow(),true,'missing artwork does not disable switching');
assert.equal(node('fcov').src,'/img/track-fallback.png');
assert.equal(node('bcov').src,'/img/track-fallback.png');
context.onCoverTap({target:{closest:()=>({})}});assert.equal(glow(),true,'overlay controls do not switch background');
assert.ok(auraUpdates>0);
assert.doesNotMatch(source,/fullPlayerColorReady/);
console.log('background mode: delayed/failed/missing artwork, rapid clicks, refresh, stale callbacks PASS');
const nearWhite = () => node('full').classList.contains('near-white-lyrics');
for (const [rgb, surface, measured, expected] of [
  ['rgb(246,245,241)', [222,222,222], true, true],
  ['rgb(172,162,82)', [172,162,82], true, false],
  ['rgb(186,159,136)', [186,168,152], true, false],
  ['rgb(220,204,192)', [220,220,220], true, false],
  ['rgb(210,204,205)', [210,210,210], true, true],
  ['rgb(210,210,210)', [210,210,210], false, true],
  ['rgb(185,185,185)', [185,185,185], true, false],
]) {
  track = {id: 4, cover: rgb, title: 'Contrast'};
  context.getPlayerSurface = () => surface;
  context.updateNow();
  assert.equal(nearWhite(), false, 'clear previous contrast while loading');
  callbacks.shift()(rgb, measured);
  assert.equal(nearWhite(), expected, rgb);
}
const css=fs.readFileSync(require.resolve('../public/css/app.css'),'utf8');
assert.match(css, /#full\.lyon\.fs-glow-mode\.near-white-lyrics #lyscroll \.ly-line\s*\{\s*color:#19191c/);
