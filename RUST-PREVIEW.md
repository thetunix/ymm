# YMM 0.2.0 — Rust desktop preview

Windows only. Separate product identifier and data directory from the stable Electron release.
The Electron, web and mobile applications are unchanged except for guarded Tauri-only UI optimizations.

- Rust/Tauri controls the desktop window, Mica/Acrylic, preferences and local API lifecycle.
- The system WebView2 displays the existing frontend.
- **Transitional:** the existing Node.js API is bundled as a compatibility process. No Electron runtime is shipped. Full Rust API/audio migration is a later stage.
- After 30 seconds with the document hidden, the Wave WebGL renderer is destroyed, CSS animations are paused, layout/paint of the main interface is skipped and visual progress/lyrics updates stop. Audio, queue advancement, media session and recovery continue. Showing the document restarts the UI. On supported WebView2 runtimes the Rust host also requests the Low memory usage target while sleeping, then Normal on restore (best effort, not a hard RAM limit).
- Data is isolated by default. Import backups or select an existing data folder; close Electron before using the same data directory. WebView2 browser storage/cookies are separate; login and device-local backup import may be required.
- The experimental build does not yet register the ymm:// protocol.
- Rust desktop has an optional alternative-track catalog toggle in Settings → Sound. It checks track IDs in the FckCensorData/FkCensorData indexes, streams a matching MP3 with byte-range support, keeps local replacements first, and falls back to Yandex if an alternative is missing or unavailable.
- The preview artifact is built on GitHub Actions, not published as the stable release.

## Build on Windows
Install Node.js 22, Python 3, Rust stable, MSVC Build Tools and WebView2.
Run `powershell -ExecutionPolicy Bypass -File scripts/prepare-tauri.ps1`, then `npx --yes @tauri-apps/cli@2 build --bundles nsis`.
Installer: `src-tauri/target/release/bundle/nsis/`.

## Acceptance tests
Verify device login, playing FLAC/MP3, next track after 30 seconds minimized, WebGL resumes when restored, switching materials, resizing/zoom, backups, and no server remains after exit. Measure the sum of private working sets of the app, WebView2 children and node.exe (same tracks and views in both clients).

The Rust desktop disables the optional WebGL Liquid Glass effect and excludes its package from the installer. Windows Mica, Acrylic and solid backgrounds are independent. Web and mobile keep their existing settings.

0.2.1: the installer must pass a Windows install-and-launch smoke test before publication. Startup log: `%LOCALAPPDATA%/YMM-Rust-Preview/startup.log`; API log: `%APPDATA%/su.ymm.rustpreview/api-error.log`. The window initially uses a black background and applies the saved material once the frontend has loaded.

Startup fix: normalize Windows extended-length paths before passing them to Node and use a relative JavaScript entry point. This addresses the reported Node `EISDIR ... lstat 'C:'` during module resolution. The installer smoke test uses an installation directory with spaces.

0.2.2 performance changes: short-lived in-memory read cache in the frontend, per-track metadata cache and in-flight coalescing in the Node compatibility API, feed/chart/stations caching, 15–18s catalog limits, faster feed fallback, one retry for transient GET failures, CDN stream timeout, and API timing logs in `%APPDATA%/su.ymm.rustpreview/api.log`.
