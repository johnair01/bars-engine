#!/usr/bin/env python3
"""Foundry instruments over HTTP: stdlib only.

POST /tool/<name> with a JSON body, header `Authorization: Bearer $FOUNDRY_TOOLS_TOKEN`.
GET /health needs no token. Tool calls never touch files or the network: each runs a pure
instrument function on the posted JSON, under a payload cap and a wall-clock cap.
Run:  FOUNDRY_TOOLS_TOKEN=... python3 serve.py   (FOUNDRY_TOOLS_HOST default 127.0.0.1, FOUNDRY_TOOLS_PORT 8787)
"""
import hmac, json, os, sys, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [os.path.join(HERE, "spatial-transformer"), os.path.join(HERE, "architect")]
import transformer, insertion, audit as architect_audit  # noqa: E402

MAX_BODY = int(os.environ.get("FOUNDRY_TOOLS_MAX_BYTES", 2_000_000))
TIME_LIMIT = float(os.environ.get("FOUNDRY_TOOLS_TIMEOUT_S", 10))
_SLOTS = threading.BoundedSemaphore(4)


def _need(body, *keys):
    for k in keys:
        if k not in body:
            raise ValueError("missing field: " + k)
    return [body[k] for k in keys]


TOOLS = {
    "greybox_recognize": lambda b: transformer.recognize(_need(b, "space")[0]),
    "greybox_transform": lambda b: transformer.transform(*_need(b, "space", "side", "delta")),
    "greybox_insert": lambda b: insertion.insert(*_need(b, "space", "cut", "width", "permissions")),
    "greybox_audit": lambda b: architect_audit.audit(_need(b, "map")[0]),
}


def run_limited(fn, body):
    box = {}

    def go():
        try:
            box["ok"] = fn(body)
        except (ValueError, KeyError, TypeError, IndexError) as e:
            box["err"] = "%s: %s" % (type(e).__name__, e)

    t = threading.Thread(target=go, daemon=True)
    t.start()
    t.join(TIME_LIMIT)
    if t.is_alive():
        return 504, {"error": "time limit exceeded (%ss)" % TIME_LIMIT}
    if "err" in box:
        return 422, {"error": box["err"]}
    return 200, {"result": box["ok"]}


class Handler(BaseHTTPRequestHandler):
    server_version = "foundry-tools"

    def _send(self, code, obj):
        data = json.dumps(obj, allow_nan=False, default=str).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == "/health":
            return self._send(200, {"ok": True, "tools": sorted(TOOLS)})
        self._send(404, {"error": "not found"})

    def do_POST(self):
        token = os.environ.get("FOUNDRY_TOOLS_TOKEN", "")
        given = self.headers.get("Authorization", "")
        if not token or not hmac.compare_digest(given, "Bearer " + token):
            return self._send(401, {"error": "unauthorized"})
        name = self.path[len("/tool/"):] if self.path.startswith("/tool/") else ""
        if name not in TOOLS:
            return self._send(404, {"error": "unknown tool"})
        try:
            n = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            return self._send(400, {"error": "bad content-length"})
        if n > MAX_BODY:
            return self._send(413, {"error": "payload over %d bytes" % MAX_BODY})
        try:
            body = json.loads(self.rfile.read(n) or b"{}")
            if not isinstance(body, dict):
                raise ValueError
        except ValueError:
            return self._send(400, {"error": "body must be a JSON object"})
        if not _SLOTS.acquire(blocking=False):
            return self._send(429, {"error": "busy"})
        try:
            code, out = run_limited(TOOLS[name], body)
        finally:
            _SLOTS.release()
        self._send(code, out)

    def log_message(self, *a):
        pass


def main():
    if not os.environ.get("FOUNDRY_TOOLS_TOKEN"):
        sys.exit("FOUNDRY_TOOLS_TOKEN is not set")
    host = os.environ.get("FOUNDRY_TOOLS_HOST", "127.0.0.1")
    port = int(os.environ.get("FOUNDRY_TOOLS_PORT", "8787"))
    ThreadingHTTPServer((host, port), Handler).serve_forever()


if __name__ == "__main__":
    main()
