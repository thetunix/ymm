"""Recolor the checked-in, antialiased iPhone/Windows logo as neutral missing art.

The PNG deterministically derives both existing public fallback URLs without
changing the app icon or branded startup reveal. Used only when updating art:
python scripts/generate-cover-fallbacks.py (requires Pillow).
"""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
PAPER, STRIPES = 72, 150  # graphite #484848, muted #969696 stripes
with Image.open(ROOT / "src-tauri/icons/icon.png") as original:
    # Red is the highest-contrast channel in the opaque yellow-on-black source.
    # Preserve the native coverage at antialiased edges, not just a threshold.
    red = original.getchannel("R")
    low, high = red.getextrema()
    art = red.point([round(PAPER + (STRIPES - PAPER) * max(0, min(1, (i - low) / (high - low)))) for i in range(256)])
    for name in ("track", "album"):
        art.save(ROOT / f"public/img/{name}-fallback.png", optimize=True)
