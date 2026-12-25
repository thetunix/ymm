#!/usr/bin/env bash
# Disposable hosted emulator ONLY. Re-sign both APKs with a disposable
# test-only certificate, never the owner's release key. No test APK ships.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted ]]
[[ $(adb shell getprop ro.kernel.qemu | tr -d '\r') == 1 || $(adb shell getprop ro.boot.qemu | tr -d '\r') == 1 ]]
cd "$(dirname "$0")/.."
version=$(node -p "require('./package.json').version")
[[ "$version" == '0.9.33' ]]
tools="$ANDROID_HOME/build-tools/35.0.0"
old="$RUNNER_TEMP/ymm-next-0932-signed.apk"
new="out/release/YMM-Music-v${version}-Android-Next-unsigned.apk"
curl -fsSL --retry 3 https://github.com/thetunix/ymm/releases/download/android-next-v0.9.32/YMM-Music-v0.9.32-Android-Next.apk -o "$old"
printf '%s  %s\n' ac15fee37738420e2638b4fca20239720fcfd2c7281973caa89166a8a366fed4 "$old" | sha256sum -c -
"$tools/apksigner" verify --print-certs "$old" | grep -F "Signer #1 certificate SHA-256 digest: $(tr -d '\r\n' < android/signing/next-cert.sha256)"
"$tools/aapt" dump badging "$old" | grep -F "package: name='com.ymm.music.next'" | grep -F "versionCode='932'"
"$tools/aapt" dump badging "$new" | grep -F "package: name='com.ymm.music.next'" | grep -F "versionCode='933'"
# Fresh disposable test signer in this hosted runner only, not the owner
# release key. The second emulator runs ordinary Gradle instrumentation
# independently. Never upload this transient key or either test-signed APK.
testkey="$RUNNER_TEMP/ymm-next-upgrade-test-only.p12"
[[ ! -e "$testkey" ]]
export YMM_CI_UPGRADE_TEST_PASS="$(openssl rand -hex 32)"
trap 'unset YMM_CI_UPGRADE_TEST_PASS' EXIT
keytool -genkeypair -keystore "$testkey" -storetype PKCS12 -alias ymm-ci-upgrade-test   -storepass:env YMM_CI_UPGRADE_TEST_PASS -keyalg RSA -keysize 2048 -validity 2   -dname 'CN=YMM disposable CI update fixture' -noprompt
for pair in old new; do
 if [[ "$pair" == old ]]; then in="$old"; else in="$new"; fi
 "$tools/apksigner" sign --ks "$testkey" --ks-type PKCS12 --ks-key-alias ymm-ci-upgrade-test --ks-pass env:YMM_CI_UPGRADE_TEST_PASS --key-pass env:YMM_CI_UPGRADE_TEST_PASS --out "$RUNNER_TEMP/ymm-next-${pair}-test.apk" "$in"
done
unset YMM_CI_UPGRADE_TEST_PASS
# Fail if there is ANY existing Next install in this isolated emulator. No app is deleted.
if adb shell pm path com.ymm.music.next | grep -q '^package:'; then echo 'Emulator already has Next; refusing to alter it'; exit 1; fi
adb install "$RUNNER_TEMP/ymm-next-old-test.apk"
adb shell dumpsys package com.ymm.music.next | tr -d '\r' | grep -F 'versionCode=932' >/dev/null
adb root; adb wait-for-device
[[ $(adb shell id -u | tr -d '\r') == 0 ]]
fixture=/data/user/0/com.ymm.music.next/files/ymm-ci-next-upgrade-marker
adb shell mkdir -p /data/user/0/com.ymm.music.next/files
printf 'next-private-fixture-0932' | adb shell "cat > '$fixture'"
uid=$(adb shell stat -c '%u' /data/user/0/com.ymm.music.next | tr -d '\r'); [[ "$uid" =~ ^[0-9]+$ ]]
adb shell chown "$uid:$uid" "$fixture"
adb shell chmod 600 "$fixture"
adb install -r "$RUNNER_TEMP/ymm-next-new-test.apk"
adb shell dumpsys package com.ymm.music.next | tr -d '\r' | grep -F 'versionCode=933' >/dev/null
[[ $(adb shell cat "$fixture" | tr -d '\r') == next-private-fixture-0932 ]]
[[ $(adb shell stat -c '%u' /data/user/0/com.ymm.music.next | tr -d '\r') == "$uid" ]]
adb shell pm path com.ymm.music | grep '^package:'
# Native instrumentation uses an independent disposable emulator afterwards.
echo 'PASS in-place Android Next 932 -> 933 same-package/test-signer install preserved app UID and private fixture; legacy also installed. Production signing checked separately.'
