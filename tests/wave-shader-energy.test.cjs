'use strict';
// Actual shipped shader scheduler with synthetic frame/timer/observer clocks.
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs');
const vm=require('node:vm');
const src=fs.readFileSync(require.resolve('../public/js/app.js'),'utf8');
const section=src.slice(src.indexOf('function homeShaderProgram('),src.indexOf('function loadHomeShaderSource('));
function fixture(){
  let now=0,id=0,draws=0,rect={width:390,height:300};
  const raf=new Map(),timers=new Map(),docListeners=new Map(),winListeners=new Map();
  let io,ro,disconnects=0,cleanups=0;
  const noop=()=>{};
  const gl=new Proxy({getShaderParameter:()=>true,getProgramParameter:()=>true,drawArrays(){draws++;},deleteProgram(){cleanups++;}}, {get(obj,key){return key in obj?obj[key]:noop;}});
  const canvas={isConnected:true,width:0,height:0,getContext:()=>gl,getBoundingClientRect:()=>rect,parentElement:{classList:{toggle(){}}}};
  const context={window:{addEventListener:(k,fn)=>winListeners.set(k,fn),removeEventListener:k=>winListeners.delete(k)},document:{hidden:false,addEventListener:(k,fn)=>docListeners.set(k,fn),removeEventListener:k=>docListeners.delete(k)},console,performance:{now:()=>now},Float32Array,
    requestAnimationFrame:fn=>{raf.set(++id,fn);return id;},cancelAnimationFrame:key=>raf.delete(key),setTimeout:(fn,delay)=>{timers.set(++id,{fn,at:now+delay});return id;},clearTimeout:key=>timers.delete(key),
    IntersectionObserver:class{constructor(fn){io=fn;}observe(){}disconnect(){disconnects++;}},ResizeObserver:class{constructor(fn){ro=fn;}observe(){}disconnect(){disconnects++;}}};
  vm.createContext(context);vm.runInContext(section,context);
  const shader=context.initHomeShader(canvas,'fixture');
  assert.ok(shader);
  function advance(ms){const end=now+ms;while(now<end){now=Math.min(now+1000/60,end);for(const [key,t] of [...timers])if(t.at<=now){timers.delete(key);t.fn();}const batch=[...raf];raf.clear();for(const [,cb] of batch)cb(now);}}
  return {shader,canvas,raf,timers,advance,draws:()=>draws,hidden:value=>{context.document.hidden=value;docListeners.get('visibilitychange')?.();},intersection:value=>io([{target:canvas,isIntersecting:value}]),resize:(width,height)=>{rect={width,height};ro();},cleanup:()=>[docListeners.size,winListeners.size,disconnects,cleanups]};
}
test('visible animated playing wave keeps normal cadence, hidden/offscreen stop with immediate recovery',()=>{
  const f=fixture();f.advance(60000);assert.ok(f.draws()>=1190&&f.draws()<=1500,f.draws());
  f.hidden(true);let n=f.draws();assert.equal(f.raf.size,0);f.advance(60000);assert.equal(f.draws(),n);
  f.hidden(false);f.advance(1000);assert.ok(f.draws()>n);f.intersection(false);n=f.draws();assert.equal(f.raf.size,0);f.advance(60000);assert.equal(f.draws(),n);
  f.intersection(true);f.advance(1000);assert.ok(f.draws()>n);f.shader.destroy();assert.equal(f.raf.size,0);assert.deepEqual(f.cleanup(),[0,0,2,1]);
});
test('static and paused waves settle then draw zero frames; color, resize, interaction and playback wake them',()=>{
  const f=fixture();f.shader.configure({motion:false});f.advance(4000);let n=f.draws();assert.ok(n>0);assert.equal(f.raf.size,0);f.advance(60000);assert.equal(f.draws(),n);
  f.shader.setColor('#335bd7');f.advance(4000);assert.ok(f.draws()>n);n=f.draws();f.advance(60000);assert.equal(f.draws(),n);
  f.resize(360,250);f.advance(100);assert.equal(f.draws(),n+1);assert.deepEqual([f.canvas.width,f.canvas.height],[360,250]);
  f.shader.configure({motion:false,lite:true});f.advance(4000);assert.deepEqual([f.canvas.width,f.canvas.height],[223,155]);
  f.shader.react();n=f.draws();f.advance(3000);assert.ok(f.draws()>n);assert.equal(f.timers.size,0);assert.equal(f.raf.size,0);
  f.shader.configure({motion:true});f.shader.setPlaying(false);f.advance(4000);n=f.draws();f.advance(60000);assert.equal(f.draws(),n);assert.equal(f.raf.size,0);
  f.shader.setPlaying(true);f.advance(1000);assert.ok(f.draws()>n);f.shader.react();assert.ok(f.timers.size>0);f.shader.destroy();assert.equal(f.timers.size,0);assert.equal(f.raf.size,0);
});
test('zero-size element does not spin and observer wakes renderer once sized',()=>{
  const f=fixture();f.resize(0,0);f.advance(1000);assert.equal(f.draws(),0);assert.equal(f.raf.size,0);f.resize(390,300);f.advance(1000);assert.ok(f.draws()>0);f.shader.destroy();
});
