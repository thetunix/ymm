"""Serve the test CDN with CORS so Web Audio can inspect actual samples."""
import functools
import http.server
import os
import subprocess
import sys
import threading
import urllib.request


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        if not self.path.startswith('/no-cors.wav'):
            self.send_header('Access-Control-Allow-Origin', '*')
        super().end_headers()


handler = functools.partial(Handler, directory=sys.argv[1])
with http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler) as ui, \
     http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler) as media:
    for server in (ui, media):
        threading.Thread(target=server.serve_forever, daemon=True).start()

    print(f'WebKit fixture is listening on {ui.server_port} and {media.server_port}', flush=True)
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    for server, path in ((ui, 'app.html'), (media, 'fixture.wav')):
        request = urllib.request.Request(f'http://127.0.0.1:{server.server_port}/{path}', method='HEAD')
        with opener.open(request, timeout=5) as response:
            if response.status != 200:
                raise RuntimeError(f'Could not serve WebKit fixture: {path}')

    env = dict(os.environ, YMM_WEBKIT_UI_PORT=str(ui.server_port),
               YMM_WEBKIT_MEDIA_PORT=str(media.server_port))
    subprocess.run([sys.argv[2]], env=env, check=True, timeout=120)
