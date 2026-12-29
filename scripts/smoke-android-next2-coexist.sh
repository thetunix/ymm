#!/usr/bin/env bash
# Run only on a fresh isolated hosted emulator. Neither installed old package
# is re-signed, upgraded, or removed. No release signing material is needed.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted ]]
[[ $(adb shell getprop ro.kernel.qemu | tr -d '\r') == 1 || $(adb shell getprop ro.boot.qemu | tr -d '\r') == 1 ]]
cd "$(dirname "$0")/.."
adb root; adb wait-for-device
[[ $(adb shell id -u | tr -d '\r') == 0 ]]
for package in com.ymm.music com.ymm.music.next; do
  adb shell pm path "$package" | grep '^package:'
  folder="/data/user/0/$package"
  uid=$(adb shell stat -c '%u' "$folder" | tr -d '\r')
  [[ "$uid" =~ ^[0-9]+$ ]]
  fixture="$folder/files/ymm-ci-migration-marker"
  adb shell mkdir -p "$folder/files"
  printf '%s' "$package" | adb shell "cat > '$fixture'"
  adb shell chown "$uid:$uid" "$fixture"
  adb shell chmod 600 "$fixture"
done
! adb shell pm path com.ymm.music.next2 | grep -q '^package:'
if ! timeout --signal=TERM --kill-after=20s 8m gradle -p android --no-daemon :app:connectedDebugAndroidTest; then
  adb logcat -d -s YMMNavQA TestRunner AndroidJUnitRunner AndroidRuntime || true
  exit 1
fi
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
for package in com.ymm.music com.ymm.music.next; do
  adb shell pm path "$package" | grep '^package:'
  [[ $(adb shell cat "/data/user/0/$package/files/ymm-ci-migration-marker" | tr -d '\r') == "$package" ]]
done
adb shell pm path com.ymm.music.next2 | grep '^package:'
versionCode=$(sed -nE 's/^[[:space:]]*versionCode ([0-9]+)[[:space:]]*$/\1/p' android/app/build.gradle)
[[ "$versionCode" =~ ^[0-9]+$ ]]
adb shell dumpsys package com.ymm.music.next2 | tr -d '\r' | grep -E "versionCode=${versionCode}([[:space:]]|$)"
[[ $(adb shell stat -c '%u' /data/user/0/com.ymm.music.next2 | tr -d '\r') != $(adb shell stat -c '%u' /data/user/0/com.ymm.music.next | tr -d '\r') ]]
adb shell 'run-as com.ymm.music.next2 sh -c "test ! -e files/ymm-ci-migration-marker"'
echo 'PASS: all three package identities coexist, legacy/Next private markers retained, Next 2 isolated.'
