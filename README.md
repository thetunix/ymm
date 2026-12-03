<div align="center">

# YMM Music

Неофициальный клиент Яндекс Музыки для Windows, Android, iOS и Web.

[![Version](https://img.shields.io/badge/version-0.6.0-blue)](https://github.com/thetunix/ymm/releases) [![Windows](https://img.shields.io/badge/Windows-Rust%20%2B%20Tauri-0078D4)](#windows) [![Android](https://img.shields.io/badge/Android-Media3-3DDC84)](#android) [![iOS](https://img.shields.io/badge/iOS-Swift-555555)](#ios)

**[Скачать приложение](https://github.com/thetunix/ymm/releases) · [Сообщить об ошибке](https://github.com/thetunix/ymm/issues) · [Состояние сборок](https://github.com/thetunix/ymm/actions)**

</div>

## Возможности

- Воспроизведение музыки, управление очередью и переключение треков.
- Общий каталог альтернативных версий треков.
- Эквалайзер с визуальным графиком.
- Настраиваемый интерфейс и предпросмотр оформления.
- Категории настроек и быстрый поиск по ним.
- Фоновое воспроизведение и системное управление музыкой на мобильных устройствах.

## Скачать и установить

Готовые сборки публикуются в разделе **[Releases](https://github.com/thetunix/ymm/releases)**. Если нужная версия ещё не опубликована, проверьте состояние сборки в [Actions](https://github.com/thetunix/ymm/actions).

| Платформа | Формат | Установка |
| --- | --- | --- |
| Windows x64 | EXE | Запустить установщик NSIS |
| Android | APK | Разрешить установку из выбранного источника и открыть APK |
| iOS arm64 | IPA | Подписать своим сертификатом через Feather, ESign или аналогичный инструмент |
| Web | Node.js | Запустить сервер из исходного кода |

Android-сборка CI подписывается debug-ключом и предназначена для ручной установки. При несовпадении подписи с установленной версией Android может потребовать её удалить; предварительно сохраните необходимые данные. IPA распространяется без подписи.

## Что нового в 0.6.0

- Единая кодовая база для Windows, Android и iOS.
- Windows: оболочка Rust + Tauri вместо прежней настольной оболочки.
- iOS: нативные элементы интерфейса, управление аудиосессией и встроенный direct API.
- Улучшено переключение треков и добавлена защита от устаревших и повторяющихся запросов воспроизведения.
- Переработаны настройки: категории, поиск, визуальные предпросмотры и мобильная адаптация.
- Единый процесс сборки и публикации EXE, APK и IPA с контрольными суммами SHA-256.

## Архитектура

| Платформа | Технологии |
| --- | --- |
| Windows | Rust, Tauri, WebView2, локальный Node.js API |
| Android | Нативный сервис воспроизведения Media3 |
| iOS | Swift, WKWebView, встроенный direct API |
| Web | Node.js, общий веб-интерфейс |

## Разработка

Требуется Node.js 20+. Получите исходники и установите зависимости:

```sh
git clone https://github.com/thetunix/ymm.git
cd ymm
npm ci
npm start
```

Веб-интерфейс доступен по адресу `http://localhost:8770`.

### Windows

Требования: Rust stable, Microsoft C++ Build Tools, WebView2, Python 3 и Node.js 20+.

```powershell
npm run desktop:rust:prepare
npm run desktop:rust:dev
# Сборка установщика NSIS
npm run desktop:rust:build
```

### Android

Требования: Java 17, Android SDK 35, Gradle 8.11.1.

```sh
npm run build:android-shell
cd android
gradle :app:assembleDebug
```

Результат: `android/app/build/outputs/apk/debug/app-debug.apk`.

### iOS

Требования: macOS, Xcode 26.3+ и XcodeGen.

```sh
npm run build:ios-shell
mkdir -p ios/Resources
ditto build/ios-shell ios/Resources/WebUI
cd ios
xcodegen generate
xcodebuild -project YMMMusic.xcodeproj -scheme YMMMusic -configuration Release -sdk iphoneos -destination 'generic/platform=iOS' -derivedDataPath ../build/ios CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY='' build
```

Для создания IPA поместите собранный `.app` в каталог `Payload/`, упакуйте его в ZIP и измените расширение архива на `.ipa`. CI выполняет эту упаковку автоматически.

## Развёртывание сервера

Для Ubuntu/VDS с Node.js 20+:

```sh
npm ci --omit=dev
npm start
```

Для запуска через systemd используйте `ymm-app.service`. Порт по умолчанию — `8770`.

| Переменная | Назначение |
| --- | --- |
| `YMM_PORT` | Порт сервера (8770) |
| `YMM_HOST` | Адрес привязки (0.0.0.0) |
| `YMM_DATA_DIR` | Каталог данных |
| `YMM_MAX_UPLOAD_MB` | Ограничение размера загрузки |
| `YMM_DEBUG` | Подробное логирование |
| `YMM_SIGN_KEY` | Ключ подписи get-file-info |

Не публикуйте `.env`, пользовательские токены и каталог `data/`.

## Сборки и релизы

GitHub Actions проверяет код и собирает Windows, Android и iOS. Публикация выполняется из `main` по условиям release workflow.

Файлы релиза 0.6.0:

- `YMM-Music-v0.6.0-Rust-Windows-x64-Setup.exe`
- `YMM-Music-v0.6.0-Android.apk`
- `YMM-Music-v0.6.0-iOS-arm64-unsigned.ipa`
- `SHA256SUMS.txt`

## Ресурсы проекта

- `public/` — общий веб-интерфейс и статические ресурсы.
- `icons.json` — исходные иконки.
- `public/js/vibe-shader.json` — собственная анимация YMM.
- `android/` и `ios/` — исходники мобильных оболочек.

## Обратная связь

При обнаружении ошибки создайте [Issue](https://github.com/thetunix/ymm/issues/new), укажите платформу, версию приложения, шаги воспроизведения и, по возможности, приложите логи без токенов и личных данных.

---

## Правовая информация и товарные знаки

YMM Music — независимый неофициальный проект. Он не разработан, не одобрен, не поддерживается и не спонсируется ООО «Яндекс», ООО «Яндекс Музыка» или их аффилированными лицами. Проект не является официальным приложением сервиса.

Наименования «Яндекс», «Яндекс Музыка», их логотипы, товарные знаки, изображения, элементы оформления и иные материалы принадлежат соответствующим правообладателям. Упоминание сервиса предназначено для обозначения совместимости и не означает наличия лицензии, разрешения или партнёрства. Разрешения на использование сторонних материалов настоящим README не предоставляются.

Права на музыкальные произведения, записи, обложки и тексты принадлежат их правообладателям. Пользователю необходимо иметь законные основания для доступа к контенту и использования любых альтернативных записей, соблюдать действующие условия сервиса и применимое законодательство. Наличие ссылки на сторонний ресурс не подтверждает наличие у него прав на распространение записи.

- [Условия использования Яндекс Музыки](https://yandex.ru/legal/music_termsofuse/)
- [Правила использования логотипа Яндекса](https://yandex.ru/company/rules/logotype/)

Правообладатель может сообщить о спорном материале через [Issues](https://github.com/thetunix/ymm/issues/new) или воспользоваться предусмотренными GitHub процедурами обращения. Укажите конкретный материал и основание обращения, чтобы автор мог проверить его и принять необходимые меры. Эта информация не ограничивает права правообладателей.
