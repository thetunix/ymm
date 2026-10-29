# iOS releases

## 0.3.0 — build 6 — 2026-10-11

- Native output-route names and IDs, including Bluetooth headphones.
- Audio-session interruption, route removal and media-services reset notifications.
- Explicit native session activation before requested playback.
- System route picker.
- Server UI: six-band equalizer, factory presets and device-local per-output profiles.
- Player recovery: interrupted/closed audio contexts, offline local-file retries and network restoration.
- Rotor requests: single-track continuation cursor, JSON feedback with batch-id, and fresh-batch deduplication.

Unsigned artifact: `YMM-Music-v0.3.0-build6-2026-10-11-unsigned`.

Validation: macOS/Xcode arm64 build succeeded; Chrome full-player audio, equalizer DSP,
per-device state, offline local recovery and touch-seek regressions passed.
Actual iPhone calls, Bluetooth switching and authenticated live Rotor playback remain
device/user verification steps; browser bridge mocks do not establish those results.

Install with the same bundle identity without deleting the existing app to preserve
its device-local tracks. The new native capabilities require this IPA; refreshing
the old IPA only updates the web interface.
