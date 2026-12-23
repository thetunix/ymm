# Native Windows Acrylic regression

This is a renderer integration test, not a Linux Chromium screenshot. Run it in an interactive Windows session with the Microsoft Edge WebView2 Runtime, on the unpacked candidate (`ymm-rust.exe` next to its installed `runtime\`). It can reuse output from the existing Windows build; no second compilation and no third-party test driver are needed.

```powershell
node tests/windows-acrylic-native.cjs 'C:\path\to\candidate\ymm-rust.exe' 'C:\temp\ymm-acrylic-new-results'
```

The results directory must not already exist. Close YMM before running: the production app uses a single instance and a fixed loopback port. The test stops without touching an existing process. It copies the production binary unmodified, supplies disposable application and WebView2 data roots, and serves the **actual bundled** UI files with local synthetic metadata plus a measurement script. It does not log in, send listening history, install the candidate, set machine policy, or enable remote debugging. The original, uninstrumented server and installer startup are covered separately by the release smoke test.

The test uses Win32 to size its own window, then measures CSS geometry at both physical sizes (1440 and 2560 pixels or available display dimensions) in Acrylic/Mica with both transparency modes. `report.json` records client size, zoom, exact right-edge gaps, navigation/cover positions, and accepted native material. For Acrylic it tests scroll-state changes and uses Win32 `PrintWindow` for screenshots of only the test HWND, never the active desktop. Pixel comparisons are reported only when that capture returns nonblank colored pixels. The collection is synthetic: visual results do not prove anything about account data or online playback.
