"""Read-only Mach-O inventory from a supplied IPA; does not load native code."""
import re
import struct
import sys
import zipfile

with zipfile.ZipFile(sys.argv[1]) as archive:
    data = archive.read('Payload/Maple.app/YMNight.dylib')

if struct.unpack_from('<I', data)[0] != 0xfeedfacf:
    raise SystemExit('Not a little-endian 64-bit Mach-O')
ncmds = struct.unpack_from('<I', data, 16)[0]
offset = 32
sections = []
symbols = []
for _ in range(ncmds):
    cmd, length = struct.unpack_from('<II', data, offset)
    if cmd == 0x19:
        count = struct.unpack_from('<I', data, offset + 64)[0]
        for i in range(count):
            s = offset + 72 + i * 80
            name = data[s:s+16].split(b'\0')[0].decode()
            address, size, file_offset = struct.unpack_from('<QQI', data, s+32)
            sections.append((name, address, size, file_offset))
    elif cmd == 2:
        symoff, nsym, stroff, strsize = struct.unpack_from('<IIII', data, offset+8)
        for i in range(nsym):
            string_index, typ, sect, desc, value = struct.unpack_from('<IBBHQ', data, symoff+i*16)
            end = data.find(b'\0', stroff+string_index, stroff+strsize)
            name = data[stroff+string_index:end].decode('utf8', 'replace')
            symbols.append((name, value))
    offset += length

print('Sections:', ', '.join(name for name, *_ in sections))
print('Relevant imported/local symbols:')
for name, address in symbols:
    if re.search(r'resolver|uncensor|decrypt|crypt|base64|network|http', name, re.I):
        print(hex(address), name)
print('Relevant constant strings:')
for name, address, size, file_offset in sections:
    if name not in ('__cstring', '__ustring'):
        continue
    encoding = 'utf-16-le' if name == '__ustring' else 'utf8'
    strings = data[file_offset:file_offset+size].decode(encoding, 'replace').split('\0')
    for value in strings:
        if len(value) < 400 and re.search(r'resolver|directory|uncensor|цензур|https?://|workers\.dev|pages\.dev|trycloudflare|/scr/', value, re.I):
            print(value)
