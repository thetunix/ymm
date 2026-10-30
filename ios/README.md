# YMM Music 0.4 — direct iPhone client

Unsigned arm64 IPA; minimum iOS 16. Sign with your own certificate/profile in ESign.

## Install and host the UI

The workflow artifact contains the IPA, BUILD.txt, and YMM-IPA-static-shell.zip.
Extract the static shell ZIP into the root of an HTTPS static host. Enter that origin
in the IPA, then enter your Yandex Music OAuth token on the login page.

The IPA loads app.html/login.html directly. The shell requires no Node process,
server account session, database, OAuth callback, or API endpoints. The host serves
HTML, CSS, JavaScript, images, fonts and the shader JSON. It must serve the matching
shell from this artifact; installing the IPA does not deploy those files for you.

## Data flow

- Catalog, playlists, likes, history, stations and track file-info requests originate
  from iPhone URLSession; audio plays from Yandex CDN.
- Token storage: device Keychain. Only music API requests automatically receive it.
- Uploads, replacements, renames and cover edits use local IndexedDB; imports and
  exports are local. Web storage remains subject to iOS quotas. Export backups.
- CDN downloads go to app Documents/Downloads and open the iOS share sheet.
- Desktop wallpaper reporting is disabled in IPA. Server moderation/shared
  replacements are desktop/server features; the direct client owns its local files.
- Native origin and host checks limit the API bridge. HTTPS validation stays enabled.
- Unknown API routes return an explicit error; they never silently proxy to the UI host.

## Lyrics

Yandex LRC signatures and downloads run on-device. Custom lyrics are local and
scoped to the signed-in account. LRCLIB/LRCMUX automatic requests are not enabled
in this build; they would send artist/title/album/duration to external services.
No external-source permission is implied by installing this IPA.

## One repository

Edit src/yandex/catalog.js and src/yandex/normalize.js for shared catalog behavior.
scripts/build-ios-direct.cjs generates public/js/ios-direct-api.js for the IPA,
replacing the Node transport with the native bridge. Stream and lyric signing
remain native. Do not hand-edit the generated adapter.
scripts/package-ios-shell.cjs packages public assets, original icons, vendor glass
and shader data. CI regenerates and tests before compiling.

Electron keeps its Node transport and OAuth. It does not enable the direct adapter.

## Validation limits

CI checks JavaScript syntax, mock API regression cases, and the local audio lifecycle
with an in-memory IndexedDB fixture, then compiles the unsigned device application.
These checks do not prove live Yandex acceptance, iPhone background playback,
device storage persistence, ESign installation, or lock-screen behavior. Those need
a signed physical-device test; no such runtime test is claimed.
