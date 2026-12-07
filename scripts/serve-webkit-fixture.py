"""Serve the test CDN with CORS so Web Audio can inspect actual samples."""
import functools
import http.server
import sys


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        if not self.path.startswith('/no-cors.wav'):
            self.send_header('Access-Control-Allow-Origin', '*')
        super().end_headers()


with http.server.ThreadingHTTPServer(
    ('127.0.0.1', int(sys.argv[1])),
    functools.partial(Handler, directory=sys.argv[2]),
) as server:
    print(server.server_port, flush=True)
    server.serve_forever()
