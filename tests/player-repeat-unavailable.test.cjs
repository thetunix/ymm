const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync(require.resolve('../public/js/app.js'),'utf8');
const code=source.slice(source.indexOf('function finishQueue('),source.indexOf('async function startWaveContinuation()'));
function fixture(ids,failed,shuffle=false){
 const tracks=ids.map(id=>({id})),c=vm.createContext({
  queue:tracks.slice(),queueNatural:tracks.slice(),qi:tracks.length-1,repeat:1,shuffle,
  failedTrackIds:new Set(failed),cur_track:()=>c.queue[c.qi],
  shuffleArray:xs=>xs.slice().reverse(),playAt:i=>c.started=c.queue[i].id,pausePlayback:()=>c.paused=true,markPlaying(){},toast(){}
 });
 vm.runInContext(code,c);return c;
}
test('repeat-all wraps to an available track even when the first two have failed',()=>{
 const c=fixture(['a','b','c','d'],['a','b']);
 c.finishQueue(true);assert.equal(c.started,'c');
});
test('shuffle repeat prefers a different available recording, not another duplicate or a failed one',()=>{
 const c=fixture(['b','a','c','c'],['a'],true);
 c.finishQueue(true);assert.equal(c.started,'b');
});
test('when all fail, repeat-all stops without replacing the queue, shuffled or not',()=>{
 for(const shuffle of [true,false]){
  const c=fixture(['a','b'],['a','b'],shuffle),before=c.queue;
  c.finishQueue(true);assert.equal(c.started,undefined);assert.equal(c.paused,true);assert.equal(c.queue,before);
 }
});
test('a sole playable track can repeat even if the remaining entries are unavailable',()=>{
 const c=fixture(['bad','a'],['bad'],true);c.finishQueue(true);assert.equal(c.started,'a');
});
