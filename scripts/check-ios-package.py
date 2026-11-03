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
    dimensions.add(struct.unpack(">II", data[16:24]))
assert (120, 120) in dimensions, "Missing 120px iPhone icon"
assert (152, 152) in dimensions, "Missing 152px iPad icon"
print("IPA metadata PASS: arm64, executable, compiled icons, primary icon records, iPhone/iPad PNGs")
