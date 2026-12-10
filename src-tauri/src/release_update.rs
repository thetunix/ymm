use reqwest::{blocking::Client, redirect::Policy, Url};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{BufReader, Read, Write};
use std::ffi::OsStr;
use std::os::windows::ffi::OsStrExt;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;
use tempfile::TempDir;
use windows_sys::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};

const REPO: &str = "thetunix/ymm";
const MAX_INSTALLER: u64 = 120 * 1024 * 1024;
static STAGED: Mutex<Option<Staged>> = Mutex::new(None);

struct Staged {
    version: String,
    file: PathBuf,
    digest: String,
    directory: TempDir,
}

fn version_parts(value: &str) -> Option<[u32; 3]> {
    let parts: Vec<_> = value.split('.').collect();
    if parts.len() != 3 || parts.iter().any(|part| {
        part.is_empty() || part.len() > 5 || !part.bytes().all(|byte| byte.is_ascii_digit())
    }) {
        return None;
    }
    Some([parts[0].parse().ok()?, parts[1].parse().ok()?, parts[2].parse().ok()?])
}

fn error(e: impl std::fmt::Display) -> String { e.to_string() }

fn permitted_url(url: &Url, metadata: bool) -> bool {
    if url.scheme() != "https" || !url.username().is_empty() || url.password().is_some() || url.port().is_some() {
        return false;
    }
    if metadata { return url.host_str() == Some("api.github.com"); }
    matches!(url.host_str(), Some("github.com" | "release-assets.githubusercontent.com" | "objects.githubusercontent.com"))
}

fn client(metadata: bool) -> Result<Client, String> {
    Client::builder()
        .user_agent("YMM Music Windows")
        .connect_timeout(Duration::from_secs(8))
        .timeout(Duration::from_secs(if metadata { 15 } else { 180 }))
        .redirect(Policy::custom(move |attempt| {
            if attempt.previous().len() >= 5 || !permitted_url(attempt.url(), metadata) {
                attempt.error("Unexpected GitHub update redirect")
            } else {
                attempt.follow()
            }
        }))
        .build().map_err(error)
}

fn checksum(path: &Path) -> Result<String, String> {
    let file = File::open(path).map_err(error)?;
    let mut sha = Sha256::new();
    let mut reader = BufReader::new(file);
    let mut buffer = [0; 65536];
    loop {
        let n = reader.read(&mut buffer).map_err(error)?;
        if n == 0 { break; }
        sha.update(&buffer[..n]);
    }
    Ok(format!("sha256:{:x}", sha.finalize()))
}

pub fn stage(version: &str, progress: impl Fn(u8)) -> Result<(), String> {
    let installed = version_parts(env!("CARGO_PKG_VERSION")).ok_or("Некорректная версия приложения")?;
    let requested = version_parts(version).ok_or("Некорректная версия обновления")?;
    if requested <= installed { return Err("Эта версия уже установлена".into()); }
    let mut staged = STAGED.lock().map_err(error)?;
    if staged.as_ref().is_some_and(|update| update.version == version && update.file.is_file()) {
        return Ok(());
    }

    let tag = format!("v{version}");
    let name = format!("YMM-Music-v{version}-Rust-Windows-x64-Setup.exe");
    let link = format!("https://github.com/{REPO}/releases/download/{tag}/{name}");
    let metadata = client(true)?.get(format!("https://api.github.com/repos/{REPO}/releases/tags/{tag}"))
        .header("Accept", "application/vnd.github+json")
        .send().and_then(|response| response.error_for_status()).map_err(error)?;
    let mut json = Vec::new();
    metadata.take(1024 * 1024 + 1).read_to_end(&mut json).map_err(error)?;
    if json.len() > 1024 * 1024 { return Err("Слишком большой ответ GitHub".into()); }
    let release: Value = serde_json::from_slice(&json).map_err(error)?;
    if release["tag_name"].as_str() != Some(tag.as_str())
        || release["prerelease"].as_bool() != Some(false) || release["draft"].as_bool() != Some(false) {
        return Err("Запрошенный релиз недоступен".into());
    }
    let asset = release["assets"].as_array().and_then(|assets| assets.iter().find(|asset| {
        asset["name"].as_str() == Some(name.as_str()) && asset["browser_download_url"].as_str() == Some(link.as_str())
    })).ok_or("Установщик отсутствует в релизе")?;
    let digest = asset["digest"].as_str().filter(|digest| {
        digest.strip_prefix("sha256:").is_some_and(|hex| {
            hex.len() == 64 && hex.bytes().all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
        })
    }).ok_or("У релиза нет проверяемой контрольной суммы установщика")?;
    let size = asset["size"].as_u64().filter(|size| *size > 0 && *size <= MAX_INSTALLER)
        .ok_or("Неверный размер установщика")?;

    let directory = tempfile::Builder::new().prefix("ymm-update-").tempdir().map_err(error)?;
    let installer = directory.path().join(name);
    let mut output = File::create(&installer).map_err(error)?;
    let response = client(false)?.get(link.as_str()).send().and_then(|response| response.error_for_status()).map_err(error)?;
    let mut response = response.take(size + 1);
    let mut buffer = [0; 65536];
    let (mut written, mut previous) = (0_u64, 0_u8);
    loop {
        let n = response.read(&mut buffer).map_err(error)?;
        if n == 0 { break; }
        written += n as u64;
        if written > size { return Err("Неверный размер установщика".into()); }
        output.write_all(&buffer[..n]).map_err(error)?;
        let percent = (written * 100 / size).min(99) as u8;
        if percent != previous {
            progress(percent);
            previous = percent;
        }
    }
    output.flush().map_err(error)?;
    drop(output);
    if written != size || checksum(&installer)? != digest {
        return Err("Проверка установщика не прошла".into());
    }
    // Preserve Windows' standard treatment of executables downloaded from the Internet.
    let mut zone = installer.as_os_str().to_os_string();
    zone.push(":Zone.Identifier");
    fs::write(PathBuf::from(zone), "[ZoneTransfer]\r\nZoneId=3\r\n").map_err(error)?;
    *staged = Some(Staged { version: version.into(), file: installer, digest: digest.into(), directory });
    Ok(())
}

pub fn install(version: &str) -> Result<(), String> {
    stage(version, |_| {})?;
    let mut staged = STAGED.lock().map_err(error)?;
    let update = staged.as_ref().filter(|update| update.version == version).ok_or("Обновление не скачано")?;
    if checksum(&update.file)? != update.digest { return Err("Проверка установщика не прошла".into()); }
    let file: Vec<_> = update.file.as_os_str().encode_wide().chain([0]).collect();
    // Tauri NSIS passive mode displays progress and relaunches the installed application.
    let arguments: Vec<_> = OsStr::new("/P /UPDATE /R").encode_wide().chain([0]).collect();
    let result = unsafe {
        ShellExecuteW(std::ptr::null_mut(), windows_sys::w!("open"), file.as_ptr(),
            arguments.as_ptr(), std::ptr::null(), SW_SHOWNORMAL)
    } as isize;
    if result <= 32 {
        return Err(format!("Windows не запустила установщик (код {result})"));
    }
    // The setup process may still need the file after the old application exits.
    if let Some(update) = staged.take() { let _ = update.directory.keep(); }
    Ok(())
}
