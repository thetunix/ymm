# YMM Music for iPhone

Native WKWebView client, iOS 16+, unsigned arm64 IPA workflow. No Mac or signing
certificate is needed on the Windows machine. Actual compilation requires the
macOS GitHub Actions runner; source files alone are NOT an installable IPA.

## Build and install

1. Put `ios/` and `.github/workflows/ios-unsigned.yml` into your chosen GitHub repository.
2. Actions → Unsigned iPhone IPA → Run workflow.
3. Download the `YMM-Music-v<version>-build<number>-<date>-unsigned` artifact,
   unpack the outer artifact ZIP. The same name is used for the IPA inside it.
4. Sign the contained IPA in ESign with your own certificate/profile for your device.
5. First launch: enter the HTTPS origin of the YMM server (no `/app` suffix).

This is a server-connected app, not an offline clone of Yandex Music. The server
must serve the current `public/` files, including `js/local-audio.js`. No URL is
hardcoded and no credentials or server data belong in the build repository.
GitHub runner usage is subject to the account's Actions quota/billing.

## Version labels

The app version comes from `CFBundleShortVersionString` in `ios/project.yml`.
Each Actions run stamps its increasing run number into `CFBundleVersion` before
compilation. Packaging reads both values from the compiled app, so the IPA name,
artifact name and installed bundle version agree. Dates use Europe/Moscow.
`BUILD.txt` includes the version, build number, date and source commit. Server-side
UI/audio fixes are delivered separately and do not imply a new native IPA.

## Local replacements

Track menu → “Заменить только на этом устройстве”. MP3/M4A/AAC/WAV, up to 100 MB
per file. Audio is stored in persistent IndexedDB in the native application's
WebKit data store, scoped to account and server origin. It is never uploaded.
“Сохранить копию локальной замены” exports through the iOS share sheet / Files.
Changing the server origin creates a separate store; uninstalling the app or
clearing its data removes local replacements. Keep exported backups: persistent
web storage still has device quotas and is not a guaranteed archival store.

## Native integration and limitations

- Version 0.2.0 adds real `UIGlassEffect` (iOS 26+) for the native notification
  surface and bottom mini-player/navigation when **Liquid Glass** is enabled.
  This requires both a newly compiled IPA and the matching server files,
  including `public/js/native-chrome.js`. Old IPA and Safari keep the web dock.
- Cover/background blur is unchanged. HTML search bars, full-player controls,
  menus and settings panels are **not yet native Liquid Glass**. Reduced
  Transparency uses an opaque system surface instead of simulated glass.
- Local/authenticated artwork can be sent as a small rendered thumbnail; public
  HTTPS artwork is a fallback. Account cookies are not sent to artwork hosts.

- Light UIKit haptic on player buttons; respects the existing haptics setting.
- Persistent login/session, system file picker, downloads/share sheet and JS dialogs.
- Playback audio session and audio background capability declared. Actual background
  playback, lock-screen controls, audio fade and haptics require a signed-device test.
- Existing web UI/player settings stay in the server client, rather than a second UI.
- iOS controls the Dynamic Island. This app does not promise to hide active media
  there while continuing playback. It does not stop audio to disguise the indicator.
- HTTPS is required; certificate validation is not bypassed.

No compiled IPA or iPhone runtime verification is claimed until CI succeeds and
the signed app is tested on the device.
