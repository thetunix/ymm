const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../public/js/app.js'),'utf8');
function load(c,first,next){
  const start=source.indexOf(first),end=source.indexOf(next,start+first.length);
  assert.ok(start>=0&&end>start);
  vm.runInContext(source.slice(start,end),c);
}
function ctx(){
  const initial=['a','b','c','d'].map(id=>({id}));
  const c=vm.createContext({
    queue:initial.slice(),queueNatural:initial.slice(),qi:0,waveMode:false,
    queuePager:null,queuePagePending:null,queueLoadToken:0,queueAllLoader:null,queueAllPromise:null,
    shuffle:false,saveLast(){},preloadNext(){},refreshShuffleButtons(){},toast(){},
    cur_track:()=>c.queue[c.qi],
    $:()=>({classList:{contains:()=>false}})
  });
  load(c,'function shuffleArray(', 'async function loadFullShuffleQueue(');
  c.refreshShuffleButtons=()=>{};
  load(c,'async function loadFullShuffleQueue(', 'function playQueue(');
  load(c,'function queueChanged(', 'const artistAvatarCache=');
  load(c,'function toggleShuffle()', 'function toggleRepeat()');
  return c;
}
const ids=items=>Array.from(items,t=>t.id);
test('manual moves, removal, play-next and append survive a shuffle round trip',()=>{
  const c=ctx();
  c.queueMove(3,1); c.queueRemove(2);
  c.enqueueNext({id:'x'});c.enqueueEnd({id:'y'});
  const expected=['a','x','d','c','y'];
  assert.deepEqual(ids(c.queue),expected);
  c.toggleShuffle();c.toggleShuffle();
  assert.deepEqual(ids(c.queue),expected);
  assert.equal(c.cur_track().id,'a');
});
test('shuffle edits do not resurrect removed duplicates or lose manual additions',()=>{
  const c=ctx(),first={id:'b',occurrence:1},second={id:'b',occurrence:2};
  c.queue=[c.queue[0],first,second,c.queue[2],c.queue[3]];
  c.queueNatural=c.queue.slice();
  c.toggleShuffle();
  c.queueRemove(c.queue.indexOf(second));
  c.enqueueNext({id:'x'});c.enqueueEnd({id:'y'});
  c.toggleShuffle();
  assert.deepEqual(ids(c.queue),['a','x','b','c','d','y']);
  assert.ok(c.queue.includes(first));
  assert.ok(!c.queue.includes(second));
});
test('clear while full shuffle is loading stays cleared',async()=>{
  const c=ctx(),all=c.queue.slice();let resolve;
  c.shuffle=true;
  c.queueAllLoader=()=>new Promise(r=>resolve=r);
  const pending=c.loadFullShuffleQueue(0);
  await Promise.resolve();
  c.queueClearNext(); resolve(all); await pending;
  c.toggleShuffle();
  assert.deepEqual(ids(c.queue),['a']);
});
test('editing a custom queue keeps the remaining pager but invalidates a late catalog snapshot',async()=>{
  const c=ctx(),all=c.queue.slice();let resolve;
  c.shuffle=true;
  const pager=async()=>[{id:'page2'}];c.queuePager=pager;
  c.queueAllLoader=()=>new Promise(r=>resolve=r);
  const pending=c.loadFullShuffleQueue(0);
  await Promise.resolve();
  c.queueRemove(1);c.enqueueNext({id:'x'}); resolve(all);await pending;
  assert.equal(c.queuePager,pager);
  assert.deepEqual(ids(c.queue),['a','x','c','d']);
});
test('invalid drop indices cannot move or delete the current track',()=>{
  const c=ctx();
  c.queueMove(NaN,2);c.queueRemove(NaN);
  assert.deepEqual(ids(c.queue),['a','b','c','d']);
  assert.equal(c.cur_track().id,'a');
});
test('Play Album Next in an empty queue starts its first track and keeps the album order',async()=>{
  for(const atEnd of [false,true]){
    const c=ctx(),record=c.queue.slice();
    c.queue=[];c.queueNatural=[];c.qi=-1;
    const playAt=i=>{c.qi=i;c.started=c.queue[i]?.id;};
    c.playAt=playAt;
    c.playQueue=(items,i)=>{c.queue=items.slice();c.queueNatural=c.queue.slice();playAt(i);};
    c.albumBundle=async()=>({items:record});
    load(c,'async function queueAlbum(', 'async function toggleAlbumPin(');
    await c.queueAlbum('fixture',atEnd);
    assert.equal(c.started,'a');
    assert.deepEqual(ids(c.queue),['a','b','c','d']);
  }
});
test('adding a whole album next updates the queue once, in order, even while shuffled',async()=>{
  const c=ctx();let saves=0;c.saveLast=()=>saves++;
  c.shuffle=true;c.queue=[c.queue[0],c.queue[2],c.queue[1],c.queue[3]];
  c.albumBundle=async()=>({items:[{id:'x'},{id:'y'}]});
  load(c,'async function queueAlbum(', 'async function toggleAlbumPin(');
  await c.queueAlbum('fixture',false);
  assert.deepEqual(ids(c.queue),['a','x','y','c','b','d']);
  assert.deepEqual(ids(c.queueNatural),['a','x','y','b','c','d']);
  assert.equal(saves,1);
});
test('paged playlists retain repeated entries; other pagers still deduplicate',async()=>{
  for(const preserveDuplicates of [true,false]){
    const c=ctx(),first={id:'repeat'},second={id:'repeat'},last={id:'unique'};
    c.items=[first];c.options={preserveDuplicates};
    c.queue=c.items.slice();c.queueNatural=c.queue.slice();
    c.state={loadMore:async()=>c.items.push(second,last)};
    load(c,'items._createPager=()=>{',"if(typeof IntersectionObserver==='function')");
    c.queuePager=c.items._createPager();
    load(c,'function prefetchQueuePage()', 'function playAt(i)');
    await c.prefetchQueuePage();
    assert.deepEqual(ids(c.queue),preserveDuplicates?['repeat','repeat','unique']:['repeat','unique']);
    if(preserveDuplicates)assert.equal(c.queue[1],second);
  }
});
