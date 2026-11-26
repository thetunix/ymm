import pathlib, struct, zlib, math
size=256
raw=bytearray()
for y in range(size):
    raw.append(0)
    for x in range(size):
        d=(x-127.5)**2+(y-127.5)**2
        # yellow music note on a dark circular field
        note=(130<=x<=146 and 62<=y<=170) or (140<=x<=190 and 62<=y<=82) or ((x-115)**2+(y-170)**2<29**2)
        raw.extend((255,211,0,255) if note else (19,21,26,255) if d<125**2 else (0,0,0,0))
def chunk(name,data):
    return struct.pack('>I',len(data))+name+data+struct.pack('>I',zlib.crc32(name+data)&0xffffffff)
png=b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',size,size,8,6,0,0,0))+chunk(b'IDAT',zlib.compress(raw))+chunk(b'IEND',b'')
p=pathlib.Path('src-tauri/icons');p.mkdir(exist_ok=True)
(p/'icon.ico').write_bytes(struct.pack('<HHHBBBBHHII',0,1,1,0,0,0,0,1,32,len(png),22)+png)
(p/'icon.png').write_bytes(png)
