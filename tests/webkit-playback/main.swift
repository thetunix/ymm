import AppKit
import WebKit

// Actual WebKit media playback against the packaged UI and a generated WAV.
// Native-session messages are fixtures; this is not a physical iPhone test.
let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let config = WKWebViewConfiguration()
config.mediaTypesRequiringUserActionForPlayback = []
guard let uiPort = UInt16(ProcessInfo.processInfo.environment["YMM_WEBKIT_UI_PORT"] ?? ""),
      let mediaPort = UInt16(ProcessInfo.processInfo.environment["YMM_WEBKIT_MEDIA_PORT"] ?? ""),
      uiPort > 0, mediaPort > 0, uiPort != mediaPort else {
    fatalError("WebKit fixture needs two distinct loopback ports")
}
let setup = "window.__fixtureMediaOrigin='http://127.0.0.1:\(mediaPort)';\n" + #"""
window.__pageErrors=[];window.addEventListener('error',e=>__pageErrors.push(e.message));window.addEventListener('unhandledrejection',e=>__pageErrors.push(String(e.reason)));
window.__nativeActivations=0;
window.ymmIOS={audioRoutes:true,audioSessionOwner:'webkit',nativeGlass:false,appVersion:'WebKit fixture',haptic(){},chrome(){},notify(){},audioRoute(){},routePicker(){},activateAudio(id){
  window.__nativeActivations++;
  setTimeout(()=>window.dispatchEvent(new CustomEvent('ymm-audio-session',{detail:{type:'activated',id,ok:true}})),0);
}};
localStorage.setItem('ymm.setting.audioFade','0');
localStorage.setItem('ymm.setting.restorePlayback','0');
const originalFetch=window.fetch.bind(window);
window.fetch=function(input,options){
  const path=new URL(typeof input==='string'?input:input.url,location.href).pathname;
  if(!path.startsWith('/api/'))return originalFetch(input,options);
  let body={ok:true,items:[],ids:[],blocks:[],albums:[],artists:[],playlists:[],pins:[]};
  if(path==='/api/me')body={ok:true,me:{uid:'webkit-fixture',name:'Fixture',admin:false},stats:{},pending:0};
  if(path==='/api/album')body={ok:true,album:{id:'12',title:'МРАЗЬ, ГНИДА',artist:'дмитрий уткин',artistId:'55',year:2026,cover:location.origin+'/album-cover.svg',artistCover:location.origin+'/album-cover.svg'},items:[{id:'900001',title:'МРАЗЬ',artist:'дмитрий уткин',durationMs:20000},{id:'900002',title:'ГНИДА',artist:'дмитрий уткин, dmtboy',durationMs:20000}]};
  if(path==='/api/artist/albums')body={ok:true,items:[{id:'13',title:'TEXTCORE',year:2026,cover:location.origin+'/album-cover.svg'}]};
  if(path==='/api/chart')body.chart={items:[]};
  if(path==='/api/vibe-shader')return originalFetch('/js/vibe-shader.json');
  return Promise.resolve(new Response(JSON.stringify(body),{status:200,headers:{'Content-Type':'application/json'}}));
};
"""#
config.userContentController.addUserScript(WKUserScript(source: setup, injectionTime: .atDocumentStart, forMainFrameOnly: true))
let web = WKWebView(frame: NSRect(x: 0, y: 0, width: 390, height: 844), configuration: config)
// Exercise the same iOS frontend branch; the engine is still macOS WKWebView.
web.customUserAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148"
let window = NSWindow(contentRect: web.frame, styleMask: [.titled], backing: .buffered, defer: false)
window.contentView = web
window.orderFrontRegardless()
web.load(URLRequest(url: URL(string: "http://127.0.0.1:\(uiPort)/app.html")!))
var stage = 0, ticks = 0, busy = false, pausedPosition = 0.0, traceInjected = false
func fail(_ message: String) -> Never { fputs("FAIL WebKit playback: \(message)\n", stderr); exit(1) }
let timer = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { _ in
    guard !busy else { return }
    ticks += 1
    if ticks > 90 { fail("timed out at stage \(stage)") }
    busy = true
    web.evaluateJavaScript("({ready:typeof me!=='undefined'&&!!me&&!!window.ymmEqualizer,position:typeof audio==='undefined'?0:audio.currentTime,paused:typeof audio==='undefined'?true:audio.paused,wanted:typeof playbackWanted==='undefined'?false:playbackWanted,error:typeof audio==='undefined'||!audio.error?0:audio.error.code,errors:window.__pageErrors||[],href:location.href,title:document.title,activations:window.__nativeActivations||0,fx:typeof playerFxContext==='undefined'||!playerFxContext?'none':playerFxContext.state,energy:window.__audioEnergy?window.__audioEnergy():0,fxBlocked:typeof playerFxStreamBlocked==='function'&&playerFxStreamBlocked(),continuity:!!window.__beforeForeground&&(audio===window.__beforeForeground&&playerFxContext===window.__beforeGraph&&!window.__wakeEvents.length),eqNeeds:!!window.ymmEqualizer&&ymmEqualizer.needsProcessing(),albumReady:!!document.querySelector('.album-page .album-title')})") { value, error in
        busy = false
        guard error == nil, let state = value as? [String: Any] else { if ticks % 10 == 0 { print("WebKit probe evaluation: \(String(describing: error))") }; return }
        if ticks % 10 == 0 { print("WebKit stage \(stage): \(state)") }
        let position = state["position"] as? Double ?? 0
        if stage == 0 && state["ready"] as? Bool == true {
            stage = 1
            web.evaluateJavaScript(#"""
            window.ymmDirect={};
            window.ymmDirectStream=()=>Promise.resolve(window.__fixtureMediaOrigin+'/fixture.wav');
            playQueue([{id:'900001',title:'WebKit fixture',artist:'Local test',durationMs:20000}],0);
            openFull(false);
            window.dispatchEvent(new CustomEvent('ymm-audio-session',{detail:{type:'route',id:'fixture-bt',name:'EW75',kind:'BluetoothA2DPOutput'}}));
            """#, completionHandler: nil)
        } else if stage == 1 && position >= 0.5 && !traceInjected {
            traceInjected = true
            web.takeSnapshot(with: nil) { image, _ in
                if let tiff = image?.tiffRepresentation, let bitmap = NSBitmapImageRep(data: tiff),
                   let png = bitmap.representation(using: .png, properties: [:]) {
                    try? png.write(to: URL(fileURLWithPath: "build/toolbar-preview.png"))
                }
            }
            web.evaluateJavaScript("""
            if(!IS_IOS)throw Error('wrong foreground branch');
            window.__beforeForeground=audio;window.__beforeGraph=playerFxContext;window.__wakeEvents=[];
            for(const type of ['pause','emptied','loadstart','seeking'])audio.addEventListener(type,()=>window.__wakeEvents.push(type),{once:true});
            for(let i=0;i<3;i++){window.dispatchEvent(new CustomEvent('ymm-audio-session',{detail:{type:'foreground',fromBackground:true}}));document.dispatchEvent(new Event('visibilitychange'));}
            [true,false,true,false,false].forEach(began=>window.dispatchEvent(new CustomEvent('ymm-audio-session',{detail:{type:'interruption',began,shouldResume:false}})));
            """, completionHandler: nil)
        } else if stage == 1 && position >= 1.5 && state["paused"] as? Bool == false {
            guard traceInjected, state["continuity"] as? Bool == true else { fail("foreground dropped an already playing WebKit output: \(state)") }
            stage = 2; pausedPosition = position
            web.evaluateJavaScript("pausePlayback()", completionHandler: nil)
        } else if stage == 2 {
            guard state["paused"] as? Bool == true, state["wanted"] as? Bool == false else { fail("user pause was undone") }
            stage = 3
            web.evaluateJavaScript("playbackWanted=true;for(let i=0;i<12;i++)requestAudioPlay();", completionHandler: nil)
        } else if stage == 3 && position > pausedPosition + 4 {
            guard state["paused"] as? Bool == false, state["error"] as? Int == 0,
                  (state["activations"] as? Int ?? 100) == 0 else { fail("play/activation loop: \(state)") }
            stage = 4; pausedPosition = position
            web.evaluateJavaScript("""
            Object.assign(ymmEqualizer.profile(),{enabled:true,preset:'flat',bands:[0,0,0,0,0,0]});
            if(ensurePlayerAudioFx()||playerFxContext!==null||ymmEqualizer.needsProcessing())throw Error('flat EQ must bypass');
            Object.assign(ymmEqualizer.profile(),{enabled:true,preset:'bass',bands:[5,3,0,-1,0,1]});
            ensurePlayerAudioFx();requestAudioPlay();
            window.__analyser=playerFxContext.createAnalyser();playerFxGain.connect(__analyser);
            window.__audioEnergy=()=>{const samples=new Float32Array(__analyser.fftSize);__analyser.getFloatTimeDomainData(samples);return Math.sqrt(samples.reduce((n,v)=>n+v*v,0)/samples.length);};
            true; // Return a serializable result to WKWebView, not the assigned function.
            """) { _, error in
                if let error = error { fail("activate nonflat EQ: \(error)") }
            }
        } else if stage == 4 && position > pausedPosition + 0.5 && state["fx"] as? String == "running" && (state["energy"] as? Double ?? 0) > 0.01 {
            stage = 5; pausedPosition = position
            web.evaluateJavaScript("playerFxContext.suspend()", completionHandler: nil)
        } else if stage == 5 && position > pausedPosition + 0.5 && state["fx"] as? String == "running" && (state["energy"] as? Double ?? 0) > 0.01 {
            stage = 6; pausedPosition = position
            web.evaluateJavaScript("openEqualizer();const toggle=document.getElementById('eqEnabled');toggle.checked=false;toggle.onchange();closeSheet();", completionHandler: nil)
        } else if stage == 6 && position > pausedPosition + 0.5 && state["fx"] as? String == "none" && state["paused"] as? Bool == false {
            stage = 7
            web.evaluateJavaScript("""
            Object.assign(ymmEqualizer.profile(),{enabled:true,preset:'bass',bands:[5,3,0,-1,0,1]});
            if(!ymmEqualizer.needsProcessing())throw Error('opaque-stream fallback requires a nonflat EQ profile');
            window.ymmDirectStream=()=>Promise.resolve(window.__fixtureMediaOrigin+'/no-cors.wav');
            playQueue([{id:'900002',title:'CDN without CORS',durationMs:20000}],0);
            """, completionHandler: nil)
        } else if stage == 7 && position > 1 && state["fx"] as? String == "none" && state["paused"] as? Bool == false {
            guard state["fxBlocked"] as? Bool == true, state["eqNeeds"] as? Bool == true else { fail("opaque-stream fallback must preserve active nonflat EQ profile") }
            stage = 8
            web.evaluateJavaScript("closeFull();history.pushState(null,'','#album/12');renderAlbum('12');", completionHandler: nil)
        } else if stage == 8 && state["albumReady"] as? Bool == true {
            stage = 9
            web.takeSnapshot(with: nil) { image, _ in
                if let tiff = image?.tiffRepresentation, let bitmap = NSBitmapImageRep(data: tiff), let png = bitmap.representation(using: .png, properties: [:]) {
                    try? png.write(to: URL(fileURLWithPath: "build/album-preview.png"))
                }
                print("PASS: playback, CORS fallback and rendered album interface")
                exit(0)
            }
        }
    }
}
app.run()

