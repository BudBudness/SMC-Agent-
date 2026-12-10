"""HTTP adapter for the canonical Python research engine in Cloudflare Containers."""
import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from api.research_engine import execute

TOKEN = os.environ.get("RESEARCH_ENGINE_TOKEN", "")

class Handler(BaseHTTPRequestHandler):
    def _send(self, status, payload):
        body=json.dumps(payload,separators=(",",":"),allow_nan=False,default=str).encode()
        self.send_response(status)
        self.send_header("Content-Type","application/json; charset=utf-8")
        self.send_header("Cache-Control","no-store")
        self.send_header("Content-Length",str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path!="/health":
            return self._send(404,{"error":"Not found"})
        return self._send(200,{"service":"henryz-smc-research-engine","execution":"CANONICAL_PIPELINE","status":"READY"})

    def do_POST(self):
        if self.path!="/run":
            return self._send(404,{"error":"Not found"})
        if not TOKEN or self.headers.get("Authorization")!="Bearer "+TOKEN:
            return self._send(401,{"error":"Unauthorized"})
        try:
            length=int(self.headers.get("Content-Length","0"))
            if length<=0 or length>2_000_000:
                return self._send(413,{"error":"Invalid request size"})
            body=json.loads(self.rfile.read(length))
            return self._send(200,execute(body))
        except Exception as exc:
            return self._send(400,{"status":"FAILED","error":str(exc)})

    def log_message(self, fmt, *args):
        # Do not log request headers or request bodies.
        super().log_message(fmt,*args)

if __name__=="__main__":
    if not TOKEN:
        raise RuntimeError("RESEARCH_ENGINE_TOKEN must be configured")
    ThreadingHTTPServer(("0.0.0.0",8000),Handler).serve_forever()
