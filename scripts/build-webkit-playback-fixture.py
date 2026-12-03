"""Create test-only audio and macOS probe metadata outside the release bundle."""
import math
import pathlib
import plistlib
import shutil
import struct
import wave

root = pathlib.Path('build/webkit-fixture')
shutil.copytree('build/ios-shell', root, dirs_exist_ok=True)
with wave.open(str(root / 'fixture.wav'), 'wb') as audio:
    audio.setnchannels(1)
    audio.setsampwidth(2)
    audio.setframerate(24000)
    audio.writeframes(b''.join(struct.pack('<h', round(math.sin(i * 2 * math.pi * 220 / 24000) * 3000)) for i in range(24000 * 20)))
shutil.copyfile(root / 'fixture.wav', root / 'no-cors.wav')
bundle = pathlib.Path('build/WebKitPlaybackTest.app/Contents')
(bundle / 'MacOS').mkdir(parents=True, exist_ok=True)
(bundle / 'Info.plist').write_bytes(plistlib.dumps({
    'CFBundleIdentifier': 'com.ymm.playback-probe',
    'CFBundleExecutable': 'WebKitPlaybackTest',
    'CFBundlePackageType': 'APPL',
    'NSAppTransportSecurity': {'NSAllowsArbitraryLoadsInWebContent': True},
}))


(root / 'album-cover.svg').write_text('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="#eee"/><circle cx="200" cy="190" r="125" fill="#76523b"/><text x="200" y="235" text-anchor="middle" fill="#fff" font-size="90">YMM</text></svg>')
