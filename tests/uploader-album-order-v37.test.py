"""Synthetic metadata-only helper test. Never contacts actual Yandex or reads credentials."""
import importlib.util, json, sys, unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
sys.dont_write_bytecode=True
ROOT=Path(__file__).resolve().parents[1]/'tools'/'track-uploader'/'3.7';sys.path.insert(0,str(ROOT));spec=importlib.util.spec_from_file_location('helper37',ROOT/'search_server.py');helper=importlib.util.module_from_spec(spec);spec.loader.exec_module(helper)
class MetadataOnly(unittest.TestCase):
 def test_search_and_batch(self):
    token='OAuth_fixture01234567';calls=[]
    def run(argv,**kw):
        calls.append((argv,kw));self.assertNotIn(token,' '.join(argv));self.assertIn(token.encode(),kw['input']);self.assertIn('--config',argv);self.assertEqual(argv[1],'-q')
        url=argv[-1];self.assertTrue(url.startswith('https://api.music.yandex.net/'))
        if '/search?' in url:result={'albums':{'results':[{'id':42,'title':'Same','artists':[{'id':91,'name':'Artist'}]}]}}
        elif url.endswith('/albums/42/with-tracks'):result={'album':{'id':42,'title':'Same'},'volumes':[[{'id':900}]]}
        else:
            self.assertEqual(url,'https://api.music.yandex.net/tracks');self.assertIn('track-ids=900,901',argv);result=[{'id':900,'title':'Link','available':True},{'id':901,'title':'Other','available':False},{'id':999,'title':'Not requested'}]
        return SimpleNamespace(returncode=0,stdout=json.dumps({'result':result}).encode()+b'\n200')
    with patch.object(helper,'CURL','fixture-curl'),patch.object(helper.subprocess,'run',run):
        self.assertEqual(helper.yandex_search('Same Artist','',token,'album')['items'][0]['id'],42);self.assertIn('type=album',calls[-1][0][-1]);self.assertIn('text=Same+Artist',calls[-1][0][-1]);
        self.assertEqual(helper.yandex_search('42','42',token,'album')['items'][0]['volumes'][0][0]['id'],900);
        self.assertEqual([x['id'] for x in helper.yandex_batch_tracks(['900','901','900'],token)['items']],[900,901]);
        for ids in [[],['u1'],['600000001123456'],['../file'],[str(i+1) for i in range(51)]]:
            with self.assertRaises(ValueError):helper.yandex_batch_tracks(ids,token)
        self.assertEqual(len(calls),3)
if __name__=='__main__':unittest.main(verbosity=2)
