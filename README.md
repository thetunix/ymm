# YMM Music

Клиент Яндекс Музыки с общим серверным каталогом замен и отдельными нативными сборками.

## Платформы

- **Windows:** настольная оболочка на Rust + Tauri. Локальный Node.js runtime запускает API, интерфейс открывается в WebView2.
- **Android:** нативный Media3 playback service, фоновое воспроизведение и уведомления. APK подписан debug-ключом CI и подходит для ручной установки; это не Play Store release.
- **iOS:** Swift + WKWebView, интерфейс и direct API упакованы внутрь приложения. IPA собирается без подписи — подпиши его своим сертификатом через ESign/Feather.
- **Web:** серверный клиент, запускается отдельно через Node.js.

## Разработка

Требуется Node.js 20+.

```sh
npm ci
npm start
```

Сайт откроется на `http://localhost:8770`.

### Windows / Rust

В Windows PowerShell:

```powershell
npm run desktop:rust:prepare
npm run desktop:rust:dev
# Установщик NSIS:
npm run desktop:rust:build
```

Нужны Rust stable, Microsoft C++ Build Tools, WebView2 и Python 3.

### Android

Нужны Java 17, Android SDK 35 и Gradle 8.11.1:

```sh
npm run build:android-shell
cd android
gradle :app:assembleDebug
```

APK: `android/app/build/outputs/apk/debug/app-debug.apk`.

### iOS

Нужен macOS с Xcode 26.3+ и XcodeGen:

```sh
npm run build:ios-shell
mkdir -p ios/Resources
ditto build/ios-shell ios/Resources/WebUI
cd ios
xcodegen generate
xcodebuild -project YMMMusic.xcodeproj -scheme YMMMusic -configuration Release -sdk iphoneos -destination 'generic/platform=iOS' -derivedDataPath ../build/ios CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY='' build
```

Упакуй собранный `.app` в `Payload/` внутри ZIP и переименуй архив в `.ipa`. CI выполняет эту упаковку автоматически.

## Релизы

При обновлении `main` workflow собирает все три платформы и публикует единый GitHub Release:

- `YMM-Music-v0.6.0-Rust-Windows-x64-Setup.exe`
- `YMM-Music-v0.6.0-Android.apk`
- `YMM-Music-v0.6.0-iOS-arm64-unsigned.ipa`

Также публикуется `SHA256SUMS.txt`. Android APK подписан debug-ключом, iOS IPA — unsigned.

## Сервер (Ubuntu / VDS)

Node.js 20+:

```sh
npm ci --omit=dev
npm start
```

Для systemd используй `ymm-app.service`. По умолчанию сервер слушает порт 8770.

## Переменные окружения

- `YMM_PORT` — порт (8770)
- `YMM_HOST` — адрес привязки (0.0.0.0)
- `YMM_DATA_DIR` — каталог данных
- `YMM_MAX_UPLOAD_MB` — лимит загрузки
- `YMM_DEBUG` — подробные логи
- `YMM_SIGN_KEY` — ключ подписи get-file-info

Не коммить `.env`, пользовательские токены и каталог `data/`.

## Важные ресурсы

`icons.json` и `vibe-shader.html` — исходные ресурсы интерфейса; они копируются в мобильные и Windows-сборки. `public/` содержит веб-интерфейс и обязательные статические файлы.
