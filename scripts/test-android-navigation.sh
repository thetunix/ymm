#!/usr/bin/env bash
# This script changes navigation mode only on an isolated Android emulator.
set -euo pipefail
test "$(adb shell getprop ro.kernel.qemu | tr -d '\r')" = 1
mkdir -p out/nav-test
adb install -r -g android/app/build/outputs/apk/debug/app-debug.apk
adb install -r -g android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
run() {
  local mode="$1" orientation="$2" classes="$3" log="out/nav-test/$1-$2.log"
  if ! timeout --signal=TERM --kill-after=10s 3m adb shell am instrument -w -e class "$classes" -e navMode "$mode" -e orientation "$orientation" com.ymm.music.next2.test/androidx.test.runner.AndroidJUnitRunner | tee "$log"; then
    adb logcat -d -s YMMNavQA TestRunner AndroidJUnitRunner AndroidRuntime >"out/nav-test/$1-$2-logcat.txt" || true
    return 1
  fi
  if ! grep -Eq '^OK \([0-9]+ tests?\)' "$log"; then
    adb logcat -d -s YMMNavQA TestRunner AndroidJUnitRunner AndroidRuntime >"out/nav-test/$1-$2-logcat.txt" || true
    return 1
  fi
}
original_nav=$(adb shell cmd overlay list | tr -d '\r' | awk '$1=="[x]" && $2 ~ /^com\.android\.internal\.systemui\.navbar\./{print $2; exit}')
original_auto=$(adb shell settings get system accelerometer_rotation | tr -d '\r')
original_rotation=$(adb shell settings get system user_rotation | tr -d '\r')
restore_navigation() {
  if [[ -n "$original_nav" ]]; then adb shell cmd overlay enable-exclusive --category "$original_nav" || true; fi
  if [[ "$original_rotation" =~ ^[0-3]$ ]]; then adb shell settings put system user_rotation "$original_rotation" || true; else adb shell settings delete system user_rotation || true; fi
  if [[ "$original_auto" =~ ^[01]$ ]]; then adb shell settings put system accelerometer_rotation "$original_auto" || true; else adb shell settings delete system accelerometer_rotation || true; fi
}
trap restore_navigation EXIT
adb shell settings put system accelerometer_rotation 0
for nav in threebutton gestural; do
  adb shell cmd overlay enable-exclusive --category "com.android.internal.systemui.navbar.$nav"
  adb shell settings put system user_rotation 0
  sleep 2
  run "$nav" portrait com.ymm.music.ButtonNavigationFrameTest,com.ymm.music.LauncherBrandTest
  adb shell settings put system user_rotation 1
  sleep 2
  run "$nav" landscape 'com.ymm.music.ButtonNavigationFrameTest#nativeTapOpensPackagedLyricsSettings'

done
adb pull /sdcard/Android/data/com.ymm.music.next2/files/nav-qa/. out/nav-test/
