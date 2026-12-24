"""Local helper credential route tests; no actual Windows vault or account accessed."""
import importlib.util, json, os, sys, threading, unittest, urllib.request, urllib.error
from pathlib import Path
sys.dont_write_bytecode=True
ROOT=Path(__file__).resolve().parents[1]/'tools'/'track-uploader'/'3.6'
sys.path.insert(0,str(ROOT))
spec=importlib.util.spec_from_file_location('search_helper',ROOT/'search_server.py');helper=importlib.util.module_from_spec(spec);spec.loader.exec_module(helper)
from credential_store import WindowsCredentialStore, valid_token
class FakeVault:
    supported=True
    def __init__(self):self.tokens={};self.calls=[]
    def read(self,s):self.calls.append(('read',s));return self.tokens.get(s,'')
    def save(self,s,t):self.calls.append(('save',s));self.tokens[s]=t
    def forget(self,s):self.calls.append(('forget',s));self.tokens.pop(s,None)

class CredentialRoutes(unittest.TestCase):
    def setUp(self):
        helper.VAULT=FakeVault();self.server=helper.ThreadingHTTPServer(('127.0.0.1',0),helper.Handler);self.base='http://127.0.0.1:'+str(self.server.server_port);self.thread=threading.Thread(target=self.server.serve_forever,daemon=True);self.thread.start()
    def tearDown(self):self.server.shutdown();self.server.server_close();self.thread.join()
    def post(self,path,body,origin=None,nonce=None,host=None):
        headers={'Origin':self.base if origin is None else origin,'X-YMM-Local-Nonce':helper.LOCAL_NONCE if nonce is None else nonce,'Content-Type':'application/json'}
        if host is not None:headers['Host']=host
        req=urllib.request.Request(self.base+path,data=json.dumps(body).encode(),headers=headers,method='POST')
        try:
            with urllib.request.urlopen(req,timeout=3) as r:return r.status,json.loads(r.read()),r.headers
        except urllib.error.HTTPError as e:return e.code,json.loads(e.read()),e.headers
    def test_strict_scope_and_mock_persistence(self):
        api='/api/credentials/';github='github_pat_FIXTURE0123456789';ym='OAuth_fixture0123456789';
        with urllib.request.urlopen(self.base+'/',timeout=3) as r:
            self.assertIn(helper.LOCAL_NONCE.encode(),r.read());self.assertNotIn('Access-Control-Allow-Origin',r.headers);self.assertEqual(r.headers['Cache-Control'],'no-store')
        for path,body,kwargs in [('read',{},dict(origin='https://outside.test')),('read',{},dict(nonce='invalid')),('read',{},dict(host='evil.test')),('save',{'service':'github','token':github},dict(origin='null'))]:
            self.assertEqual(self.post(api+path,body,**kwargs)[0],403)
        self.assertEqual(helper.VAULT.calls,[])
        with self.assertRaises(urllib.error.HTTPError) as r:urllib.request.urlopen(self.base+api+'read',timeout=3)
        self.assertEqual(r.exception.code,404)
        self.assertEqual(self.post(api+'save',{'service':'unknown','token':github})[0],400)
        self.assertEqual(self.post(api+'save',{'service':'github','token':'bad\nheader'})[0],400)
        self.assertEqual(self.post(api+'read',{'service':'github'})[0],400)
        self.assertEqual(helper.VAULT.calls,[])
        self.assertEqual(self.post(api+'save',{'service':'github','token':github})[0],200)
        self.assertEqual(self.post(api+'save',{'service':'yandex','token':ym})[0],200)
        code,data,headers=self.post(api+'read',{});self.assertEqual(code,200);self.assertEqual(data['tokens'],{'github':github,'yandex':ym});self.assertEqual(headers['Cache-Control'],'no-store');self.assertNotIn('Access-Control-Allow-Origin',headers)
        self.assertEqual(self.post(api+'forget',{'service':'yandex'})[0],200);self.assertEqual(self.post(api+'read',{})[1]['tokens'],{'github':github,'yandex':''})
        self.assertEqual(self.post(api+'forget',{'service':'github'})[0],200);self.assertEqual(helper.VAULT.tokens,{})
    def test_no_insecure_fallback(self):
        if os.name!='nt':
            helper.VAULT=WindowsCredentialStore();self.assertFalse(helper.VAULT.supported)
            self.assertEqual(self.post('/api/credentials/read',{})[:2],(200,{'supported':False,'tokens':{}}));self.assertEqual(self.post('/api/credentials/save',{'service':'github','token':'fixture123456789'})[0],409)
        self.assertTrue(valid_token('github_pat_Test123'));self.assertFalse(valid_token('token\r\nAuthorization:evil'))

if __name__=='__main__':unittest.main(verbosity=2)
