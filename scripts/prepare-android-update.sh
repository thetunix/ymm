#!/usr/bin/env bash
# Trusted main CI only. Never cache or upload signing material.
set -euo pipefail
[[ ${GITHUB_REF:-} == refs/heads/main && ${GITHUB_EVENT_NAME:-} != pull_request ]]
: "${GITHUB_OUTPUT:?}" "${RUNNER_TEMP:?}" "${ANDROID_HOME:?}"
pin=f2d29e2df1d43185618dff120e1987238ebc497ae7ae5ac26c1aa59e5994033a
hold() { printf 'eligible=false\n' >> "$GITHUB_OUTPUT"; printf '::notice::Android update withheld: %s. Other platforms may publish.\n' "$1"; exit 0; }
[[ -n ${KEYSTORE_B64:-} && -n ${STORE_PASSWORD:-} && -n ${KEY_ALIAS:-} && -n ${KEY_PASSWORD:-} ]] || hold 'no owner-configured signing identity'
umask 077
key=$(mktemp "$RUNNER_TEMP/ymm-key.XXXXXXXX")
trap 'rm -f -- "$key"' EXIT
printf '%s' "$KEYSTORE_B64" | base64 --decode > "$key"
unset KEYSTORE_B64
actual=$(keytool -exportcert -keystore "$key" -alias "$KEY_ALIAS" -storepass:env STORE_PASSWORD | sha256sum | cut -d' ' -f1)
[[ $actual == "$pin" ]] || hold 'certificate differs from the published v0.9.27 APK'
# Do not pass password or key material to Gradle/dependencies.
env -u STORE_PASSWORD -u KEY_PASSWORD -u KEY_ALIAS gradle -p android --no-daemon :app:assembleRelease
version=$(node -p "require('./package.json').version")
mkdir -p out/release
out="out/release/YMM-Music-v${version}-Android.apk"
tools="$ANDROID_HOME/build-tools/35.0.0"
"$tools/apksigner" sign --ks "$key" --ks-key-alias "$KEY_ALIAS" --ks-pass env:STORE_PASSWORD --key-pass env:KEY_PASSWORD --out "$out" android/app/build/outputs/apk/release/app-release-unsigned.apk
signer=$("$tools/apksigner" verify --verbose --print-certs "$out" | sed -n 's/^Signer #1 certificate SHA-256 digest: //p')
[[ $signer == "$pin" ]]
"$tools/aapt" dump badging "$out" > "$RUNNER_TEMP/ymm-update-metadata"
grep -F "package: name='com.ymm.music'" "$RUNNER_TEMP/ymm-update-metadata" | grep -F "versionName='$version'" >/dev/null
printf 'eligible=true\n' >> "$GITHUB_OUTPUT"
