#!/usr/bin/env bash
# This script changes navigation mode only on an isolated Android emulator.
set -euo pipefail
test "$(adb shell getprop ro.kernel.qemu | tr -d '\r')" = 1
mkdir -p out/nav-test
adb install -r -g android/app/build/outputs/apk/debug/app-debug.apk
adb install -r -g android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
run() {
  local mode="$1" classes="$2" log="out/nav-test/$1.log"
  adb shell am instrument -w -e class "$classes" -e navMode "$mode" com.ymm.music.next2.test/androidx.test.runner.AndroidJUnitRunner | tee "$log"
  grep -Eq '^OK \([0-9]+ tests?\)' "$log"
}
adb shell settings put system accelerometer_rotation 0
for nav in threebutton gestural; do
  adb shell cmd overlay enable-exclusive --category "com.android.internal.systemui.navbar.$nav"
  sleep 2
  run "$nav" com.ymm.music.ButtonNavigationFrameTest,com.ymm.music.LauncherBrandTest
done
