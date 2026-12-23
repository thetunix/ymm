"""Read bounded ID3 prefixes only. No audio is stored in the website."""
import io, json, os, re, urllib.request, concurrent.futures
from mutagen.id3 import ID3
from PIL import Image
base='https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/main/'
db=json.load(urllib.request.urlopen(base+'custom_tracks.json',timeout=15))
os.makedirs('covers',exist_ok=True)
def extract(id):
    try:
        req=urllib.request.Request(base+'tracks/'+id,headers={'Range':'bytes=0-2097151'})
        with urllib.request.urlopen(req,timeout=12) as f:
            tags=ID3(io.BytesIO(f.read(2097152)))
        def value(key):
            text=str(tags.get(key,'')).strip()
            if re.search('[一-鿿㐀-䶿]',text):
                try:text=text.encode('utf-16be').decode('utf-16le')
                except UnicodeError:pass
            elif re.search('[À-ÿ]{3}',text):
                try:text=text.encode('latin1').decode('cp1251')
                except UnicodeError:pass
            text=re.sub(r'\s*\[muzfo.net\]','',text)
            if re.search(r'http|www\.|muzclub|muzfo',text,re.I):return ''
            return text[:200]
        m={'title':value('TIT2'),'artist':value('TPE1')}
        pics=tags.getall('APIC')
        if pics and id not in db.get('covers',{}) and id not in {'153436984','25319594','69420846','u1797716893008818867'}:
            try:
                im=Image.open(io.BytesIO(pics[0].data))
                if im.width*im.height<20000000:
                    im.thumbnail((600,600))
                    im.convert('RGB').save('covers/'+id+'.webp',quality=84)
                    m['embedded']=True
            except Exception:pass
        return id,m
    except Exception as e:
        print(id,type(e).__name__)
        return id,{}
ids=[k for k,t in db['tracks'].items() if re.fullmatch('u?[0-9]+',k) and t.get('enabled',True)]
with concurrent.futures.ThreadPoolExecutor(4) as pool:
    result=dict(pool.map(extract,ids))
print('Tags',sum(bool(x) for x in result.values()),'Artwork',sum(bool(x.get('embedded')) for x in result.values()))
json.dump(result,open('tags.json','w'))