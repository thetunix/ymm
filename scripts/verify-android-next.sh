#!/usr/bin/env bash
# Verification only. The owner-controlled release signer is independent of CI.
set -euo pipefail
apk="$1"
version=$(node -p "require('./package.json').version")
tools="${ANDROID_HOME:?}/build-tools/${YMM_BUILD_TOOLS:-35.0.0}"
pin=$(tr -d '\r\n' < android/signing/next2-cert.sha256)
[[ "$pin" =~ ^[a-f0-9]{64}$ ]]
certs=$("$tools/apksigner" verify --verbose --print-certs "$apk")
actual=$(printf '%s\n' "$certs" | sed -n 's/^Signer #1 certificate SHA-256 digest: //p')
[[ "$(printf '%s\n' "$certs" | grep -c '^Signer #[0-9]* certificate SHA-256 digest: ')" == 1 && "$actual" == "$pin" ]]
"$tools/aapt" dump badging "$apk" | grep -F "package: name='com.ymm.music.next2'" | grep -F "versionName='$version'"
printf 'Certificate SHA-256: %s\n' "$actual"
sha256sum "$apk"
