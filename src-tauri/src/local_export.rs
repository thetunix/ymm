//! Only destinations chosen by the user in a native dialog can be written.
//! Never accepts URLs, source paths or destination paths from the renderer.
use std::{io::Write, path::{Path, PathBuf}, sync::Mutex};
use tempfile::NamedTempFile;

const CHUNK: usize = 256 * 1024;
const MAX_AUDIO: u64 = 512 * 1024 * 1024;
const MAX_ZIP: u64 = u32::MAX as u64;
#[derive(Default)]
pub struct Exports { sequence: u32, pending: Option<u32>, job: Option<Job>, last: Option<(u32,PathBuf)> }
struct Job { id:u32, file:NamedTempFile, destination:PathBuf, written:u64, limit:u64 }
type Result<T> = std::result::Result<T,String>;

pub fn extension(kind:&str,ext:&str)->Result<()> {
    if (kind=="backup" && ext=="zip") || (kind=="metadata" && ext=="json")
        || (kind=="audio" && matches!(ext,"mp3"|"m4a"|"aac"|"wav"|"flac"|"ogg"|"opus"|"webm")) { Ok(()) }
    else { Err("Недопустимый формат сохранения".into()) }
}
pub fn safe_name(stem:&str,ext:&str)->String {
    let v:String=stem.chars().take(100).map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) || ('\u{202a}'..='\u{202e}').contains(&c) || ('\u{2066}'..='\u{2069}').contains(&c) {'_'}else{c}).collect();
    let v=v.trim_matches([' ','.']);let base=v.split('.').next().unwrap_or("").trim_end().to_ascii_uppercase();
    let reserved=matches!(base.as_str(),"CON"|"PRN"|"AUX"|"NUL"|"CLOCK$"|"CONIN$"|"CONOUT$") ||
       (base.len()==4&&(base.starts_with("COM")||base.starts_with("LPT"))&&base.as_bytes()[3].is_ascii_digit());
    format!("{}.{}",if v.is_empty() || reserved {"YMM"} else {v},ext)
}
impl Exports {
    pub fn discard_document(&mut self){self.pending=None;self.job=None;self.last=None;}
    pub fn reserve(&mut self)->Result<u32>{
        if self.pending.is_some() || self.job.is_some(){return Err("Другое сохранение уже открыто".into())}
        self.sequence=self.sequence.checked_add(1).ok_or("Перезапустите YMM")?;
        self.pending=Some(self.sequence);Ok(self.sequence)
    }
    pub fn choose(&mut self,id:u32,path:Option<PathBuf>,kind:&str,ext:&str)->Result<bool>{
        if self.pending!=Some(id){return Err("Сохранение отменено".into())}
        self.pending=None;
        let Some(path)=path else{return Ok(false)};
        // Require an explicit new file. Race-free persist_noclobber at commit also
        // protects a file created between the dialog and completion.
        if !path.is_absolute() || !path.extension().and_then(|v|v.to_str()).is_some_and(|s|s.eq_ignore_ascii_case(ext))
            || path.file_name().and_then(|v|v.to_str()).is_none_or(|s|s.contains(':')||s.ends_with(['.',' '])) {
            return Err(format!("Выберите файл с расширением .{ext}"))}
        if path.try_exists().map_err(|e|e.to_string())? {return Err("Файл уже существует. Выберите другое имя, чтобы его не перезаписывать.".into())}
        let parent=path.parent().ok_or("Не выбрана папка")?;
        let file=tempfile::Builder::new().prefix(".ymm-export-").suffix(".part").tempfile_in(parent).map_err(|e|e.to_string())?;
        self.job=Some(Job{id,file,destination:path,written:0,limit:if kind=="backup"{MAX_ZIP}else if kind=="metadata"{128*1024}else{MAX_AUDIO+16*1024*1024}});
        Ok(true)
    }
    pub fn append(&mut self,id:u32,offset:u64,bytes:&[u8])->Result<u64>{
        let job=self.job.as_mut().filter(|j|j.id==id).ok_or("Нет активного сохранения")?;
        if bytes.is_empty()||bytes.len()>CHUNK||offset!=job.written||offset.saturating_add(bytes.len() as u64)>job.limit {
            self.job=None;return Err("Недопустимый размер или порядок записи".into())}
        if let Err(e)=job.file.write_all(bytes){self.job=None;return Err(e.to_string())}
        job.written+=bytes.len() as u64;Ok(job.written)
    }
    pub fn abort(&mut self,id:u32){
        if self.pending==Some(id){self.pending=None}
        if self.job.as_ref().is_some_and(|j|j.id==id){self.job=None}
    }
    pub fn finish(&mut self,id:u32,size:u64)->Result<PathBuf>{
        if self.job.as_ref().is_none_or(|j|j.id!=id){return Err("Нет активного сохранения".into())}
        let j=self.job.take().unwrap();
        if size!=j.written||size==0{return Err("Файл получен не полностью".into())}
        j.file.as_file().sync_all().map_err(|e|e.to_string())?;
        j.file.persist_noclobber(&j.destination).map_err(|e|e.error.to_string())?;
        self.last=Some((id,j.destination.clone()));Ok(j.destination)
    }
    pub fn folder(&self,id:u32)->Result<&Path>{
        self.last.as_ref().filter(|(k,_)|*k==id).and_then(|(_,p)|p.parent()).ok_or_else(||"Сохранённый файл недоступен".into())
    }
}
pub async fn dispatch(window:&tauri::WebviewWindow,action:&str,p:&serde_json::Value)->Result<serde_json::Value>{
    use tauri::Manager;use serde_json::{Value,json};
    let state=window.state::<Mutex<Exports>>();
    if action=="ymm-export-begin"{
        let k=p["kind"].as_str().unwrap_or("");let e=p["ext"].as_str().unwrap_or("");extension(k,e)?;
        let name=safe_name(p["stem"].as_str().unwrap_or("YMM"),e);
        let id=state.lock().map_err(|_|"Сохранение недоступно")?.reserve()?;
        let ext=e.to_owned();let parent=window.clone();
        let choice=tauri::async_runtime::spawn_blocking(move||{
            rfd::FileDialog::new().set_title("Сохранить как").set_parent(&parent)
                .set_file_name(name).add_filter(&ext.to_uppercase(),&[&ext]).save_file()
        }).await;
        let mut state=state.lock().map_err(|_|"Сохранение недоступно")?;
        match choice { Ok(c)=>if state.choose(id,c,k,e)?{Ok(json!({"id":id}))}else{Ok(Value::Null)},
            Err(e)=>{state.abort(id);Err(e.to_string())} }
    } else {
        let id=p["id"].as_u64().and_then(|v|u32::try_from(v).ok()).ok_or("Неизвестный экспорт")?;
        let mut state=state.lock().map_err(|_|"Сохранение недоступно")?;
        match action {
            "ymm-export-abort"=>{state.abort(id);Ok(Value::Null)},
            "ymm-export-finish"=>{let path=state.finish(id,p["size"].as_u64().unwrap_or(0))?;Ok(json!({"path":path}))},
            "ymm-export-reveal"=>{let dir=state.folder(id)?.to_owned();drop(state);open::that(dir).map_err(|e|e.to_string())?;Ok(Value::Null)},
            _=>Err("Unknown export action".into())
        }
    }
}
#[tauri::command]
pub fn append_local_export(window:tauri::WebviewWindow,state:tauri::State<'_,Mutex<Exports>>,request:tauri::ipc::Request<'_>)->Result<u64>{
    if window.label()!="main"||!super::owned(&window.url().map_err(|e|e.to_string())?){return Err("Untrusted origin".into())}
    let id=request.headers().get("x-ymm-job").and_then(|x|x.to_str().ok()).and_then(|x|x.parse::<u32>().ok()).ok_or("Missing job")?;
    let offset=request.headers().get("x-ymm-offset").and_then(|x|x.to_str().ok()).and_then(|x|x.parse::<u64>().ok()).ok_or("Missing offset")?;
    let tauri::ipc::InvokeBody::Raw(bytes)=request.body() else{return Err("Invalid chunk".into())};
    state.lock().map_err(|_|"Сохранение недоступно")?.append(id,offset,bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn atomic_and_private(){
        let d=tempfile::tempdir().unwrap();let target=d.path().join("silence.wav");let mut x=Exports::default();
        let a=x.reserve().unwrap();assert!(!x.choose(a,None,"audio","wav").unwrap());assert_eq!(std::fs::read_dir(d.path()).unwrap().count(),0);
        let a=x.reserve().unwrap();x.choose(a,Some(target.clone()),"audio","wav").unwrap();assert!(x.reserve().is_err());
        assert_eq!(x.append(a,0,b"RIFF").unwrap(),4);assert!(x.folder(a).is_err());assert!(x.finish(a,10).is_err());assert!(!target.exists());
        let a=x.reserve().unwrap();x.choose(a,Some(target.clone()),"audio","wav").unwrap();x.append(a,0,b"fixture").unwrap();x.abort(a);assert_eq!(std::fs::read_dir(d.path()).unwrap().count(),0);
        let a=x.reserve().unwrap();x.choose(a,Some(target.clone()),"audio","wav").unwrap();x.append(a,0,b"new").unwrap();std::fs::write(&target,b"keep").unwrap();assert!(x.finish(a,3).is_err());assert_eq!(std::fs::read(&target).unwrap(),b"keep");
        let a=x.reserve().unwrap();assert!(x.choose(a,Some(target.clone()),"audio","wav").is_err());
        let new=d.path().join("out.wav");let a=x.reserve().unwrap();x.choose(a,Some(new.clone()),"audio","wav").unwrap();x.append(a,0,b"RI").unwrap();x.append(a,2,b"FF").unwrap();assert_eq!(x.finish(a,4).unwrap(),new);assert_eq!(x.folder(a).unwrap(),d.path());assert_eq!(std::fs::read(new).unwrap(),b"RIFF");
        let a=x.reserve().unwrap();x.choose(a,Some(d.path().join("bad.wav")),"audio","wav").unwrap();assert!(x.append(a,2,b"bad").is_err());
        assert!(extension("audio","exe").is_err());assert!(extension("backup","mp3").is_err());assert_eq!(safe_name("CON","zip"),"YMM.zip");
    }
}
