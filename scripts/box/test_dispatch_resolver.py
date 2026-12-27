import unittest
from dispatch_resolver import *

B = b"exact bytes of CF020"
D = sha256(B)
def entry(**k):
    return dict({"ref": "records/cf020", "digest": D, "required": True, "scope": ["cf020b"], "maxBytes": 1000}, **k)
nosleep = lambda s: None

class T(unittest.TestCase):
    def run_(self, man, native=lambda r, p: B, fallback=lambda r: B, ent=lambda p, r: ALLOW, **kw):
        return resolve("t1", man, "cf020b", "box", native, fallback, ent, sleep=nosleep, **kw)

    def test_native_success_no_fallback(self):
        def boom(*a): raise AssertionError("fallback used")
        r, p = self.run_([entry()], fallback=boom, ent=boom)
        i = r["items"][0]
        self.assertEqual((i["status"], i["bytes"], i["attempts"], r["ok"]), (NATIVE, len(B), 1, True))
        self.assertEqual(p["records/cf020"], B)

    def test_authorized_fallback_on_null_and_unavailable(self):
        for nat in (lambda r, p: None, lambda r, p: (_ for _ in ()).throw(Unavailable())):
            r, p = self.run_([entry()], native=nat)
            self.assertEqual(r["items"][0]["status"], ASSISTED)
            self.assertTrue(r["items"][0]["source"].startswith("fallback:"))
            self.assertEqual(p["records/cf020"], B)

    def test_denied_and_unknown_entitlement_block(self):
        for v, word in ((DENY, "denied"), (None, "unknown"), ("maybe", "unknown")):
            r, p = self.run_([entry()], native=lambda r, p: None, ent=lambda p, r, v=v: v)
            self.assertEqual(r["items"][0]["status"], BLOCKED)
            self.assertIn("entitlement-" + word, r["items"][0]["reason"])
            self.assertFalse(r["ok"]); self.assertEqual(p, {})

    def test_lane_name_scope_matches_prefixed_principal(self):
        self.assertTrue(in_scope("claude: worker", ["chatgpt", "claude"]))
        self.assertTrue(in_scope("box: agent worker", ["box"]))
        self.assertTrue(in_scope("claude: worker", ["claude: worker"]))
        self.assertFalse(in_scope("claude: worker", ["claudette", "box"]))
        self.assertTrue(in_scope("x", []))

    def test_stale_missing_oversized(self):
        r, _ = self.run_([entry()], native=lambda r, p: b"old body")
        self.assertEqual(r["items"][0]["reason"], "stale-digest")
        r, _ = self.run_([entry()], native=lambda r, p: None, fallback=lambda r: None)
        self.assertIn("fallback-missing", r["items"][0]["reason"])
        r, p = self.run_([entry(maxBytes=3)])
        self.assertEqual(r["items"][0]["reason"], "oversized"); self.assertEqual(p, {})
        r, _ = self.run_([entry(scope=["someone-else"])])
        self.assertEqual(r["items"][0]["reason"], "principal-outside-recipient-scope")

    def test_stale_fallback_blocks(self):
        r, _ = self.run_([entry()], native=lambda r, p: None, fallback=lambda r: b"stale")
        self.assertEqual(r["items"][0]["reason"], "stale-digest")

    def test_transient_retries_bounded(self):
        calls = []
        def flaky(r, p):
            calls.append(1)
            if len(calls) < 3: raise Transient()
            return B
        r, _ = self.run_([entry()], native=flaky, retries=2)
        self.assertEqual((r["items"][0]["status"], r["items"][0]["attempts"]), (NATIVE, 3))
        calls.clear()
        def always(r, p): calls.append(1); raise Transient()
        r, _ = self.run_([entry()], native=always, fallback=lambda r: None, retries=2)
        self.assertEqual(len(calls), 3)  # 1 + 2 retries, then stop
        self.assertEqual(r["items"][0]["status"], BLOCKED)

    def test_optional_does_not_block(self):
        r, p = self.run_([entry(), entry(ref="records/x", required=False)],
                         native=lambda r, p: B if r == "records/cf020" else None, ent=lambda p, r: DENY)
        self.assertTrue(r["ok"]); self.assertEqual(list(p), ["records/cf020"])

    def test_duplicate_dispatch_is_idempotent(self):
        led, n = {}, []
        def nat(r, p): n.append(1); return B
        r1, _ = self.run_([entry()], native=nat, ledger=led)
        r2, p2 = self.run_([entry()], native=nat, ledger=led)
        self.assertEqual(len(n), 1); self.assertTrue(r2["duplicate"]); self.assertEqual(r1["idempotencyKey"], r2["idempotencyKey"])
        self.assertEqual(p2["records/cf020"], B)

    def test_receipt_has_no_content(self):
        import json
        r, _ = self.run_([entry()])
        self.assertNotIn("exact bytes", json.dumps(r))
        for k in ("principal", "deployment"): self.assertIn(k, r)
        self.assertIn("latencyMs", r["items"][0])

    def test_mcp_adapter_uses_records_collection(self):
        seen = []
        def tool(name, args):
            seen.append(args); return {"docs": {"cf020": B.decode()}}
        r, _ = self.run_([entry()], native=mcp_native(tool))
        self.assertEqual(seen[0]["collection"], "records"); self.assertEqual(r["items"][0]["status"], NATIVE)
        r, _ = self.run_([entry(ref="path:x")], native=mcp_native(tool), ent=lambda p, r: DENY)
        self.assertIn("native-unavailable", r["items"][0]["reason"])

if __name__ == "__main__": unittest.main()
