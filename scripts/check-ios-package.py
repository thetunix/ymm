"""Validate metadata consumed by IPA installers, not just ZIP readability."""
import pathlib
import plistlib
import struct
import sys

root = pathlib.Path(sys.argv[1])
info = plistlib.loads((root / "Info.plist").read_bytes())
assert info["CFBundlePackageType"] == "APPL"
assert info["CFBundleSupportedPlatforms"] == ["iPhoneOS"]
binary = root / info["CFBundleExecutable"]
assert binary.is_file() and binary.stat().st_mode & 0o111
assert struct.unpack_from("<I", binary.read_bytes(), 4)[0] == 0x100000C
assert (root / "Assets.car").is_file(), "Compiled asset catalog is missing"
for key in ["CFBundleIcons", "CFBundleIcons~ipad"]:
    primary = info[key]["CFBundlePrimaryIcon"]
    assert primary["CFBundleIconName"] == "AppIcon"
    assert primary["CFBundleIconFiles"], "Installer has no primary icon filenames"
pngs = list(root.glob("AppIcon*.png"))
dimensions = set()
for png in pngs:
    data = png.read_bytes()
    assert data[:8] == bytes.fromhex("89504e470d0a1a0a")
    # Xcode may prepend CgBI to optimized device PNGs; locate IHDR.
    offset = 8
    found = False
    while offset + 12 <= len(data):
        length = struct.unpack_from(">I", data, offset)[0]
        kind = data[offset + 4:offset + 8]
        assert offset + 12 + length <= len(data), "Truncated PNG chunk"
        if kind == b"IHDR":
            assert length == 13
            dimensions.add(struct.unpack_from(">II", data, offset + 8))
            found = True
            break
        offset += 12 + length
    assert found, "PNG has no IHDR"
assert (120, 120) in dimensions, "Missing 120px iPhone icon"
assert (152, 152) in dimensions, "Missing 152px iPad icon"
print("IPA metadata PASS: arm64, executable, compiled icons, primary icon records, iPhone/iPad PNGs")
