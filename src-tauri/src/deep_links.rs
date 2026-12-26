// The Windows installer owns the ymm:// scheme; only validated track IDs are
// delivered to the owned webview. Keep the latest request across the login page
// and renderer reloads, like the Electron shell.
use serde_json::{json, Value};
use std::sync::Mutex;
use tauri::{ipc::Channel, App, Manager, Url};
use tauri_plugin_deep_link::DeepLinkExt;

fn track(url: &Url) -> Option<Value> {
    if url.scheme() != "ymm" || url.host_str() != Some("track") || url.port().is_some()
        || !url.username().is_empty() || url.password().is_some() {
        return None;
    }
    let digits = |s: &str| !s.is_empty() && s.len() <= 20 && !s.starts_with('0') && s.bytes().all(|b| b.is_ascii_digit());
    if url.fragment().is_some() { return None; }
    let path = url.path().strip_prefix('/')?;
    let id = path.strip_suffix('/').unwrap_or(path);
    if !digits(id.strip_prefix('u').unwrap_or(id)) { return None; }
    let album = match url.query() { None => None, Some(q) => Some(q.strip_prefix("album=")?.to_owned()) };
    if album.as_deref().is_some_and(|s| !digits(s)) { return None; }
    Some(json!({"trackId":id, "albumId":album.unwrap_or_default()}))
}

#[derive(Default)]
pub struct Links {
    pending: Option<Value>,
    channel: Option<Channel<Value>>,
}
impl Links {
    fn replay(&mut self) {
        if let (Some(link), Some(channel)) = (&self.pending, &self.channel) {
            if channel.send(link.clone()).is_err() { self.channel = None; }
        }
    }
    pub fn listen(&mut self, channel: Channel<Value>) {
        self.channel = Some(channel);
        self.replay();
    }
    pub fn consumed(&mut self, key: &str) {
        if self.pending.as_ref().and_then(|v| v["trackId"].as_str()) == Some(key) {
            self.pending = None;
        }
    }
}

pub fn register(app: &App) -> Result<(), Box<dyn std::error::Error>> {
    let handle = app.handle().clone();
    app.deep_link().on_open_url(move |event| {
        if let Some(link) = event.urls().iter().rev().find_map(track) {
            if let Ok(mut state) = handle.state::<Mutex<Links>>().lock() {
                state.pending = Some(link);
                state.replay();
            }
        }
    });
    let launch = app.deep_link().get_current()?;
    if let Some(link) = launch.as_ref().and_then(|urls| urls.iter().rev().find_map(track)) {
        let links = app.state::<Mutex<Links>>();
        if let Ok(mut state) = links.lock() {
            // A warm event may already have arrived during startup.
            if state.pending.is_none() { state.pending = Some(link); }
        };
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_track_links_are_delivered() {
        let parse = |s: &str| track(&Url::parse(s).unwrap());
        assert_eq!(parse("ymm://track/123?album=456"), Some(json!({"trackId":"123","albumId":"456"})));
        assert_eq!(parse("ymm://track/123"), Some(json!({"trackId":"123","albumId":""})));
        assert_eq!(parse("ymm://track/u1789457498633213"), Some(json!({"trackId":"u1789457498633213","albumId":""})));
        for s in ["ymm://track/0", "ymm://track/123?x=1", "ymm://track/123#x", "ymm://track/123?album=456&album=7", "https://track/123", "ymm://other/123", "ymm://track/a",
                  "ymm://track/1/2", "ymm://track/123?album=x", "ymm://user@track/123"] {
            assert_eq!(parse(s), None, "{s}");
        }
    }

    #[test]
    fn a_stale_ack_does_not_consume_a_different_track() {
        let mut state = Links { pending: Some(json!({"trackId":"123"})), channel: None };
        state.consumed("111");
        assert!(state.pending.is_some());
        state.consumed("123");
        assert!(state.pending.is_none());
    }
}
