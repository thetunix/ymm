"""Loopback-only metadata helper; opt-in current-user Windows Credential Manager."""
import json, os, re, shutil, subprocess, threading, webbrowser, secrets, hmac
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlencode
from credential_store import WindowsCredentialStore, CredentialUnavailable, TARGETS, valid_token

LOCAL_NONCE = secrets.token_urlsafe(32)
VAULT = WindowsCredentialStore()

ROOT = Path(__file__).resolve().parent
HTML = ROOT / 'YMM_Track_Uploader.html'
CURL = shutil.which('curl.exe') or shutil.which('curl')
API = 'https://api.music.yandex.net'


CACHE_ROOT = Path(os.environ.get("LOCALAPPDATA") or os.environ.get("XDG_CACHE_HOME") or Path.home()/".cache")/"YMM"/"TrackUploader"
CACHE = CACHE_ROOT/"catalog-v31.json"
CACHE_LIMIT = 2*1024*1024
CACHE_LOCK = threading.Lock()

def valid_cache(x):
    return (isinstance(x,dict) and set(x)<=set(("schema","repo","branch","sha","tree","catalog","savedAt","titles"))
            and x.get("schema")==1 and x.get("repo")=="thetunix/FkCensorDataYMM" and x.get("branch")=="main"
            and all(isinstance(x.get(k),str) and re.fullmatch(r"[a-f0-9]{40}",x[k]) for k in ("sha","tree"))
            and isinstance(x.get("catalog"),dict)
            and all(isinstance(x["catalog"].get(k),dict) for k in ("tracks","uploads","renames","covers","albums"))
            and isinstance(x.get("titles",{}),dict) and len(x.get("titles",{}))<=600
            and all(re.fullmatch(r"[0-9]{1,20}",k) and isinstance(v,str) and len(v)<=320 for k,v in x.get("titles",{}).items())
            and isinstance(x.get("savedAt"), int))

INDEX_CACHE = CACHE_ROOT / "library-index-v32.json"
INDEX_LIMIT = 5 * 1024 * 1024

def valid_index(x):
    def ident(v, pattern):
        return isinstance(v, str) and re.fullmatch(pattern, v) is not None
    def label(v, maximum):
        return isinstance(v, str) and 0 < len(v.strip()) <= maximum
    if not isinstance(x,dict) or set(x)!={"schema","repo","branch","tree","blob","readAt","data"}:
        return False
    if x["schema"]!=1 or x["repo"]!="thetunix/FkCensorDataYMM" or x["branch"]!="main" or not all(ident(x[k],r"[a-f0-9]{40}") for k in ("tree","blob")) or not isinstance(x["readAt"],int):
        return False
    d=x["data"]
    if not isinstance(d,dict) or set(d)!={"artists","tracks","albumIds"} or not all(isinstance(v,list) and len(v)<=30000 for v in d.values()):
        return False
    return (all(isinstance(a,dict) and set(a)=={"id","name"} and ident(a["id"],r"[1-9]\d{0,19}") and label(a["name"],160) for a in d["artists"])
        and all(isinstance(t,dict) and set(t)=={"id","title","artistIds"} and ident(t["id"],r"u?[1-9]\d{0,19}") and label(t["title"],320) and isinstance(t["artistIds"],list) and len(t["artistIds"])<=30 and all(ident(i,r"[1-9]\d{0,19}") for i in t["artistIds"]) for t in d["tracks"])
        and all(ident(i,r"a[1-9]\d{0,19}") for i in d["albumIds"]))

def write_cache(x, validator=valid_cache, file=CACHE):
    import tempfile
    if not validator(x): raise ValueError("Некорректный кэш каталога.")
    with CACHE_LOCK:
        CACHE_ROOT.mkdir(parents=True,exist_ok=True)
        with tempfile.NamedTemporaryFile(mode="w",encoding="utf-8",dir=CACHE_ROOT,delete=False) as f:
            name=f.name
            try:
                json.dump(x,f,ensure_ascii=False,separators=(",",":"))
            except BaseException:
                f.close()
                Path(name).unlink(missing_ok=True)
                raise
        try:
            os.replace(name,file)
        finally:
            Path(name).unlink(missing_ok=True)

def yandex_search(query, track_id, token, kind="track"):
    if kind not in ("track", "album", "artist"):
        raise ValueError("Некорректный тип поиска.")
    if not CURL:
        raise ValueError('Не найден curl. В Windows 10/11 он обычно установлен.')
    if not isinstance(token, str) or not re.fullmatch(r'[A-Za-z0-9._~+\-/=]{10,4096}', token):
        raise ValueError('Некорректный OAuth-токен Яндекс Музыки.')
    if track_id:
        if not re.fullmatch(r'\d{1,20}', track_id):
            raise ValueError('Некорректный ID трека.')
        url = API + '/' + (kind+'s') + '/' + track_id + ('/with-tracks' if kind=='album' else '')
    else:
        if not isinstance(query, str) or not 1 <= len(query) <= 300:
            raise ValueError('Введи от 1 до 300 символов.')
        url = API + '/search?' + urlencode({'text': query, 'type': kind, 'page': 0, 'nocorrect': 'false'})
    # Pass token via stdin, not command line; disable user curl configuration and redirects.
    config = ('header = "Authorization: OAuth ' + token + '"\n'
              'header = "X-Yandex-Music-Client: YandexMusicDesktopAppWindows/5.13.2"\n'
              'header = "Accept: application/json"\n')
    try:
        proc = subprocess.run([CURL, '-q', '--config', '-', '--silent', '--show-error', '--compressed', '--connect-timeout', '8', '--max-time', '22', '--max-filesize', '5000000', '--write-out', '\n%{http_code}', '--url', url], input=config.encode(), stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=25)
    except (OSError, subprocess.TimeoutExpired):
        raise ValueError('Не удалось подключиться к Яндекс Музыке. Проверь интернет.') from None
    if proc.returncode:
        raise ValueError('Ошибка соединения с API Яндекс Музыки (curl '+str(proc.returncode)+').')
    raw, _, code = proc.stdout.rpartition(b'\n')
    if code != b'200':
        if code in (b'401', b'403'):
            raise ValueError('Яндекс отклонил запрос (HTTP '+code.decode()+'). Проверь OAuth-токен или доступ к API.')
        raise ValueError('Яндекс Музыка: HTTP '+code.decode('ascii', 'replace'))
    try:
        payload=json.loads(raw)
        result=payload.get('result',payload) if isinstance(payload,dict) else payload
        items = (result if isinstance(result, list) else [result]) if track_id else (result or {}).get(kind+'s', {}).get('results', [])
        if kind=='artist':
            items=[a.get('artist',a) for a in items if isinstance(a,dict)]
        if kind=='album' and track_id:
            flattened=[]
            for a in items:
                if isinstance(a,dict):
                    meta=a.get('album') if isinstance(a.get('album'),dict) else a
                    flattened.append(dict(meta,volumes=a.get('volumes',meta.get('volumes',[]))))
            items=flattened
        return {'items': [t for t in items[:50] if isinstance(t, dict)]}
    except (ValueError, AttributeError, TypeError):
        raise ValueError('Неожиданный ответ Яндекс Музыки.') from None


def yandex_batch_tracks(ids, token):
    # Existing official catalog metadata endpoint, bounded to 50 exact IDs.
    # No stream, download-info, audio URL or alternate provider is consulted.
    if not isinstance(ids,list) or not 1<=len(ids)<=50 or not all(isinstance(i,str) and re.fullmatch(r'[1-9]\d{0,19}',i) and not re.fullmatch(r'600000001\d{6}',i) for i in ids):
        raise ValueError('Нужны числовые ID оригинальных треков (до 50).')
    if not CURL or not isinstance(token,str) or not re.fullmatch(r'[A-Za-z0-9._~+\-/=]{10,4096}',token):
        raise ValueError('Проверь OAuth Яндекс Музыки.')
    ids=list(dict.fromkeys(ids)); config=('header = "Authorization: OAuth '+token+'"\n'+'header = "X-Yandex-Music-Client: YandexMusicDesktopAppWindows/5.13.2"\n'+'header = "Accept: application/json"\n')
    try:
        proc=subprocess.run([CURL,'-q','--config','-','--silent','--show-error','--compressed','--connect-timeout','8','--max-time','22','--max-filesize','5000000','--write-out','\n%{http_code}','--data-urlencode','track-ids='+','.join(ids),'--data-urlencode','with-positions=true','--url',API+'/tracks'],input=config.encode(),stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=25)
        raw,_,code=proc.stdout.rpartition(b'\n')
        if proc.returncode or code!=b'200': raise ValueError('Яндекс Музыка не вернула метаданные треков.')
        result=json.loads(raw).get('result',[])
        return {'items':[t for t in (result if isinstance(result,list) else []) if isinstance(t,dict) and str(t.get('id','')) in ids][:50]}
    except (OSError,subprocess.TimeoutExpired,ValueError,TypeError,AttributeError):
        raise ValueError('Не удалось проверить метаданные оригинальных треков.') from None


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def reply(self, status, data, kind='application/json; charset=utf-8'):
        body = json.dumps(data, ensure_ascii=False).encode() if isinstance(data, dict) else data
        self.send_response(status)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('X-Frame-Options', 'DENY')
        self.end_headers()
        self.wfile.write(body)

    def valid_host(self):
        return self.headers.get('Host') == '127.0.0.1:'+str(self.server.server_port)

    def do_GET(self):
        if not self.valid_host():
            return self.reply(403, {'error': 'Недопустимый адрес.'})
        if self.path in ('/album_order.js','/library_index.js','/library_panel.js','/album_link.js','/task_flow.js','/official_refs.js','/official_flow.js','/credentials.js','/official_order.js','/official_order_model.js'):
            return self.reply(200,(ROOT/self.path[1:]).read_bytes(),'application/javascript; charset=utf-8')
        if self.path=='/task_flow.css':
            return self.reply(200,(ROOT/'task_flow.css').read_bytes(),'text/css; charset=utf-8')
        if self.path in ('/api/catalog-cache','/api/library-index'):
            file,limit,validate = (CACHE,CACHE_LIMIT,valid_cache) if self.path=='/api/catalog-cache' else (INDEX_CACHE,INDEX_LIMIT,valid_index)
            try:
                with file.open('rb') as f: data=f.read(limit+1)
                if len(data)<=limit and validate(json.loads(data)): return self.reply(200,data)
            except (OSError,ValueError,TypeError): pass
            return self.reply(404,{'error':'Кэш пока пуст.'})
        if self.path in ('/', '/YMM_Track_Uploader.html'):
            return self.reply(200, HTML.read_bytes().replace(b'%%YMM_LOCAL_NONCE%%', LOCAL_NONCE.encode('ascii')), 'text/html; charset=utf-8')
        self.reply(404, {'error': 'Not found'})

    def do_POST(self):
        if not self.valid_host() or self.headers.get('Origin') != 'http://127.0.0.1:'+str(self.server.server_port):
            return self.reply(403, {'error': 'Разрешены только запросы с локальной страницы.'})
        if self.path in ('/api/credentials/read','/api/credentials/save','/api/credentials/forget'):
            # Never return a secret to GET, a foreign origin, or an arbitrary
            # localhost page. No CORS headers, no URL parameters, no logging.
            nonce=self.headers.get('X-YMM-Local-Nonce','')
            if not nonce.isascii() or not hmac.compare_digest(nonce,LOCAL_NONCE):
                return self.reply(403, {'error':'Недопустимый локальный запрос.'})
            try:
                n=int(self.headers.get('Content-Length','0'))
                if self.headers.get_content_type()!='application/json' or not 0<n<=8192:
                    raise ValueError('Некорректный запрос.')
                data=json.loads(self.rfile.read(n))
                if not isinstance(data,dict): raise ValueError('Некорректный запрос.')
                if self.path.endswith('/read'):
                    if data: raise ValueError('Некорректный запрос.')
                    if not VAULT.supported: return self.reply(200,{'supported':False,'tokens':{}})
                    return self.reply(200,{'supported':True,'tokens':{k:VAULT.read(k) for k in TARGETS}})
                service=data.get('service','')
                if service not in TARGETS: raise ValueError('Неизвестный тип токена.')
                if not VAULT.supported:
                    return self.reply(409,{'error':'Запоминание доступно только через защищённое хранилище Windows.'})
                if self.path.endswith('/save'):
                    if set(data)!={'service','token'} or not valid_token(data.get('token')): raise ValueError('Проверь формат токена.')
                    VAULT.save(service,data['token'])
                else:
                    if set(data)!={'service'}: raise ValueError('Некорректный запрос.')
                    VAULT.forget(service)
                return self.reply(200,{'ok':True})
            except (ValueError,TypeError):
                return self.reply(400,{'error':'Некорректный запрос к хранилищу. Проверь токен.'})
            except CredentialUnavailable:
                return self.reply(503,{'error':'Защищённое хранилище Windows недоступно. Токен не записан в файл.'})
            except Exception:
                return self.reply(503,{'error':'Не удалось выполнить операцию защищённого хранилища.'})
        if self.path in ('/api/catalog-cache','/api/library-index'):
            file,cap,validate = (CACHE,CACHE_LIMIT,valid_cache) if self.path=='/api/catalog-cache' else (INDEX_CACHE,INDEX_LIMIT,valid_index)
            try:
                n=int(self.headers.get('Content-Length','0'))
                if self.headers.get_content_type()!='application/json' or not 0<n<=cap:
                    return self.reply(400,{'error':'Некорректный кэш.'})
                write_cache(json.loads(self.rfile.read(n)),validate,file)
                return self.reply(200,{'ok':True})
            except (ValueError,TypeError): return self.reply(400,{'error':'Некорректный кэш.'})
            except OSError: return self.reply(503,{'error':'Не удалось сохранить кэш на этом устройстве.'})
        if self.path not in ('/api/ym-search','/api/ym-tracks'):
            return self.reply(404, {'error': 'Not found'})
        try:
            if self.headers.get_content_type() != 'application/json':
                raise ValueError('Ожидается JSON.')
            length = int(self.headers.get('Content-Length', '0'))
            if not 0 < length < 16000:
                raise ValueError('Некорректный размер запроса.')
            payload = json.loads(self.rfile.read(length))
            if not isinstance(payload, dict):
                raise ValueError('Некорректный запрос.')
            result = yandex_batch_tracks(payload.get('ids'),payload.get('token','')) if self.path=='/api/ym-tracks' else yandex_search(payload.get('query', ''), payload.get('id', ''), payload.get('token', ''), payload.get('kind', 'track'))
            self.reply(200, result)
        except (ValueError, TypeError) as e:
            self.reply(400, {'error': str(e)})
        except Exception:
            self.reply(502, {'error': 'Не удалось получить результаты поиска.'})


if __name__ == '__main__':
    server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    url = 'http://127.0.0.1:'+str(server.server_port)+'/'
    print('YMM Track Uploader:', url, flush=True)
    print('Keep this window open while using the search. Ctrl+C to stop.', flush=True)
    if os.environ.get('YMM_NO_BROWSER') != '1':
        threading.Timer(.3, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
