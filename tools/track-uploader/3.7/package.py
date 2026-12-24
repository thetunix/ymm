"""Reproduce the reviewed companion ZIP without GitHub credentials or user media."""
from hashlib import sha256
from pathlib import Path
import sys
from tempfile import NamedTemporaryFile
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parent
NAME = 'YMM_Track_Uploader_V3_7.zip'
DIGEST = '35dac0a273fcfc29618cc9a40ac3ac662670d28dfbcd605db47217dea6e90712'
# Fixed source archive timestamps and order make this byte-identical to the
# reviewed portable distribution. Do not glob local state into the ZIP.
FILES = (
    ('START.bat', (5, 30, 50)), ('YMM_Track_Uploader.html', (5, 41, 4)),
    ('album_order.js', (5, 30, 50)), ('library_index.js', (5, 37, 36)),
    ('library_panel.js', (5, 41, 4)), ('search_server.py', (5, 36, 44)),
    ('album_link.js', (5, 41, 4)), ('task_flow.js', (5, 41, 4)),
    ('task_flow.css', (5, 41, 4)), ('official_refs.js', (5, 41, 4)),
    ('official_flow.js', (5, 41, 4)), ('credentials.js', (5, 41, 4)),
    ('credential_store.py', (5, 41, 4)), ('official_order_model.js', (5, 41, 4)),
    ('official_order.js', (5, 41, 4)), ('README.txt', (5, 41, 4)),
)

if __name__ == '__main__':
    dest = Path(sys.argv[1]) / NAME
    with NamedTemporaryFile(dir=dest.parent) as tmp:
        with ZipFile(tmp, 'w') as archive:
            for name, time in FILES:
                info = ZipInfo(name, (2026, 12, 23, *time))
                info.create_system = 3
                info.external_attr = 0o100644 << 16
                archive.writestr(info, (ROOT / name).read_bytes(),
                                 compress_type=ZIP_DEFLATED, compresslevel=9)
        tmp.seek(0)
        data = tmp.read()
        if sha256(data).hexdigest() != DIGEST:
            raise SystemExit('Companion ZIP does not match the reviewed 3.7 distribution')
        dest.write_bytes(data)
        print(f'{sha256(data).hexdigest()}  {dest}')
