#!/usr/bin/env python3
"""Foundry instruments over HTTP: stdlib only.

POST /tool/<name> with a JSON body, header `Authorization: Bearer $FOUNDRY_TOOLS_TOKEN`.
GET /health needs no token. Tool calls never touch files or the network: each runs a pure
instrument function on the posted JSON, under a payload cap and a response deadline. Timed-out computations retain their slots until they finish.
Run:  FOUNDRY_TOOLS_TOKEN=... python3 serve.py   (FOUNDRY_TOOLS_HOST default 127.0.0.1, FOUNDRY_TOOLS_PORT 8787)
"""
import hmac, json, os, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [os.path.join(HERE, "spatial-transformer"), os.path.join(HERE, "architect")]
import transformer, insertion, audit as architect_audit  # noqa: E402

MAX_BODY = int(os.environ.get("FOUNDRY_TOOLS_MAX_BYTES", 2_000_000))
TIME_LIMIT = float(os.environ.get("FOUNDRY_TOOLS_TIMEOUT_S", 10))
_SLOTS = threading.BoundedSemaphore(4)
READ_LIMIT = 5.0


class BoundedHTTPServer(ThreadingHTTPServer):
    # Bound ingress threads independently of instrument execution slots.
    def __init__(self, *args, **kwargs):
        self._connections = threading.BoundedSemaphore(8)
        super().__init__(*args, **kwargs)

    def process_request(self, request, client_address):
        if not self._connections.acquire(blocking=False):
            self.shutdown_request(request)
            return
        try:
            request.settimeout(READ_LIMIT)
            super().process_request(request, client_address)
        except BaseException:
            self._connections.release()
            raise

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self._connections.release()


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
    if not _SLOTS.acquire(blocking=False):
        return 429, {"error": "busy"}
    box = {}

    def go():
        try:
            box["ok"] = fn(body)
        except (ValueError, KeyError, TypeError, IndexError) as e:
            box["err"] = "%s: %s" % (type(e).__name__, e)
        except Exception:
            box["internal"] = True
        finally:
            _SLOTS.release()

    t = threading.Thread(target=go, daemon=True)
    try:
        t.start()
    except BaseException:
        _SLOTS.release()
        raise
    t.join(TIME_LIMIT)
    if t.is_alive():
        return 504, {"error": "response deadline exceeded (%ss); computation may still be active" % TIME_LIMIT}
    if "err" in box:
        return 422, {"error": box["err"]}
    if "ok" not in box:
        return 500, {"error": "instrument failed"}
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
            lengths = self.headers.get_all("Content-Length", [])
            if len(lengths) != 1 or self.headers.get("Transfer-Encoding") is not None:
                raise ValueError
            if not lengths[0].isascii() or not lengths[0].isdigit():
                raise ValueError
            n = int(lengths[0])
        except ValueError:
            return self._send(400, {"error": "bad content-length"})
        if n > MAX_BODY:
            return self._send(413, {"error": "payload over %d bytes" % MAX_BODY})
        try:
            deadline = time.monotonic() + READ_LIMIT
            data = bytearray()
            while len(data) < n:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise TimeoutError
                self.connection.settimeout(remaining)
                chunk = self.rfile.read1(min(65536, n - len(data)))
                if not chunk:
                    raise ValueError
                data.extend(chunk)
            self.connection.settimeout(READ_LIMIT)
            body = json.loads(data or b"{}")
            if not isinstance(body, dict):
                raise ValueError
        except TimeoutError:
            self.connection.settimeout(READ_LIMIT)
            return self._send(408, {"error": "request body deadline exceeded"})
        except ValueError:
            return self._send(400, {"error": "body must be a JSON object"})
        code, out = run_limited(TOOLS[name], body)
        self._send(code, out)

    def log_message(self, *a):
        pass


def main():
    if not os.environ.get("FOUNDRY_TOOLS_TOKEN"):
        sys.exit("FOUNDRY_TOOLS_TOKEN is not set")
    host = os.environ.get("FOUNDRY_TOOLS_HOST", "127.0.0.1")
    port = int(os.environ.get("FOUNDRY_TOOLS_PORT", "8787"))
    BoundedHTTPServer((host, port), Handler).serve_forever()


if __name__ == "__main__":
    main()
