"""Tests for the lane sign-in helper: refresh, rotation, the env seed, the 401 retry and the stdio proxy."""
import io, json, os, stat, sys, tempfile, unittest, urllib.error, urllib.parse
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import board_oauth as B  # noqa: E402


class Resp(io.BytesIO):
    def __init__(self, body, status=200, headers=None):
        super().__init__(body.encode() if isinstance(body, str) else body)
        self.status = status
        self.headers = headers or {}

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


class Board:
    """A fake board: the token endpoint rotates refresh tokens; /api/mcp answers whoami for the current access token."""

    def __init__(self):
        self.n = 0
        self.valid = set()
        self.calls = []
        self.refuse_next_mcp = False

    def __call__(self, req, timeout=0):
        url = req.full_url
        self.calls.append(url)
        if url.endswith("/api/mcp/oauth/token"):
            form = urllib.parse.parse_qs(req.data.decode())
            if form["grant_type"] == ["refresh_token"] and form["refresh_token"][0].startswith("rt-"):
                self.n += 1
                at = f"at-{self.n}"
                self.valid.add(at)
                return Resp(json.dumps({"access_token": at, "refresh_token": f"rt-{self.n}", "expires_in": 3600, "scope": "council"}))
            raise urllib.error.HTTPError(url, 400, "bad", {}, io.BytesIO(b'{"error":"invalid_grant","error_description":"expired"}'))
        if url.endswith("/api/mcp"):
            auth = req.headers.get("Authorization", "")
            if self.refuse_next_mcp or auth[7:] not in self.valid:
                self.refuse_next_mcp = False
                raise urllib.error.HTTPError(url, 401, "no", {}, io.BytesIO(b""))
            msg = json.loads(req.data)
            if "id" not in msg:
                return Resp("", 202)
            return Resp(json.dumps({"jsonrpc": "2.0", "id": msg["id"], "result": {"token": auth[7:]}}),
                        headers={"Content-Type": "application/json", "Mcp-Session-Id": "s1"})
        raise AssertionError(url)


class LaneSignin(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.env = mock.patch.dict(os.environ, {"COUNCIL_BOARD_TOKEN_DIR": self.dir}, clear=False)
        self.env.start()
        os.environ.pop("COUNCIL_BOARD_CLIENT_ID", None)
        os.environ.pop("COUNCIL_BOARD_REFRESH_TOKEN", None)
        B._cache.clear()

    def tearDown(self):
        self.env.stop()

    def test_unsigned_lane_says_how_to_sign_in(self):
        with self.assertRaisesRegex(RuntimeError, "signin --lane zo"):
            B.access_token("zo", Board())

    def test_env_seed_refreshes_and_saves_the_rotated_token_privately(self):
        os.environ.update(COUNCIL_BOARD_CLIENT_ID="cid", COUNCIL_BOARD_REFRESH_TOKEN="rt-0")
        board = Board()
        self.assertEqual(B.access_token("freebuff", board), "at-1")
        path = B.token_path("freebuff")
        with open(path) as f:
            saved = json.load(f)
        self.assertEqual(saved["refresh_token"], "rt-1")
        self.assertEqual(stat.S_IMODE(os.stat(path).st_mode), 0o600)

    def test_fresh_token_is_reused_and_a_near_expiry_one_refreshes(self):
        os.environ.update(COUNCIL_BOARD_CLIENT_ID="cid", COUNCIL_BOARD_REFRESH_TOKEN="rt-0")
        board, t = Board(), [1000.0]
        clock = lambda: t[0]  # noqa: E731
        self.assertEqual(B.access_token("deepai", board, clock), "at-1")
        t[0] += 3000
        self.assertEqual(B.access_token("deepai", board, clock), "at-1")
        t[0] += 400  # under five minutes left
        self.assertEqual(B.access_token("deepai", board, clock), "at-2")

    def test_refused_refresh_names_the_fix(self):
        os.environ.update(COUNCIL_BOARD_CLIENT_ID="cid", COUNCIL_BOARD_REFRESH_TOKEN="stale")
        with self.assertRaisesRegex(RuntimeError, "expired.*signin --lane zo"):
            B.access_token("zo", Board())

    def test_a_401_refreshes_once_and_retries(self):
        os.environ.update(COUNCIL_BOARD_CLIENT_ID="cid", COUNCIL_BOARD_REFRESH_TOKEN="rt-0")
        board = Board()
        B.access_token("calrunian", board)
        board.refuse_next_mcp = True
        reply, session = B.mcp_call("calrunian", {"jsonrpc": "2.0", "id": 7, "method": "tools/list"}, opener=board)
        self.assertEqual(reply["result"]["token"], "at-2")
        self.assertEqual(session, "s1")

    def test_proxy_forwards_lines_and_drops_notification_replies(self):
        os.environ.update(COUNCIL_BOARD_CLIENT_ID="cid", COUNCIL_BOARD_REFRESH_TOKEN="rt-0")
        board = Board()
        lines = "\n".join([json.dumps({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}}),
                           json.dumps({"jsonrpc": "2.0", "method": "notifications/initialized"}),
                           json.dumps({"jsonrpc": "2.0", "id": 2, "method": "tools/list"})]) + "\n"
        out = io.StringIO()
        with mock.patch.object(B.urllib.request, "urlopen", board):
            B.proxy("zo", io.StringIO(lines), out)
        replies = [json.loads(x) for x in out.getvalue().splitlines()]
        self.assertEqual([r["id"] for r in replies], [1, 2])
        self.assertTrue(all("result" in r for r in replies), replies)

    def test_proxy_turns_a_failure_into_a_json_rpc_error(self):
        out = io.StringIO()
        B.proxy("zo", io.StringIO(json.dumps({"jsonrpc": "2.0", "id": 3, "method": "tools/list"}) + "\n"), out)
        reply = json.loads(out.getvalue())
        self.assertEqual(reply["id"], 3)
        self.assertIn("not signed in", reply["error"]["message"])

    def test_lane_names_cannot_walk_out_of_the_token_dir(self):
        with self.assertRaises(ValueError):
            B.token_path("../secrets")

    def test_pkce_challenge_matches_the_board_rule(self):
        verifier, challenge = B.pkce()
        self.assertRegex(verifier, r"^[A-Za-z0-9\-._~]{43,128}$")
        self.assertRegex(challenge, r"^[A-Za-z0-9\-_]{43}$")


if __name__ == "__main__":
    unittest.main()
