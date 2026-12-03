# YMM for Android

Android 8.0 or later. The shared YMM interface is bundled in the APK; no web server is needed. Log in with a Yandex Music OAuth token and an account entitled to play the selected tracks.

The native Media3 service owns playback, the queue, audio focus and the media notification. OAuth is encrypted with an Android Keystore AES key. The bridge only accepts messages from the bundled application origin. Local imports stay on this device.

Build from the repository root:

```sh
node scripts/build-ios-direct.cjs
node scripts/install-ios-ui-asset.cjs
node scripts/package-android.cjs
cd android
gradle :app:assembleDebug
```

Java 17, Android SDK 35 and Gradle 8.11.1 are required. The Android APK workflow also runs token-storage, bundled-login and background-queue tests on an Android emulator. The downloadable development APK is signed with the build runner debug certificate; it is intended for direct installation, not the Play Store.
