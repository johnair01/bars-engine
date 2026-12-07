import json, os, tempfile, threading, unittest
import dispatch_resolver as dr
from snapshot_preflight import *

BODY = "line1\r\nünï  trailing \n"
DOC = {"records": {"a": {"body": BODY, "kind": "research"}, "obj": {"title": "no body"}}, "rows": {}}
RAW = json.dumps({"docs": DOC}).encode()
D = sha256(BODY.encode("utf-8"))
CAPS = {"read:records", "spec-kit"}
def E(**k): return dict({"ref": "records/a", "kind": "body", "digest": D, "maxBytes": 100, "scope": ["cf020b"], "requires": [], "required": True}, **k)
def pf(man, caps=CAPS, mtime=1000, now=1100, p="cf020b", **kw): return preflight("t", man, p, "box", caps, RAW, mtime, now=now, sleep=lambda s: None, **kw)

class Pre(unittest.TestCase):
    def test_positive_exact_bytes(self):
        r, p = pf([E()])
        self.assertTrue(r["ok"]); self.assertEqual(p["records/a"], BODY.encode())
        self.assertEqual(r["resolvedDependencies"][0]["sha256"], D); self.assertEqual(r["items"][0]["status"], "native")
        self.assertEqual(r["snapshot"]["sha256"], sha256(RAW)); self.assertNotIn(BODY, json.dumps(r))
    def test_byte_semantics_negative(self):
        for body in (BODY.replace("\r\n", "\n"), BODY.rstrip(), BODY.encode("utf-8").decode("latin-1")):
            self.assertFalse(pf([E(digest=sha256(body.encode()))])[0]["ok"])
    def test_non_string_doc_is_missing_not_json(self):
        r, p = pf([E(ref="records/obj")]); self.assertFalse(r["ok"]); self.assertEqual(p, {})
    def test_content_kind_reads_text(self):
        raw = json.dumps({"docs": {"records": {"c": {"text": "T"}}}}).encode()
        r, p = preflight("t", [E(ref="records/c", kind="content", digest=sha256(b"T"))], "cf020b", "box", CAPS, raw, 1000, now=1001)
        self.assertTrue(r["ok"])
    def test_stale_and_future_and_garbage(self):
        self.assertEqual(pf([E()], now=1000 + 601)[0]["reason"], "snapshot-stale")
        self.assertEqual(pf([E()], now=999)[0]["reason"], "snapshot-stale")
        self.assertTrue(pf([E()], now=1600)[0]["ok"])
        r, _ = preflight("t", [E()], "cf020b", "box", CAPS, b"nope", 1000, now=1001); self.assertEqual(r["reason"], "snapshot-unparseable")
        r, _ = preflight("t", [E()], "cf020b", "box", CAPS, b"{}", 1000, now=1001); self.assertEqual(r["reason"], "snapshot-no-docs")
    def test_capability_blocks_before_read(self):
        def boom(*a): raise AssertionError("read happened")
        r, _ = pf([E(requires=["gpu"])]); self.assertEqual((r["stage"], r["ok"]), ("capability", False)); self.assertEqual(r["blocked"][0]["missing"], ["gpu"])
        r, _ = pf([E()], caps={"spec-kit"}); self.assertEqual(r["blocked"][0]["missing"], ["read:records"])
    def test_wrong_principal_and_optional_skip(self):
        self.assertEqual(pf([E()], p="other")[0]["blocked"][0]["reason"], "principal-outside-recipient-scope")
        r, p = pf([E(), E(ref="records/zz", required=False, requires=["gpu"])]); self.assertTrue(r["ok"]); self.assertEqual(r["skipped"], ["records/zz"])
    def test_missing_required_and_path_ref(self):
        self.assertFalse(pf([E(ref="records/nope")])[0]["ok"])
        r, _ = pf([E(ref="council/x.md")]); self.assertFalse(r["ok"])   # path ref: no native, no fallback, entitlement unknown
    def test_manifest_typing(self):
        for bad in (E(kind="json"), E(digest="XYZ"), E(maxBytes=0), E(ref="nosep")):
            self.assertEqual(pf([bad])[0]["stage"], "manifest")
    def test_oversize(self):
        self.assertFalse(pf([E(maxBytes=3)])[0]["ok"])

class Led(unittest.TestCase):
    def setUp(self): self.d = tempfile.mkdtemp(); self.L = Ledger(self.d, "cf020b")
    def run_(self, results, **k):
        out = []
        for ok in results: out.append(remediate(self.L, "read", "records/a", "null-read", "ev", "use collection=records", lambda n, ok=ok: ok, **k))
        return out
    def test_two_failed_then_escalate_third_runs_nothing(self):
        calls = []
        for _ in range(3): remediate(self.L, "read", "records/a", "null-read", "ev", "x", lambda n: calls.append(n) or False)
        self.assertEqual(calls, [1, 2])
        o = remediate(self.L, "read", "records/a", "null-read", "ev", "x", lambda n: calls.append(n))
        self.assertEqual((o["decision"], o["reason"]), ("escalate", "terminal:budget-exhausted")); self.assertEqual(calls, [1, 2])
    def test_decisions(self):
        o = self.run_([False, False]); self.assertEqual([x["decision"] for x in o], ["continue", "escalate"])
    def test_first_success_stops(self):
        o = self.run_([True]); self.assertEqual(o[0]["decision"], "resolved")
    def test_denial_terminal_zero_attempts(self):
        calls = []
        o = remediate(self.L, "read", "records/a", "null-read", "ev", "x", lambda n: calls.append(n), denied=True)
        o2 = remediate(self.L, "read", "records/a", "null-read", "ev", "x", lambda n: calls.append(n))
        self.assertEqual((o["reason"], o2["reason"], calls), ("denied", "terminal:denied", []))
    def test_restart_and_duplicate_preserve_count(self):
        self.run_([False]); L2 = Ledger(self.d, "cf020b")
        o = remediate(L2, "read", "records/a", "null-read", "ev", "x", lambda n: False); self.assertEqual(o["attempts"], 2)
        self.assertEqual(remediate(L2, "read", "records/a", "null-read", "ev", "x", lambda n: True)["decision"], "escalate")
    def test_renamed_description_cannot_reset_but_new_class_gets_own(self):
        self.run_([False, False])
        o = remediate(self.L, "read", "records/a", "null-read", "different evidence digest", "renamed action", lambda n: True)
        self.assertEqual(o["decision"], "escalate")
        o = remediate(self.L, "read", "records/a", "stale-digest", "ev", "x", lambda n: True); self.assertEqual(o["decision"], "resolved")
    def test_principal_scoped(self):
        self.run_([False, False])
        o = remediate(Ledger(self.d, "other"), "read", "records/a", "null-read", "ev", "x", lambda n: True); self.assertEqual(o["decision"], "resolved")
    def test_concurrent_reservations_cap_at_two(self):
        got = []; bid = blocker_id("r", "a", "c")
        ts = [threading.Thread(target=lambda: got.append(Ledger(self.d, "cf020b").reserve(bid, "x", "e")["granted"])) for _ in range(12)]
        [t.start() for t in ts]; [t.join() for t in ts]; self.assertEqual(sum(got), 2)
    def test_missing_and_corrupt_ledger_fail_closed(self):
        with self.assertRaises(LedgerError): Ledger(os.path.join(self.d, "nope"), "p").reserve("b", "a", "e")
        self.L.reserve("b", "a", "e"); open(self.L.path, "w").write("{bad")
        with self.assertRaises(LedgerError): self.L.reserve("b", "a", "e")
        with self.assertRaises(LedgerError): Ledger(self.d, "../x")
    def test_deny_requires_terminal_class(self):
        with self.assertRaises(LedgerError): self.L.deny("b", "retry-later")
if __name__ == "__main__": unittest.main()
