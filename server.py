import http.server
import socketserver
import urllib.request
import urllib.error
from pathlib import Path
from http import HTTPStatus

PORT = 8000
BACKEND = "http://127.0.0.1:4000"
ROOT = str(Path(__file__).resolve().parent)

class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def do_GET(self):
        if self.path.startswith('/api/'):
            self.proxy_request()
            return
        super().do_GET()

    def do_POST(self):
        if self.path.startswith('/api/'):
            self.proxy_request()
            return
        super().do_POST()

    def do_PUT(self):
        if self.path.startswith('/api/'):
            self.proxy_request()
            return
        self.send_error(HTTPStatus.NOT_IMPLEMENTED)

    def do_DELETE(self):
        if self.path.startswith('/api/'):
            self.proxy_request()
            return
        self.send_error(HTTPStatus.NOT_IMPLEMENTED)

    def proxy_request(self):
        target = BACKEND + self.path
        is_stream = "text/event-stream" in self.headers.get("Accept", "")
        data = None
        headers = {}
        content_length = self.headers.get('Content-Length')
        if content_length:
            data = self.rfile.read(int(content_length))
        for key, value in self.headers.items():
            if key.lower() in {'host', 'content-length'}:
                continue
            headers[key] = value
        req = urllib.request.Request(target, data=data, headers=headers, method=self.command)
        try:
            with urllib.request.urlopen(req, timeout=None if is_stream else 10) as resp:
                if is_stream:
                    self.send_response(resp.status)
                    for key, value in resp.headers.items():
                        if key.lower() not in {"content-length", "transfer-encoding", "content-encoding"}:
                            self.send_header(key, value)
                    self.end_headers()
                    self.wfile.flush()
                    while True:
                        chunk = resp.readline()
                        if not chunk:
                            break
                        self.wfile.write(chunk)
                        self.wfile.flush()
                    return
                body = resp.read()
                self.send_response(resp.status)
                for key, value in resp.headers.items():
                    if key.lower() in {'transfer-encoding', 'content-encoding', 'content-length'}:
                        continue
                    self.send_header(key, value)
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)
        except urllib.error.HTTPError as exc:
            body = exc.read()
            self.send_response(exc.code)
            self.send_header("Content-Type", exc.headers.get("Content-Type", "application/json"))
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        except Exception as exc:
            self.send_response(502)
            self.end_headers()
            self.wfile.write(str(exc).encode())

class ThreadingTCPServer(socketserver.ThreadingMixIn, socketserver.TCPServer):
    allow_reuse_address = True
    daemon_threads = True

with ThreadingTCPServer(("127.0.0.1", PORT), Handler) as httpd:
    print(f"Serving at http://127.0.0.1:{PORT}")
    httpd.serve_forever()
