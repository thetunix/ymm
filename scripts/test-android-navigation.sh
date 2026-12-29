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
