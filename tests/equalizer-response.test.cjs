'use strict';
// Numeric transfer-function checks: no oscillator, media data, rendering or audio output.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const box={localStorage:{getItem(){return null}},document:{addEventListener(){}},navigator:{},window:{addEventListener(){},closeSheet(){}}};
vm.runInNewContext(fs.readFileSync(require('node:path').join(__dirname,'../public/js/equalizer.js'),'utf8'),box);
const eq=box.window.ymmEqualizer,p=eq.profile(),fc=[60,170,350,1000,3500,10000],tau=2*Math.PI;
function fakeCtx(rate){const param=v=>({value:v,cancelScheduledValues(){},setValueAtTime(){},linearRampToValueAtTime(){}});return {sampleRate:rate,currentTime:0,
  createGain(){return {gain:param(1),connect(){}}},createBiquadFilter(){return {gain:param(0),frequency:param(350),Q:param(1),connect(){}}}};}
// Independent normalized second-order z-transform, not production's cos-difference formula.
function coeff(bands,rate){return bands.map((d,i)=>{const a=10**(d/40),w=tau*fc[i]/rate,alpha=Math.sin(w)/2,k=-2*Math.cos(w);
 return {b:[1+alpha*a,k,1-alpha*a],a:[1+alpha/a,k,1-alpha/a]};});}
function ref(c,hz,rate){const w=tau*hz/rate,x=[Math.cos(w),Math.cos(2*w),-Math.sin(w),-Math.sin(2*w)];
 const power=v=>(v[0]+v[1]*x[0]+v[2]*x[1])**2+(v[1]*x[2]+v[2]*x[3])**2;
 return c.reduce((sum,b)=>sum+10*Math.log10(power(b.b)/power(b.a)),0);}
let regr=0,steps=0,maxError=0,maxHeadroomError=0,seed=93;
const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/0x100000000;};
for(const rate of [44100,48000,96000]){
 const initial=fakeCtx(rate);eq.attach(initial,{connect(){}},{});
 let cases=[[0,0,0,0,0,0],[5,3,0,-1,0,1],[-2,-1,1,3,2,0],[3,2,-1,-1,2,3],[4,2,0,-1,2,3],[1,1,0,0,-2,-3],Array(6).fill(-12),Array(6).fill(12),[12,-12,12,-12,12,-12]];
 for(let i=0;i<42;i++)cases.push(Array.from({length:6},()=>Math.floor(rand()*25)-12));
 for(const bands of cases){
  Object.assign(p,{enabled:true,bands});const r=eq.response(),c=coeff(bands,rate);let peak=0;
  for(let i=0;i<=2048;i++){const f=i?1*((rate/2)**(i/2048)):0,raw=ref(c,f,rate),out=r.at(f);
   maxError=Math.max(maxError,Math.abs(out-(raw-r.peakDb)));assert.ok(out<=.00001,'boost is compensated '+out);peak=Math.max(peak,raw);steps++;
  }
  maxHeadroomError=Math.max(maxHeadroomError,Math.abs(r.peakDb-peak));assert.ok(r.peakDb>=peak-.000001&&r.peakDb-peak<.004);
  if(bands.every(n=>n<=0))assert.equal(r.peakDb,0,'cuts must not reduce the entire mix');
  p.limiter=false;const direct=eq.response();
  assert.equal(direct.peakDb,0);
  [20,60,170,350,1000,3500,10000,20000].forEach(f=>assert.ok(Math.abs(direct.at(f)-ref(c,f,rate))<.000001));
  p.limiter=true;
  p.enabled=false;assert.equal(eq.needsProcessing(),false);assert.equal(eq.response().at(1000),0);regr++;
 }
}
assert.ok(maxError<.000001);
console.log('PASS:',regr,'curves /',steps,'frequency checks; max independent biquad error',maxError.toExponential(3),'dB; peak error vs dense grid',maxHeadroomError.toFixed(5),'dB');
