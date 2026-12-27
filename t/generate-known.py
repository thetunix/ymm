"""Generate isolated GitHub Pages reserve pages from verified original public metadata only."""
from pathlib import Path
import datetime, html, json, re, urllib.request

ROOT=Path(__file__).resolve().parent
BASE="https://thetunix.github.io/ymm/t/"
SOURCE="https://raw.githubusercontent.com/thetunix/ymm-share/main/lib/original-snapshot.json"
LIB="https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/main/"
INSTALL="https://github.com/thetunix/ymm/releases/latest"
NUM=re.compile(r"[1-9][0-9]{0,19}")
CUSTOM=re.compile(r"u[1-9][0-9]{0,19}")
COVER=re.compile(r"https://avatars\.(?:mds\.)?yandex\.net/get-music-content/[A-Za-z0-9._~-]+/[A-Za-z0-9._~-]+/(?:m?[1-9][0-9]{1,3}x[1-9][0-9]{1,3}|orig)")
EXT=re.compile(r"\.(?:png|jpe?g|webp)",re.I)
def get_json(url):
    with urllib.request.urlopen(urllib.request.Request(url,headers={"Accept":"application/json"}),timeout=10) as f:
        raw=f.read(2_000_001)
    if len(raw)>2_000_000: raise ValueError("metadata too large")
    return json.loads(raw)
def text(v):
    if not isinstance(v,str) or len(v)>180: return ""
    return re.sub(r"[\x00-\x1f\x7f\u202A-\u202E\u2066-\u2069]"," ",v).strip()
def artist(r):
    a=r.get("artists")
    return text(", ".join(x.get("name","") for x in a if isinstance(x,dict) and isinstance(x.get("name"),str))) if isinstance(a,list) else text(r.get("artistName") or r.get("artist"))
def render(id,record):
    esc=lambda v:html.escape(v,quote=True)
    custom=CUSTOM.fullmatch(id) is not None
    title=record.get("title","") or "Трек недоступен"
    subtitle=record.get("artist","") or ("Этого трека пока нет в публичном каталоге." if not record else "")
    cover=record.get("cover","")
    native="ymm://track/"+id
    original="https://music.yandex.ru/track/"+id
    canonical=BASE+id+"/"
    og='<meta property="og:type" content="website"><meta property="og:site_name" content="YMM Music"><meta property="og:title" content="'+esc(title)+'"><meta property="og:description" content="'+esc(subtitle)+'"><meta property="og:url" content="'+canonical+'"><meta name="twitter:card" content="'+("summary_large_image" if cover else "summary")+'">'
    if cover: og+='<meta property="og:image" content="'+esc(cover)+'"><meta property="og:image:alt" content="'+esc(title)+'"><meta name="twitter:image" content="'+esc(cover)+'">'
    button='<a id="open-app" class="open" href="'+native+'">Открыть в YMM</a>' if record else ""
    official='<a id="official" href="'+original+'">Открыть в Яндекс Музыке</a>' if not custom else ""
    csp="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' https://avatars.yandex.net https://avatars.mds.yandex.net https://raw.githubusercontent.com https://thetunix.github.io; base-uri 'none'; form-action 'none'"
    return '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="'+csp+'"><title>'+esc(title)+'</title><link rel="canonical" href="'+canonical+'"><meta name="description" content="'+esc(subtitle)+'"><link rel="stylesheet" href="../style.css">'+og+'</head><body><main>'+('<img src="'+esc(cover)+'" alt="" width="400">' if cover else "")+'<h1>'+esc(title)+'</h1><p>'+esc(subtitle)+'</p>'+button+'<div class="links"><a href="'+INSTALL+'">Скачать YMM</a>'+official+'</div><p class="hint">Если приложение не открылось, нажмите кнопку ещё раз.</p></main>'+('<script defer src="../open-static.js"></script>' if button else "")+'</body></html>\n'
def main():
    original=get_json(SOURCE)
    db=get_json(LIB+"custom_tracks.json")
    snapshot=json.loads((ROOT.parent/"metadata.json").read_text(encoding="utf-8"))
    out={}
    now=datetime.datetime.now(datetime.timezone.utc)
    for id,r in original.items():
        try: checked=datetime.datetime.fromisoformat(r.get("checkedAt",""))
        except (ValueError,TypeError): continue
        if not NUM.fullmatch(id) or r.get("provenance")!="https://music.yandex.ru/track/"+id or checked.tzinfo is None or checked>now: continue
        t,a,c=text(r.get("title")),text(r.get("artist")),r.get("cover","")
        if t and a and isinstance(c,str) and COVER.fullmatch(c): out[id]={"title":t,"artist":a,"cover":c}
    official_count=len(out)
    for id,r in db.get("uploads",{}).items():
        if not CUSTOM.fullmatch(id) or not isinstance(r,dict): continue
        t,a=text(r.get("title")),artist(r)
        if not t: continue
        ext=db.get("covers",{}).get(id,"");cover=LIB+"covers/"+id+ext if isinstance(ext,str) and EXT.fullmatch(ext) else ""
        if not cover:
            for aid,b in db.get("albums",{}).items():
                e=b.get("cover","")
                if re.fullmatch(r"a[0-9]{1,20}",aid) and id in map(str,b.get("trackIds",[])) and isinstance(e,str) and EXT.fullmatch(e):
                    cover=LIB+"covers/albums/"+aid+e;break
        if not cover and snapshot.get(id,{}).get("embedded") is True: cover="https://thetunix.github.io/ymm/covers/"+id+".webp"
        out[id]={"title":t,"artist":a,"cover":cover}
    if len(out)>1000: raise ValueError("catalog too large")
    old=[]
    if (ROOT/"known.json").exists(): old=json.loads((ROOT/"known.json").read_text(encoding="utf-8")).get("ids",[])
    for id,r in out.items():
        d=ROOT/id;d.mkdir(exist_ok=True);(d/"index.html").write_text(render(id,r),encoding="utf-8")
    for id in set(old)-set(out):
        if isinstance(id,str) and (NUM.fullmatch(id) or CUSTOM.fullmatch(id)) and (ROOT/id/"index.html").exists():
            (ROOT/id/"index.html").write_text(render(id,{}),encoding="utf-8")
    (ROOT/"known.json").write_text(json.dumps({"ids":sorted(out),"checkedAt":now.isoformat()},ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print("official",official_count,"custom",len(out)-official_count,"total",len(out))
if __name__=="__main__": main()
