#!/usr/bin/env bash
# Execute ONLY inside a disposable GitHub-hosted CI emulator, never on a user's device.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted ]]
[[ $(adb shell getprop ro.kernel.qemu | tr -d '\r') == 1 || $(adb shell getprop ro.boot.qemu | tr -d '\r') == 1 ]]
cd "$(dirname "$0")/.."
version=$(node -p "require('./package.json').version")
old="$RUNNER_TEMP/ymm-0.9.27-public.apk"; new="out/release/YMM-Music-v${version}-Android.apk"
curl -fsSL --retry 3 https://github.com/thetunix/ymm/releases/download/v0.9.27/YMM-Music-v0.9.27-Android.apk -o "$old"
printf '%s  %s\n' f21861efd91cccc7d40cdd79b55704dc4bbba48089c5f4afbcdec5bd49c3157e "$old" | sha256sum --check
# Instrumentation may leave a fixture installed on this disposable emulator.
if adb shell pm path com.ymm.music | grep -q '^package:'; then adb uninstall com.ymm.music; fi
adb install "$old"
adb root; adb wait-for-device
[[ $(adb shell id -u | tr -d '\r') == 0 ]]
fixture=/data/data/com.ymm.music/files/ymm-ci-local-track.mp3
adb shell run-as com.ymm.music mkdir -p files
adb shell "run-as com.ymm.music sh -c 'cat > files/ymm-ci-local-track.mp3'" < public/silence.mp3
adb install -r "$new"
adb shell dumpsys package com.ymm.music | tr -d '\r' | grep -F "versionName=$version" >/dev/null
adb exec-out cat "$fixture" | cmp - public/silence.mp3
echo 'In-place upgrade from v0.9.27 preserved the private local audio fixture.'
