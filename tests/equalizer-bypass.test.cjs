'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const path=require('node:path');
let timers=new Map(),seq=0,allocated=0,blocked=false;
function tick(ctx,t){ctx.currentTime=t;for(const [id,fn] of [...timers]){timers.delete(id);fn();}}
function param(value){return {value,cancelScheduledValues(){},setValueAtTime(v){this.value=v;},linearRampToValueAtTime(v){this.value=v;}};}
function node(){return {connections:new Set(),connect(n){this.connections.add(n);},disconnect(n){if(n)this.connections.delete(n);else this.connections.clear();}};}
const ctx={sampleRate:48000,currentTime:0,state:'running',createGain(){return {...node(),gain:param(1)}},createBiquadFilter(){allocated++;return {...node(),gain:param(0),frequency:param(0),Q:param(1)}}};
const box={localStorage:{getItem(){return null}},document:{addEventListener(){}},navigator:{},window:{addEventListener(){},closeSheet(){}},playerFxStreamBlocked:()=>blocked,setTimeout(fn){timers.set(++seq,fn);return seq;},clearTimeout(id){timers.delete(id);}};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../public/js/equalizer.js'),'utf8'),box);
const eq=box.window.ymmEqualizer,p=eq.profile(),src=node(),dest=node();
eq.attach(ctx,src,dest);assert.equal(allocated,0);assert.ok(src.connections.has(dest));
Object.assign(p,{enabled:true,bands:[0,0,0,0,0,0]});eq.apply();assert.equal(allocated,0);
p.bands[0]=6;eq.apply();assert.equal(allocated,6);assert.ok(!src.connections.has(dest));assert.equal(src.connections.size,1);
ctx.currentTime=1;p.enabled=false;eq.apply();assert.equal(timers.size,1);tick(ctx,1.005);assert.equal(timers.size,1);assert.ok(!src.connections.has(dest),'retire only after neutralisation');
p.enabled=true;eq.apply();assert.equal(timers.size,0,'rapid re-enable does not drop active graph');assert.equal(allocated,6);
ctx.currentTime=2;p.enabled=false;eq.apply();tick(ctx,2.1);assert.equal(timers.size,0);assert.ok(src.connections.has(dest));assert.equal(src.connections.size,1);
p.enabled=true;eq.apply();assert.equal(allocated,12);assert.equal(src.connections.size,1);
blocked=true;eq.apply();assert.equal(timers.size,1);tick(ctx,3);assert.ok(src.connections.has(dest));
blocked=false;eq.apply();assert.ok(!src.connections.has(dest));p.enabled=false;eq.apply();eq.detach();assert.equal(timers.size,0);
console.log('PASS: no neutral filters allocated, active cascade, ramp-safe dry bypass, rapid change, blocked stream, cleanup');
