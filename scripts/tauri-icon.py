"""Validate the checked-in Windows icon; --rebuild is only for artwork maintainers.

src-tauri/icons/icon.png contains the unaltered RGBA pixels of Icon-1024.png
from Assets.car in YMM v0.9.23's published iOS IPA. Apple applies a launcher
mask to that opaque image; only our ICO receives a rounded outer silhouette.
No Pillow, Swift or network dependency during a normal Windows build.
"""
import argparse
import io
import pathlib
import struct

ROOT = pathlib.Path(__file__).resolve().parents[1]
ICO = ROOT / "src-tauri/icons/icon.ico"
SOURCE = ICO.with_suffix(".png")
# Also give icon consumers that only read the first entry a full-size image.
SIZES = (256, 128, 96, 64, 48, 40, 32, 24, 20, 16)
PNG = b"\x89PNG\r\n\x1a\n"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def encode_dib(image):
    size = image.width
    pixels = image.tobytes("raw", "BGRA", 0, -1)  # DIB rows are bottom-up
    alpha = image.getchannel("A")
    pitch = ((size + 31) // 32) * 4
    mask = bytearray(pitch * size)
    for y in range(size):
        for x in range(size):
            if alpha.getpixel((x, size - 1 - y)) == 0:
                mask[y * pitch + x // 8] |= 0x80 >> (x % 8)
    return struct.pack("<IiiHHIIiiII", 40, size, size * 2, 1, 32,
                       0, len(pixels), 0, 0, 0, 0) + pixels + mask


def rebuild():
    from PIL import Image, ImageDraw  # developer-only: python -m pip install Pillow

    with Image.open(SOURCE) as src:
        require(src.mode == "RGBA" and src.size == (1024, 1024),
                "Expected the original 1024px RGBA iOS AppIcon")
        art = src.copy()
    mask = Image.new("L", art.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, 1023, 1023), radius=229, fill=255)
    art.putalpha(mask)
    directory = bytearray(struct.pack("<HHH", 0, 1, len(SIZES)))
    images = bytearray()
    for size in SIZES:
        image = art.resize((size, size), Image.Resampling.LANCZOS)
        # Suppress near-transparent Lanczos ringing at the outermost corners.
        image.putalpha(image.getchannel("A").point(lambda a: 0 if a <= 3 else a))
        if size == 256:
            out = io.BytesIO()
            image.save(out, format="PNG", optimize=True)
            data = out.getvalue()
        else:
            data = encode_dib(image)
        offset = 6 + 16 * len(SIZES) + len(images)
        directory += struct.pack("<BBBBHHII", size % 256, size % 256, 0, 0,
                                 1, 32, len(data), offset)
        images += data
    ICO.write_bytes(directory + images)


def icon_frames():
    data = ICO.read_bytes()
    require(data[:6] == struct.pack("<HHH", 0, 1, len(SIZES)),
            "Invalid Windows ICONDIR")
    frames = {}
    end = 6 + 16 * len(SIZES)
    for index, size in enumerate(SIZES):
        w, h, colors, reserved, planes, depth, length, offset = struct.unpack_from(
            "<BBBBHHII", data, 6 + index * 16)
        require((w or 256, h or 256, colors, reserved, planes, depth)
                == (size, size, 0, 0, 1, 32), "Unexpected Windows icon dimensions")
        require(length > 40 and offset == end and offset + length <= len(data),
                "Invalid Windows icon offsets")
        image = data[offset:offset+length]
        if size == 256:
            require(image.startswith(PNG) and struct.unpack_from(">IIBB", image, 16)
                    == (256, 256, 8, 6), "Invalid full-size RGBA icon")
        else:
            require(struct.unpack_from("<IiiHH", image) == (40, size, 2 * size, 1, 32),
                    "Invalid 32-bit Windows DIB")
        frames[size] = image
        end = offset + length
    require(end == len(data), "Unexpected trailing icon data")
    return frames


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rebuild", action="store_true", help="regenerate from the iPhone artwork with Pillow")
    args = parser.parse_args()
    if args.rebuild:
        rebuild()
    icon_frames()
    print("Verified Windows app icon:", ", ".join(map(str, reversed(SIZES))), "pixels")
