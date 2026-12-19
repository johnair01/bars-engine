#!/usr/bin/env python3
"""Sign a token lane in to the Council Board as Wendell, then keep its access fresh. Standard library only.

Wendell, 2026-12-18 (board row kaggle-token-lanes): "Sign each lane in". The board's Kaggle steward is whoever signs in
as the steward player (PR 1496), and the token lanes (Freebuff, DeepAI, Zo, Calrunian, the unattended Claude worker)
carry no player. This helper gives a lane the same sign-in the claude.ai connector has: OAuth 2.1 with PKCE against
the board's own sign-in (src/lib/mcp-oauth), done once in a browser by him, then refreshed by the lane on its own.

  signin  --lane NAME   once, on a machine with a browser: registers a client named for the lane, opens the board's
                        consent page, catches the code on a loopback port, and saves the lane's tokens (0600).
  export  --lane NAME   prints the two secrets a remote lane needs: COUNCIL_BOARD_CLIENT_ID, COUNCIL_BOARD_REFRESH_TOKEN.
  token   --lane NAME   prints a fresh access token (refreshing when under five minutes are left).
  whoami  --lane NAME   asks the board who this lane is signed in as.
  proxy   --lane NAME   a stdio MCP server that forwards every message to the board with a fresh token, for clients
                        that take only a command or a static header (Codebuff/Freebuff document static headers only).

In Python: `from board_oauth import access_token; access_token("calrunian")`.

Where the tokens live: COUNCIL_BOARD_TOKEN_DIR (default ~/.config/council-board)/<lane>.json. A lane that keeps no
files starts from COUNCIL_BOARD_CLIENT_ID and COUNCIL_BOARD_REFRESH_TOKEN and writes the rotated tokens to that file
when it can. Every refresh issues a new 30-day refresh token, so a lane that runs at least once a month never needs
him again; one that loses its file and sits on an older secret past 30 days needs a new `signin`.

What a lane signed in this way can do: everything his read-write sign-in can, on the whole board, not Kaggle alone.
The refresh token is the secret: keep it in the lane's secret store, never in a repo, a ticket or a log.
"""
from __future__ import annotations

import argparse, base64, hashlib, http.server, json, os, secrets, sys, threading, time, urllib.error, urllib.parse
import urllib.request, webbrowser

BOARD = os.environ.get("COUNCIL_BOARD_URL", os.environ.get("BARS_URL", "https://bars-engine.vercel.app")).rstrip("/")
SCOPE = "council"
EARLY = 300  # refresh when fewer than this many seconds are left


def token_dir() -> str:
    return os.environ.get("COUNCIL_BOARD_TOKEN_DIR", os.path.join(os.path.expanduser("~"), ".config", "council-board"))


def token_path(lane: str) -> str:
    if not lane.replace("-", "").isalnum():
        raise ValueError("lane: letters, digits and dashes only")
    return os.path.join(token_dir(), f"{lane}.json")


def _post(url: str, body: dict, form: bool, opener=None) -> tuple[int, dict]:
    data = urllib.parse.urlencode(body).encode() if form else json.dumps(body).encode()
    ctype = "application/x-www-form-urlencoded" if form else "application/json"
    req = urllib.request.Request(url, data=data, method="POST", headers={"Content-Type": ctype, "Accept": "application/json"})
    opener = opener or urllib.request.urlopen
    try:
        with opener(req, timeout=30) as r:
            raw = r.read()
            return r.status, (json.loads(raw) if raw else {})
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            return e.code, json.loads(raw) if raw else {}
        except ValueError:
            return e.code, {}


def load(lane: str) -> dict | None:
    try:
        with open(token_path(lane)) as f:
            return json.load(f)
    except (OSError, ValueError):
        cid, rt = os.environ.get("COUNCIL_BOARD_CLIENT_ID"), os.environ.get("COUNCIL_BOARD_REFRESH_TOKEN")
        return {"board": BOARD, "client_id": cid, "refresh_token": rt, "access_token": None, "expires_at": 0} if cid and rt else None


def save(lane: str, state: dict) -> bool:
    """Write the lane's tokens, readable by this user only. A read-only filesystem keeps them in memory for this run."""
    path = token_path(lane)
    try:
        os.makedirs(os.path.dirname(path), mode=0o700, exist_ok=True)
        tmp = path + ".tmp"
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w") as f:
            json.dump(state, f)
        os.replace(tmp, path)
        return True
    except OSError:
        return False


def _apply(state: dict, tokens: dict, now: float) -> dict:
    return {**state, "access_token": tokens["access_token"], "refresh_token": tokens.get("refresh_token", state.get("refresh_token")),
            "expires_at": int(now + int(tokens.get("expires_in", 3600))), "scope": tokens.get("scope", SCOPE)}


def refresh(lane: str, state: dict, opener=None, now=time.time) -> dict:
    board = state.get("board") or BOARD
    status, out = _post(board + "/api/mcp/oauth/token", {"grant_type": "refresh_token", "refresh_token": state["refresh_token"],
                                                          "client_id": state["client_id"]}, form=True, opener=opener)
    if status != 200 or "access_token" not in out:
        raise RuntimeError(f"refresh refused ({status}: {out.get('error_description') or out.get('error') or 'no answer'}); "
                           f"run `board_oauth.py signin --lane {lane}` again")
    new = _apply(state, out, now())
    save(lane, new)
    return new


_cache: dict[str, dict] = {}


def access_token(lane: str, opener=None, now=time.time) -> str:
    """A bearer token for /api/mcp, signed in as whoever signed this lane in. Refreshes on its own."""
    state = _cache.get(lane) or load(lane)
    if not state:
        raise RuntimeError(f"lane {lane} is not signed in: run `board_oauth.py signin --lane {lane}`, or set "
                           "COUNCIL_BOARD_CLIENT_ID and COUNCIL_BOARD_REFRESH_TOKEN")
    if not state.get("access_token") or state.get("expires_at", 0) - now() < EARLY:
        state = refresh(lane, state, opener, now)
    _cache[lane] = state
    return state["access_token"]


# ---- sign-in, once, in his browser ---------------------------------------------------------------------------------

def pkce() -> tuple[str, str]:
    verifier = secrets.token_urlsafe(64)[:96]
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    return verifier, challenge


class _Catch(http.server.BaseHTTPRequestHandler):
    got: dict = {}

    def do_GET(self):  # noqa: N802
        q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
        if not urllib.parse.urlparse(self.path).path.endswith("/callback"):
            self.send_response(404); self.end_headers(); return
        _Catch.got = {k: v[0] for k, v in q.items()}
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.end_headers()
        msg = "Signed in. You can close this tab." if "code" in _Catch.got else "Sign-in did not finish."
        self.wfile.write(f"<p>{msg}</p>".encode())

    def log_message(self, *a):  # keep the code out of the terminal
        pass


def signin(lane: str, board: str = BOARD, port: int = 0, open_browser: bool = True) -> dict:
    server = http.server.HTTPServer(("127.0.0.1", port), _Catch)
    redirect = f"http://127.0.0.1:{server.server_address[1]}/callback"
    status, reg = _post(board + "/api/mcp/oauth/register",
                        {"client_name": f"Council Board lane: {lane}", "redirect_uris": [redirect],
                         "grant_types": ["authorization_code", "refresh_token"], "token_endpoint_auth_method": "none"}, form=False)
    if status not in (200, 201) or "client_id" not in reg:
        raise RuntimeError(f"registration refused ({status})")
    verifier, challenge = pkce()
    state = secrets.token_urlsafe(24)
    url = board + "/api/mcp/oauth/authorize?" + urllib.parse.urlencode({
        "response_type": "code", "client_id": reg["client_id"], "redirect_uri": redirect, "code_challenge": challenge,
        "code_challenge_method": "S256", "state": state, "scope": SCOPE, "resource": board + "/api/mcp"})
    print(f"Open this page, signed in to the board as the account the lane should act as, and choose read and write:\n{url}\n",
          file=sys.stderr)
    if open_browser:
        webbrowser.open(url)
    _Catch.got = {}
    t = threading.Thread(target=lambda: [server.handle_request() for _ in range(5) if not _Catch.got], daemon=True)
    t.start()
    t.join(timeout=600)
    server.server_close()
    got = _Catch.got
    if got.get("state") != state or "code" not in got:
        raise RuntimeError(f"sign-in did not finish: {got.get('error', 'no code came back')}")
    status, tokens = _post(board + "/api/mcp/oauth/token", {"grant_type": "authorization_code", "code": got["code"],
                                                             "code_verifier": verifier, "client_id": reg["client_id"],
                                                             "redirect_uri": redirect}, form=True)
    if status != 200 or "access_token" not in tokens:
        raise RuntimeError(f"code exchange refused ({status}: {tokens.get('error_description', '')})")
    if tokens.get("scope") != SCOPE:
        raise RuntimeError("the board granted read-only access; sign in again and choose read and write")
    st = _apply({"board": board, "client_id": reg["client_id"], "lane": lane}, tokens, time.time())
    if not save(lane, st):
        raise RuntimeError(f"could not write {token_path(lane)}")
    return st


# ---- calling the board ---------------------------------------------------------------------------------------------

def mcp_call(lane: str, message: dict, session: str | None = None, opener=None) -> tuple[dict | None, str | None]:
    """Send one JSON-RPC message to /api/mcp. Returns the reply (None for a notification) and the MCP session id."""
    board = (_cache.get(lane) or load(lane) or {}).get("board") or BOARD
    opener = opener or urllib.request.urlopen
    for attempt in (0, 1):
        headers = {"Authorization": "Bearer " + access_token(lane, opener), "Content-Type": "application/json",
                   "Accept": "application/json, text/event-stream"}
        if session:
            headers["Mcp-Session-Id"] = session
        req = urllib.request.Request(board + "/api/mcp", data=json.dumps(message).encode(), method="POST", headers=headers)
        try:
            with opener(req, timeout=120) as r:
                session = r.headers.get("Mcp-Session-Id") or session
                raw = r.read().decode()
                if not raw.strip():
                    return None, session
                if "text/event-stream" in (r.headers.get("Content-Type") or ""):
                    data = [ln[5:].strip() for ln in raw.splitlines() if ln.startswith("data:")]
                    return (json.loads(data[-1]) if data else None), session
                return json.loads(raw), session
        except urllib.error.HTTPError as e:
            if e.code == 401 and attempt == 0:
                st = _cache.get(lane) or load(lane)
                if st:
                    _cache[lane] = refresh(lane, st, opener)
                continue
            raise
    return None, session


def proxy(lane: str, stdin=sys.stdin, stdout=sys.stdout) -> None:
    """Stdio MCP server: one JSON-RPC message per line in, the board's answer per line out."""
    session = None
    for line in stdin:
        if not line.strip():
            continue
        msg = json.loads(line)
        try:
            reply, session = mcp_call(lane, msg, session)
        except Exception as e:  # noqa: BLE001 - every failure becomes a JSON-RPC error for the client
            reply = {"jsonrpc": "2.0", "id": msg.get("id"), "error": {"code": -32000, "message": f"board: {e}"}} if "id" in msg else None
        if reply is not None:
            stdout.write(json.dumps(reply) + "\n")
            stdout.flush()


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    p.add_argument("command", choices=["signin", "export", "token", "whoami", "proxy"])
    p.add_argument("--lane", required=True)
    p.add_argument("--board", default=BOARD)
    p.add_argument("--port", type=int, default=0)
    p.add_argument("--no-browser", action="store_true")
    a = p.parse_args(argv)
    if a.command == "signin":
        st = signin(a.lane, a.board.rstrip("/"), a.port, not a.no_browser)
        print(f"Lane {a.lane} signed in; tokens saved to {token_path(a.lane)}", file=sys.stderr)
        return 0 if st else 1
    if a.command == "export":
        st = load(a.lane)
        if not st:
            print(f"lane {a.lane} is not signed in", file=sys.stderr)
            return 1
        print(f"COUNCIL_BOARD_CLIENT_ID={st['client_id']}\nCOUNCIL_BOARD_REFRESH_TOKEN={st['refresh_token']}")
        return 0
    if a.command == "token":
        print(access_token(a.lane))
        return 0
    if a.command == "whoami":
        reply, _ = mcp_call(a.lane, {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "whoami", "arguments": {}}})
        text = ((reply or {}).get("result") or {}).get("content", [{}])[0].get("text", "{}")
        who = json.loads(text)
        print(json.dumps({k: who.get(k) for k in ("signedInVia", "player", "scope", "workLane")}, indent=2))
        return 0
    proxy(a.lane)
    return 0


if __name__ == "__main__":
    sys.exit(main())
