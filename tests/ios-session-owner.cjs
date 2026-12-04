'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const app=fs.readFileSync(path.join(root,'public/js/app.js'),'utf8');
const equalizer=fs.readFileSync(path.join(root,'public/js/equalizer.js'),'utf8');
const native=fs.readFileSync(path.join(root,'ios/Sources/AppDelegate.swift'),'utf8');
const listeners={},log=[];let nativeActivations=0,pauses=0,plays=0,typeWrites=0,sessionListener;
const audio={paused:false,ended:false,pause(){this.paused=true;pauses++;}};
const session={state:'active',_type:'auto',get type(){return this._type;},set type(value){this._type=value;typeWrites++;},addEventListener(type,fn){sessionListener=fn;}};
const ctx={window:{ymmIOS:{audioRoutes:true,audioSessionOwner:'webkit',activateAudio(){nativeActivations++;}},closeSheet(){},addEventListener(type,fn){listeners[type]=fn;}},
 document:{addEventListener(){}},navigator:{audioSession:session},localStorage:{getItem:()=>null},audio,IS_IOS:true,iosAudioSessionBound:false,audioInterrupted:false,playbackWanted:true,audioRecoverTimer:0,audioWaitTimer:0,audioRecoverCount:0,
 Promise,Map,Number,String,JSON,Float32Array,setTimeout,clearTimeout,recordAudioEvent:(type,detail)=>log.push({type,detail}),
 cancelPlayerFade(){},rebuildPlayerAudio(){throw Error('host notifications must not rebuild WebKit audio');},
 pausePlayback(){ctx.playbackWanted=false;audio.pause();},requestAudioPlay(){plays++;},toast(){}};
vm.createContext(ctx);vm.runInContext(equalizer,ctx);
const send=value=>listeners['ymm-audio-session']({detail:value});
// Sequence from the failure: a ready, error-free track is followed by host
// interruption began/ended-without-resume, including a late ended notification.
for(const began of [true,false,true,false,false,true,false]){
 send({type:'interruption',began,shouldResume:false});
 send({type:'session-observed',began,shouldResume:false});
}
send({type:'reset'});send({type:'foreground',interrupted:false});
assert.equal(pauses,0);assert.equal(plays,0);assert.equal(ctx.playbackWanted,true);assert.equal(ctx.audioInterrupted,false);
vm.runInContext(app.slice(app.indexOf('function ensureIOSAudioSession(){'),app.indexOf('function setupMS(){')),ctx);
ctx.ensureIOSAudioSession();ctx.ensureIOSAudioSession();
assert.equal(typeWrites,1,'declare WebKit playback category once');
session.state='interrupted';audio.paused=true;sessionListener();assert.equal(ctx.audioInterrupted,true);
session.state='active';sessionListener();assert.equal(plays,1,'resume only a WebKit-observed interruption');
sessionListener();assert.equal(plays,1,'ordinary active notifications cannot trigger play loops');
session.state='interrupted';sessionListener();ctx.playbackWanted=false;
session.state='active';sessionListener();assert.equal(plays,1,'never undo a user pause');
assert(native.includes("audioSessionOwner: 'native'"),'IPA uses native audio owner');
assert(native.includes('directAPI.player.interruption('),'interruptions go to the native player');
assert(!native.includes('emitAudio(["type": "interruption"'),'host interruption is diagnostic only');
(async()=>{await ctx.window.ymmEqualizer.activate();assert.equal(nativeActivations,0);
 console.log('PASS: real-device interruption sequence cannot pause WebKit; browser interruption resume and user pause preserved; zero host activation');
})().catch(e=>{console.error(e);process.exitCode=1;});
