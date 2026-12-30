"""Read raw pre-rendered HTML as a crawler would; no scripts/media are loaded."""
import argparse,html.parser,json,pathlib,re,urllib.parse
class Page(html.parser.HTMLParser):
    def __init__(self):super().__init__();self.meta={};self.links={};self.img=[];self.scripts=[];self.forbidden=[]
    def handle_starttag(self,t,a):
        x=dict(a)
        if t=="meta" and x.get("property","").startswith("og:"):
            k=x["property"];assert k not in self.meta,k;self.meta[k]=x.get("content","")
        if t=="a" and x.get("id"):self.links[x["id"]]=x.get("href","")
        if t=="img":self.img.append(x.get("src",""))
        if t=="script":self.scripts.append(x.get("src",""))
        if t in ("audio","source","iframe","embed","object","video"):self.forbidden.append(t)
def check(root):
    d=json.loads((root/"t/known.json").read_text())
    assert d["schema"]==2 and re.fullmatch(r"[a-f0-9]{40}",d["catalogSha"])
    ids=set(d["ids"]);withcover=set(d["withCover"]);complete=set(d["complete"])
    assert len(ids)==len(d["ids"]) and withcover<=ids and complete<=withcover
    assert not ids.intersection(d["unavailable"]);assert ids-complete==set(d["incomplete"])
    for id in ids:
        assert re.fullmatch(r"u?[1-9][0-9]{0,19}",id)
        p=Page();p.feed((root/"t"/id/"index.html").read_text())
        m=p.meta;assert m["og:title"].strip(),id
        assert m["og:url"]=="https://thetunix.github.io/ymm/t/"+id+"/",id
        assert m["og:site_name"]=="YMM Music" and m["og:type"]=="website",id
        assert p.links["open-app"]=="ymm://track/"+id,id
        assert ("official" in p.links)==(not id.startswith("u")),id
        assert p.scripts==["../open-static.js"],id
        assert not p.forbidden,id
        missing=[]
        if not m.get("og:description","").strip():missing.append("artist")
        if not m.get("og:image"):missing.append("cover")
        assert missing==d["incomplete"].get(id,[]),id
        if id in withcover:
            c=m["og:image"];assert p.img==[c],id
            u=urllib.parse.urlsplit(c);assert u.scheme=="https" and u.hostname in ("avatars.yandex.net","avatars.mds.yandex.net","music-avatars.music.yandex.net","raw.githubusercontent.com","thetunix.github.io"),id
            if u.hostname=="raw.githubusercontent.com":assert "/covers/" in u.path and "/tracks/" not in u.path,id
        else:assert not m.get("og:image") and not p.img,id
    print(json.dumps({"pages":len(ids),"complete":len(complete),"withCover":len(withcover),"withoutCover":sorted(ids-withcover),"unavailable":d["unavailable"]},ensure_ascii=False))
if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--root",type=pathlib.Path,default=pathlib.Path(__file__).parent.parent);check(p.parse_args().root)
