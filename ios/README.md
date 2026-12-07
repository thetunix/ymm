# YMM Music 0.6 — standalone iPhone client

Unsigned arm64 IPA, iOS 16+. Sign the IPA with your certificate/profile in ESign.
Open the app and enter a Yandex Music token. No server address, domain, TLS
certificate, Node process, database or OAuth callback is required.

## Bundled interface

CI generates the direct adapter and packages the same public HTML, CSS, JS, fonts,
icons, glass library and shader used by the repository. Xcode copies the resulting
WebUI folder into the signed application bundle. Interface updates need a new IPA.

BundledUI.swift exposes immutable bundle files to WKWebView at a fixed device-only
loopback origin, 127.0.0.1:18739. This keeps root-relative paths, fetch, IndexedDB
and localStorage working. It binds only loopback, rejects other Host headers,
path traversal and writes, and implements no backend/API endpoints. It requires
no separate process, installation, external network or hosting. The fixed origin
preserves local data across app launches and updates with the same bundle ID.
Do not uninstall the app without exporting a backup.

The previous remote-shell origin's IndexedDB cannot be automatically accessed
from the new origin. Export local files from the old build before updating and
import the backup in the standalone build. The Keychain token is retained.

## Data flow

- The token is entered manually and stored in device Keychain.
- Catalog, playlists, likes, history, stations and track file-info calls go from
  iPhone URLSession to Yandex over HTTPS. Audio comes directly from Yandex CDN.
- Uploads, replacements, renames, covers, imports and exports remain local.
- Downloads go to Documents/Downloads and open the iOS share sheet.
- Desktop wallpaper reporting is disabled. Shared server replacements and
  shared library administration remain desktop/server features.
- The native bridge is restricted to the bundled loopback origin. External API
  destinations are allowlisted and require HTTPS; TLS validation is unchanged.
- Unknown API routes fail explicitly and never proxy to an external UI host.

## One repository

Shared catalog behavior lives in src/yandex/catalog.js and normalize.js.
scripts/build-ios-direct.cjs generates the iOS adapter. Do not edit that output.
scripts/package-ios-shell.cjs generates WebUI from public assets. Electron keeps
its Node transport and OAuth. The direct adapter runs only inside the IPA.

## Lyrics

Yandex lyric signing and downloads run on-device; custom lyrics are local and
account-scoped. External lyric services are disabled pending separate consent.

## Validation

CI runs mock catalog/API tests, an in-memory IndexedDB audio lifecycle regression,
and a real macOS Network/URLSession integration test of the bundled UI resources,
then compiles an unsigned arm64 iPhone app and verifies embedded files.
These checks do not prove live Yandex acceptance, physical iPhone background
playback, lock-screen behavior, storage persistence or ESign installation.
