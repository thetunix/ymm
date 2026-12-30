"""Refresh explicitly requested public recording/album metadata; never request media."""
import argparse, concurrent.futures, html.parser, json, pathlib, re, urllib.parse, urllib.request
NUM=re.compile(r'^[1-9][0-9]{0,19}$')
COVER=re.compile(r'https://(?:avatars\.(?:mds\.)?yandex\.net|music-avatars\.music\.yandex\.net)/get-music-content/[A-Za-z0-9._~-]+/[A-Za-z0-9._~-]+/(?:m?[1-9][0-9]{1,3}x[1-9][0-9]{1,3}|orig)')
class Head(html.parser.HTMLParser):
    def __init__(self): super().__init__();self.og={};self.links=[];self.pending=None;self.buf=[];self.musicians=[];self.canonical=""
    def handle_starttag(self,tag,attrs):
        x=dict(attrs);k=x.get("property",x.get("name",""))
        if tag=="meta" and k.startswith("og:"): self.og[k]=x.get("content","")
        if tag=="meta" and k=="music:musician" and (m:=re.fullmatch(r"https://music.yandex.ru/artist/([1-9][0-9]{0,19})/?",x.get("content",""))): self.musicians.append(m[1])
        if tag=="link" and x.get("rel")=="canonical":self.canonical=x.get("href","")
        if tag=="a" and (m:=re.fullmatch(r'(?:https://music.yandex.ru)?/artist/([1-9][0-9]{0,19})/?',x.get('href',''))):self.pending=m[1];self.buf=[]
    def handle_data(self,d):
        if self.pending:self.buf.append(d)
    def handle_endtag(self,t):
        if t=='a' and self.pending:self.links.append((self.pending,''.join(self.buf).strip()));self.pending=None
class SafeRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,req,fp,code,msg,headers,newurl):
        u=urllib.parse.urlsplit(newurl)
        if u.scheme!='https' or u.netloc!='music.yandex.ru': raise ValueError("outside official metadata host")
        return super().redirect_request(req,fp,code,msg,headers,newurl)
def record(og,kind,id,links,musicians=(),canonical=""):
    u=urllib.parse.urlsplit(og.get("og:url",""))
    expected=rf'/(?:album/[1-9][0-9]{{0,19}}/)?track/{id}/?' if kind=="track" else rf'/album/{id}/?'
    if u.hostname!="music.yandex.ru" or not re.fullmatch(expected,u.path): raise ValueError("unverified canonical ID")
    title=og.get("og:title","").strip();desc=og.get("og:description","");artist=desc.split(" • Трек",1)[0].strip() if " • Трек" in desc else ""
    cover=og.get("og:image","").strip()
    if not COVER.fullmatch(cover): cover=""
    provenance=f"https://music.yandex.ru/{kind}/{id}"
    if kind=="album":
        if not cover: raise ValueError("album cover unavailable")
        return {"cover":cover,"source":"official","provenance":provenance}
    if not title or not artist or title=="Яндекс Музыка": raise ValueError("missing title/artist")
    result={"title":title,"artist":artist,"cover":cover,"source":"official","provenance":provenance}
    m=re.fullmatch(rf'/album/([1-9][0-9]{{0,19}})/track/{id}/?',u.path)
    if not m and canonical:
        c=urllib.parse.urlsplit(canonical);m=re.fullmatch(rf"/album/([1-9][0-9]{{0,19}})/track/{id}/?",c.path) if c.hostname=="music.yandex.ru" else None
    if m: result["albumId"]=m[1]
    names=[x.strip() for x in artist.split(",")];credits=[]
    for n in names:
        ids={a for a,b in links if b==n}
        if len(ids)!=1:break
        credits.append({"id":next(iter(ids)),"name":n})
    if len(credits)==len(names):result["artistList"]=credits
    elif len(names)==1 and len(set(musicians))==1:result["artistList"]=[{"id":musicians[0],"name":names[0]}]
    return result
def fetch(pair):
    kind,id=pair
    try:
        req=urllib.request.Request(f"https://music.yandex.ru/{kind}/{id}",headers={"User-Agent":"TelegramBot (like TwitterBot)","Accept":"text/html"})
        with urllib.request.build_opener(SafeRedirect()).open(req,timeout=12) as res:
            b=b""
            while len(b)<1024*1024 and b"</head>" not in b.lower():
                chunk=res.read(32768)
                if not chunk:break
                b+=chunk
        p=Head();p.feed(b.decode("utf-8","replace"))
        return kind,id,record(p.og,kind,id,p.links,p.musicians,p.canonical),None
    except Exception as e:return kind,id,None,str(e)[:120]
def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--catalog",type=pathlib.Path)
    parser.add_argument("--track",nargs="*",default=[]);parser.add_argument("--album",nargs="*",default=[])
    parser.add_argument("--force",action="store_true",help="Re-check requested snapshot records")
    args=parser.parse_args();root=pathlib.Path(__file__).parent
    files={"track":root/"original-snapshot.json","album":root/"album-snapshot.json"}
    data={k:json.loads(p.read_text()) if p.exists() else {} for k,p in files.items()}
    wanted={"track":set(args.track),"album":set(args.album)}
    if args.catalog:
        d=json.loads(args.catalog.read_text())
        wanted["track"].update(str(i) for k in ("tracks","renames","covers","trackMetadata") for i in d.get(k,{}) if NUM.fullmatch(str(i)))
        wanted["track"].update(str(i) for a in d.get("albums",{}).values() for i in a.get("trackIds",[]) if NUM.fullmatch(str(i)))
        wanted["track"].update(str(r.get("trackId")) for a in d.get("albumTrackRefs",{}).values() for r in a if isinstance(r,dict) and NUM.fullmatch(str(r.get("trackId"))))
        wanted["album"].update(str(a.get("albumId")) for a in d.get("uploads",{}).values() if NUM.fullmatch(str(a.get("albumId"))))
    work=[(k,i) for k,v in wanted.items() for i in sorted(v) if NUM.fullmatch(i) and (args.force or i not in data[k])]
    errors={}
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        for kind,id,result,error in pool.map(fetch,work):
            if error:errors[f"{kind}/{id}"]=error
            else:
                data[kind][id]=result
                # Checkpoint each result atomically so cloud interruption cannot
                # discard previously verified metadata.
                temp=files[kind].with_suffix(".tmp");temp.write_text(json.dumps(data[kind],ensure_ascii=False,indent=2,sort_keys=True)+"\n");temp.replace(files[kind])
    print(json.dumps({"attempted":len(work),"succeeded":len(work)-len(errors),"errors":errors},ensure_ascii=False))
if __name__=="__main__":main()
