#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{fs, io::Write, path::{Path, PathBuf}, process::{Child, Command, Stdio}, sync::Mutex, thread, time::{Duration, Instant, SystemTime, UNIX_EPOCH}};
use serde_json::{json, Value};
use tauri::{Manager, State, WebviewWindow, WebviewWindowBuilder, WebviewUrl, RunEvent, window::{Color, Effect, EffectsBuilder}};
#[cfg(windows)]
use std::os::windows::process::CommandExt;

mod deep_links;
#[cfg(windows)]
mod local_export;

#[cfg(windows)]
mod release_update;

// An explicit absolute profile keeps portable/QA launches away from the installed app's
// preferences, startup logs, audio data and WebView2 storage. Default behavior is unchanged.
fn isolated_profile_dir() -> Option<PathBuf> {
    std::env::var_os("YMM_ISOLATED_PROFILE_DIR").filter(|p| !p.is_empty()).map(PathBuf::from)
}
fn log_path()->PathBuf {
    if let Some(dir) = isolated_profile_dir() {
        return if dir.is_absolute() { dir.join("startup.log") } else { std::env::temp_dir().join("ymm-invalid-profile.log") };
    }
    std::env::var_os("LOCALAPPDATA").map(PathBuf::from).unwrap_or_else(std::env::temp_dir).join("YMM-Rust-Preview").join("startup.log")
}
fn startup(message: impl std::fmt::Display) {
    let path=log_path();
    if let Some(dir)=path.parent(){let _=fs::create_dir_all(dir);}
    if let Ok(mut file)=fs::OpenOptions::new().create(true).append(true).open(path){
        let now=SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs();
        let _=writeln!(file,"[{now}] {message}");
    }
}
struct Desktop {
    child: Mutex<Option<Child>>,
    data: PathBuf,
    prefs: PathBuf,
    values: Mutex<Value>,
}
impl Desktop {
    fn stop(&self) {
        if let Ok(mut guard) = self.child.lock() {
            if let Some(mut child) = guard.take() { let _ = child.kill(); let _ = child.wait(); }
        }
    }
    fn save(&self, value: &Value) -> Result<(), String> {
        fs::write(&self.prefs, serde_json::to_vec_pretty(value).map_err(err)?).map_err(err)
    }
}
impl Drop for Desktop { fn drop(&mut self) { self.stop(); } }
fn err(e: impl std::fmt::Display) -> String { e.to_string() }
fn read(path: &Path) -> Value {
    fs::read(path).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_else(||json!({}))
}
fn info(dir: &Path) -> Value {
    let count = |file: &str| read(&dir.join(file)).as_object().map(|m|m.len()).unwrap_or(0);
    json!({"path":dir.to_string_lossy(),"exists":dir.exists(),"sessions":count("sessions.json"),"replacements":count("replacements.json"),"renames":count("renames.json"),"covers":count("covers.json"),"uploads":count("uploads.json")})
}
fn material(win: &WebviewWindow, mode: u64) -> Result<(), String> {
    let color = if mode == 0 { Color(0,0,0,255) } else { Color(0,0,0,0) };
    win.set_background_color(Some(color)).map_err(err)?;
    if mode == 0 { win.set_effects(None).map_err(err)?; }
    else { win.set_effects(EffectsBuilder::new().effect(if mode == 2 {Effect::Mica} else {Effect::Acrylic}).build()).map_err(err)?; }
    Ok(())
}
fn zoom(win: &WebviewWindow, pref: &Value) -> Result<Value,String> {
    let scale = win.scale_factor().map_err(err)?;
    let size = win.inner_size().map_err(err)?;
    let auto = ((size.width as f64 / scale / 1164.0).clamp(1.0,1.75)*100.0).round()/100.0;
    let monitor = win.current_monitor().map_err(err)?;
    let (width,height) = monitor.as_ref().map(|m|(m.size().width,m.size().height)).unwrap_or((size.width,size.height));
    let key = format!("{width}x{height}@{scale}");
    let saved = &pref["zoom"][&key];
    let fixed = saved["fixed"].as_f64().unwrap_or(auto).clamp(0.5,3.0);
    let mode = if saved["mode"] == "fixed" {"fixed"} else {"auto"};
    Ok(json!({"key":key,"label":format!("{width} × {height}"),"width":width,"height":height,"scaleFactor":scale,"automatic":auto,"fixed":fixed,"mode":mode,"applied":if mode=="fixed" {fixed}else{auto}}))
}
fn sync(win: &WebviewWindow,pref:&Value) -> Result<Value,String>{
    let z=zoom(win,pref)?;
    win.set_zoom(z["applied"].as_f64().unwrap_or(1.0)).map_err(err)?;
    Ok(json!({"maximized":win.is_maximized().map_err(err)?,"fullscreen":win.is_fullscreen().map_err(err)?,"zoom":z["applied"],"zoomInfo":z}))
}
fn set_memory_target(window:&WebviewWindow,low:bool) -> Result<(),String>{
    #[cfg(windows)]
    window.with_webview(move |webview| {
        use windows_core::Interface;
        use webview2_com::Microsoft::Web::WebView2::Win32::{
            ICoreWebView2_19,COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
        };
        // Unsupported WebView2 runtimes simply keep the normal target.
        unsafe {
            if let Ok(core)=webview.controller().CoreWebView2(){
                if let Ok(memory)=core.cast::<ICoreWebView2_19>(){
                    let _=memory.SetMemoryUsageTargetLevel(if low {COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW}else{COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL});
                }
            }
        }
    }).map_err(err)?;
    Ok(())
}
fn owned(url:&tauri::Url)->bool { url.scheme()=="http" && url.host_str()==Some("127.0.0.1") && url.port()==Some(18770) }
#[cfg(windows)]
fn valid_share_clipboard_url(value: &str) -> bool {
    if value.len() > 256 || !value.bytes().all(|b| b.is_ascii_graphic()) { return false; }
    let Ok(url) = tauri::Url::parse(value) else { return false };
    if url.as_str() != value || url.scheme() != "https" || url.username() != "" || url.password().is_some() ||
       url.port().is_some() || url.fragment().is_some() { return false; }
    fn id(value: &str, custom: bool) -> bool {
        let v = if custom { value.strip_prefix('u').unwrap_or(value) } else { value };
        !v.is_empty() && v.len() <= 20 && !v.starts_with('0') && v.bytes().all(|b| b.is_ascii_digit())
    }
    let path: Vec<&str> = url.path().split('/').skip(1).collect();
    match (url.host_str(), path.as_slice(), url.query()) {
        (Some("ymm-share.vercel.app"), ["t", track], None) => id(track,true),
        (Some("ymm-share.vercel.app"), ["t", track, key], None) =>
            id(track,true) && key.len() == 12 && key.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_'),
        (Some("thetunix.github.io"), ["ymm", "t", track, ""], None) => id(track,true),
        (Some("thetunix.github.io"), ["ymm", "t", ""], Some(query)) =>
            query.strip_prefix("id=").is_some_and(|track| id(track,true)),
        (Some("music.yandex.ru"), ["track", track], None) => id(track,false),
        (Some("music.yandex.ru"), ["album", album, "track", track], None) => id(album,false) && id(track,false),
        _ => false,
    }
}
#[cfg(all(test,windows))]
#[test]
fn share_clipboard_only_accepts_generated_links(){
    for valid in [
        "https://ymm-share.vercel.app/t/91340238",
        "https://ymm-share.vercel.app/t/u123/A1b2C3d4E5_f",
        "https://thetunix.github.io/ymm/t/?id=91340238",
        "https://thetunix.github.io/ymm/t/u123/",
        "https://music.yandex.ru/album/88/track/91340238",
        "https://music.yandex.ru/track/91340238",
    ] { assert!(valid_share_clipboard_url(valid), "{valid}"); }
    for invalid in [
        "https://evil.example/t/1",
        "http://ymm-share.vercel.app/t/1",
        "https://ymm-share.vercel.app:443/t/1",
        "https://ymm-share.vercel.app/t/../t/1",
        "https://ymm-share.vercel.app/t/1?secret=token",
        "https://thetunix.github.io/ymm/t/?id=1&token=x",
        "https://thetunix.github.io/ymm/t/?id=0",
        "https://music.yandex.ru/track/u1",
        "https://music.yandex.ru/track/1\n",
    ] { assert!(!valid_share_clipboard_url(invalid), "{invalid}"); }
}
#[cfg(windows)]
fn copy_share_link(value: String) -> Result<(), String> {
    // Clipboard is an OS resource; serialize brief attempts across webview calls
    // and retry transient ownership contention without blocking the UI thread.
    static COPY_LOCK: Mutex<()> = Mutex::new(());
    let _guard = COPY_LOCK.lock().map_err(err)?;
    let mut last = String::new();
    for _ in 0..5 {
        match arboard::Clipboard::new().and_then(|mut clipboard| clipboard.set_text(value.as_str())) {
            Ok(()) => return Ok(()),
            Err(error) => last = error.to_string(),
        }
        thread::sleep(Duration::from_millis(25));
    }
    Err(last)
}
#[tauri::command]
async fn desktop(window:WebviewWindow, state:State<'_,Desktop>, action:String, payload:Option<Value>, update_progress:Option<tauri::ipc::JavaScriptChannelId>, deep_link_channel:Option<tauri::ipc::JavaScriptChannelId>)->Result<Value,String>{
    if !owned(&window.url().map_err(err)?) {return Err("Untrusted origin".into());}
    let payload=payload.unwrap_or(Value::Null);
    #[cfg(windows)]
    if action=="ymm-copy-share-link" {
        let text=payload.as_str().filter(|v| valid_share_clipboard_url(v)).ok_or("Invalid share URL")?.to_owned();
        tauri::async_runtime::spawn_blocking(move||copy_share_link(text)).await.map_err(err)??;
        return Ok(json!({"ok":true}));
    }

    if action=="ymm-deep-link-listen" || action=="ymm-deep-link-consumed" {
        let links=window.state::<Mutex<deep_links::Links>>();
        let mut links=links.lock().map_err(err)?;
        if action=="ymm-deep-link-listen" {
            let channel=deep_link_channel.ok_or("Missing deep-link channel")?.channel_on::<_,Value>(window.as_ref().clone());
            links.listen(channel);
        } else if let Some(key)=payload.as_str() {
            links.consumed(key);
        }
        return Ok(Value::Null);
    }
    #[cfg(windows)]
    if action.starts_with("ymm-export-") { return local_export::dispatch(&window,&action,&payload).await; }
    if action=="ymm-ready" {
        startup("Frontend DOM ready; Rust IPC connected");
        let mode=state.values.lock().map_err(err)?["material"].as_u64().unwrap_or(1);
        if let Err(e)=material(&window,mode){startup(format!("Window material unavailable: {e}"));}
        return Ok(Value::Null);
    }
    if action=="ymm-ui-sleep" {set_memory_target(&window,payload.as_bool().unwrap_or(false))?;return Ok(Value::Null);}

    #[cfg(windows)]
    if action=="ymm-update-stage" || action=="ymm-update-install" {
        let version=payload.as_str().ok_or("Missing update version")?.to_owned();
        if action=="ymm-update-stage" {
            let update_progress=update_progress.map(|id| id.channel_on::<_,u8>(window.as_ref().clone()));
            tauri::async_runtime::spawn_blocking(move||release_update::stage(&version,|percent|{
                if let Some(channel)=&update_progress { let _=channel.send(percent); }
            })).await.map_err(err)??;
            return Ok(json!({"ok":true}));
        }
        tauri::async_runtime::spawn_blocking(move||release_update::install(&version)).await.map_err(err)??;
        let app=window.app_handle().clone();
        thread::spawn(move||{thread::sleep(Duration::from_millis(650));app.state::<Desktop>().stop();app.exit(0);});
        return Ok(json!({"ok":true}));
    }

    // Folder dialog runs outside the event loop; changing the location is applied on the next launch.
    if action=="ymm-data-select" {
        if std::env::var_os("YMM_DATA_DIR").is_some(){return Err("Папка данных задана переменной YMM_DATA_DIR. Измените её и перезапустите приложение.".into());}
        let start=state.data.clone();
        let choice=tauri::async_runtime::spawn_blocking(move||rfd::FileDialog::new().set_directory(start).pick_folder()).await.map_err(err)?;
        let Some(mut path)=choice else {return Ok(json!({"canceled":true}));};
        if !path.join("sessions.json").exists() && path.join("data/sessions.json").exists(){path=path.join("data");}
        fs::create_dir_all(&path).map_err(err)?;
        if path.canonicalize().map_err(err)? == state.data.canonicalize().map_err(err)? {
            let mut result=info(&state.data);result["restarting"]=json!(false);return Ok(result);
        }
        {
            let mut p=state.values.lock().map_err(err)?;
            p["dataDir"]=json!(path);
            state.save(&p)?;
        }
        let mut result=info(&path);result["restarting"]=json!(true);
        let app=window.app_handle().clone();
        thread::spawn(move||{thread::sleep(Duration::from_millis(650));app.state::<Desktop>().stop();app.restart();});
        return Ok(result);
    }
    let mut p=state.values.lock().map_err(err)?;
    match action.as_str(){
        "ymm-material-get"=>Ok(json!({"material":p["material"].as_u64().unwrap_or(1)})),
        "ymm-material-set"=>{let mode=payload.as_u64().or_else(||payload.as_f64().map(|v|v as u64)).unwrap_or(0).min(2);material(&window,mode)?;p["material"]=json!(mode);state.save(&p)?;Ok(json!({"material":mode}))},
        "ymm-zoom-get"=>zoom(&window,&p),
        "ymm-zoom-set"=>{let z=zoom(&window,&p)?;let key=z["key"].as_str().unwrap_or("default");if !p["zoom"].is_object(){p["zoom"]=json!({});}p["zoom"][key]=json!({"mode":if payload["mode"]=="fixed" {"fixed"}else{"auto"},"fixed":payload["zoom"].as_f64().unwrap_or(1.0).clamp(0.5,3.0)});state.save(&p)?;sync(&window,&p)?;zoom(&window,&p)},
        "ymm-window-sync"=>sync(&window,&p),
        "ymm-window-control"=>{match payload.as_str().unwrap_or(""){"minimize"=>window.minimize().map_err(err)?,"maximize"=>{if window.is_maximized().map_err(err)?{window.unmaximize().map_err(err)?;}else{window.maximize().map_err(err)?;}},"close"=>{window.close().map_err(err)?;return Ok(Value::Null);},_=>return Err("Unknown window action".into())};sync(&window,&p)},
        "ymm-data-get"=>Ok(info(&state.data)),
        "ymm-data-reveal"=>{open::that(&state.data).map_err(err)?;Ok(info(&state.data))},
        _=>Err("Unknown desktop action".into())
    }
}
fn run()->Result<(),Box<dyn std::error::Error>>{
    let builder=tauri::Builder::default();
    #[cfg(windows)]
    let builder=builder.manage(Mutex::new(local_export::Exports::default())).invoke_handler(tauri::generate_handler![desktop,local_export::append_local_export]);
    #[cfg(not(windows))]
    let builder=builder.invoke_handler(tauri::generate_handler![desktop]);
    let app=builder
        .plugin(tauri_plugin_single_instance::init(|app,_,_|{if let Some(w)=app.get_webview_window("main"){let _=w.unminimize();let _=w.show();let _=w.set_focus();}}))
        .plugin(tauri_plugin_deep_link::init())
        .manage(Mutex::new(deep_links::Links::default()))
        .setup(|app|{
            startup("Tauri setup entered");
            deep_links::register(app)?;
            let isolated = isolated_profile_dir();
            let root = match isolated.as_ref() {
                Some(path) if path.is_absolute() => dunce::simplified(path).to_path_buf(),
                Some(_) => return Err(std::io::Error::other("YMM_ISOLATED_PROFILE_DIR must be absolute").into()),
                None => dunce::simplified(&app.path().app_data_dir()?).to_path_buf(),
            };
            startup(format!("Data root: {}",root.display()));
            fs::create_dir_all(&root)?;
            let prefs=root.join("desktop.json");
            let mut values=read(&prefs);if !values.is_object(){values=json!({});}
            let data=std::env::var_os("YMM_DATA_DIR").map(PathBuf::from).or_else(||values["dataDir"].as_str().map(PathBuf::from)).unwrap_or_else(||root.join("data"));
            let data=dunce::simplified(&data).to_path_buf();
            fs::create_dir_all(&data)?;
            let resource=dunce::simplified(&app.path().resource_dir()?).to_path_buf();
            let exe_dir=std::env::current_exe()?.parent().unwrap_or(&resource).to_path_buf();
            let candidates=[resource.join("runtime"),exe_dir.join("runtime"),resource.join("resources/runtime"),exe_dir.join("resources/runtime")];
            let runtime=candidates.iter().find(|p|p.join("node.exe").is_file()&&p.join("scripts/tauri-server.cjs").is_file()&&p.join("src/router.js").is_file()).cloned()
                .ok_or_else(||std::io::Error::other(format!("Bundled API files not found in {:?}",candidates)))?;
            let runtime=dunce::simplified(&runtime).to_path_buf();
            startup(format!("API runtime: {}",runtime.display()));
            let nonce=SystemTime::now().duration_since(UNIX_EPOCH)?.as_nanos();
            let ready=root.join(format!("ready-{}-{nonce}",std::process::id()));
            let mut cmd=Command::new(runtime.join("node.exe"));
            // Node's Windows module resolver may reject extended-length (\\?\) drive paths.
            // Use an ordinary working directory and a relative entry point so Node never receives
            // an extended-length absolute script path on the command line.
            cmd.arg("scripts/tauri-server.cjs").current_dir(&runtime)
                .env("YMM_DATA_DIR",dunce::simplified(&data)).env("YMM_READY_FILE",dunce::simplified(&ready)).env("YMM_PARENT_PID",std::process::id().to_string())
                .stdin(Stdio::null())
                .stdout(Stdio::from(fs::OpenOptions::new().create(true).append(true).open(root.join("api.log"))?))
                .stderr(Stdio::from(fs::OpenOptions::new().create(true).append(true).open(root.join("api-error.log"))?));
            #[cfg(windows)] cmd.creation_flags(0x08000000);
            startup(format!("Starting bundled API: cwd={}, entry=scripts/tauri-server.cjs",runtime.display()));
            let mut child=cmd.spawn()?;
            startup(format!("API PID: {}",child.id()));
            let start=Instant::now();
            let result=loop {
                if child.try_wait()?.is_some(){break Err("YMM API exited; see api-error.log (port 18770 must be free)");}
                if ready.exists(){break Ok(());}
                if start.elapsed()>Duration::from_secs(20){break Err("YMM API startup timed out");}
                thread::sleep(Duration::from_millis(50));
            };
            let _=fs::remove_file(ready);
            if let Err(message)=result {
                let _=child.kill();let _=child.wait();
                let details=fs::read_to_string(root.join("api-error.log")).unwrap_or_default();
                startup(format!("{message}: {}",details.chars().take(4000).collect::<String>()));
                return Err(std::io::Error::other(format!("{message}. See {}",log_path().display())).into());
            }
            startup("API ready");
            app.manage(Desktop{child:Mutex::new(Some(child)),data,prefs,values:Mutex::new(values)});
            let url="http://127.0.0.1:18770/".parse()?;
            let builder=WebviewWindowBuilder::new(app,"main",WebviewUrl::External(url))
                .title("YMM Music").inner_size(1280.0,800.0).min_inner_size(900.0,560.0)
                .decorations(false).transparent(true).background_color(Color(0,0,0,255)).center().visible(true)
                .initialization_script(include_str!("../desktop-bridge.js"))
                .on_page_load(|_window,_load|{
                    #[cfg(windows)]
                    if matches!(_load.event(),tauri::webview::PageLoadEvent::Started){
                        let exports=_window.state::<Mutex<local_export::Exports>>();
                        if let Ok(mut state)=exports.lock(){state.discard_document();};
                    }
                })
                .on_navigation(|url|{if owned(url){true}else{if matches!(url.scheme(),"http"|"https"){let _=open::that(url.as_str());}false}})
                .on_new_window(|url,_|{if matches!(url.scheme(),"http"|"https"){let _=open::that(url.as_str());}tauri::webview::NewWindowResponse::Deny});
            let win = match isolated {
                Some(dir) => builder.data_directory(dir.join("webview")),
                None => builder,
            }.build()?;
            startup("WebView window created");
            win.show()?;
            startup("Window shown");
            Ok(())
        })
        .build(tauri::generate_context!())?;
    app.run(|handle,event|{if matches!(event,RunEvent::Exit){if let Some(state)=handle.try_state::<Desktop>(){state.stop();}}});
    Ok(())
}
fn main(){
    std::panic::set_hook(Box::new(|info|startup(format!("PANIC: {info}"))));
    startup(concat!("YMM Music ", env!("CARGO_PKG_VERSION"), " launch"));
    if let Err(e)=run(){
        startup(format!("Startup failed: {e:#}"));
        rfd::MessageDialog::new().set_title("YMM startup error").set_description(format!("{e}\n\nLog: {}",log_path().display())).show();
    }
}
