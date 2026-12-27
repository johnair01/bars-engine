import json, os, tempfile, threading, unittest
from trusted_producer import *

KEY = b"k" * 32
BODY = "line1\r\nünï \n"
DOCS = {"records": {"a": {"body": BODY}, "b": {"body": "secret-B"}, "c": {"body": "x" * 50}}, "rows": {}}
RAW = json.dumps({"docs": DOCS}).encode()
NOW = 10_000
ATT = attest(KEY, RAW, "rev-1", NOW - 5)
def E(ref="records/a", body=BODY, **k): return dict({"ref": ref, "kind": "body", "digest": sha256(body.encode()), "maxBytes": 100, "scope": [], "requires": [], "required": True}, **k)
def grants(*items, exp=NOW + 100):
    g = GrantTable()
    for p, r, v in items: g.set(p, r, v, exp)
    return g
RA = "recv-A"

class Producer_(unittest.TestCase):
    def prod(self, g, **k): return Producer(g, KEY, **k)
    def test_allow_yields_filtered_exact_bytes_labelled_snapshot_not_native(self):
        rc, b = self.prod(grants(("p", "records/a", ALLOW))).produce(RAW, ATT, [E()], "p", RA, NOW)
        self.assertTrue(rc["ok"]); self.assertEqual(b["bytes"]["records/a"], BODY.encode())
        self.assertEqual(rc["classification"], SNAPSHOT_CLASS); self.assertNotIn("native", json.dumps(rc)); self.assertNotIn(BODY, json.dumps(rc))
        self.assertEqual(b["manifest"]["captureRevision"], "rev-1"); self.assertEqual(b["manifest"]["capturedAt"], NOW - 5)
    def test_no_grant_source_fails_closed(self):
        rc, b = Producer(None, KEY).produce(RAW, ATT, [E()], "p", RA, NOW)
        self.assertIsNone(b); self.assertEqual(rc["items"][0]["reason"], "grant-unknown")
    def test_collection_tag_is_not_entitlement(self):
        # a grant for records/a says nothing about records/b
        rc, b = self.prod(grants(("p", "records/a", ALLOW))).produce(RAW, ATT, [E(), E("records/b", "secret-B")], "p", RA, NOW)
        self.assertIsNone(b); self.assertEqual(rc["items"][1]["reason"], "grant-unknown")
    def test_optional_denied_artifact_omitted_bytes_never_present(self):
        g = grants(("p", "records/a", ALLOW), ("p", "records/b", DENY))
        rc, b = self.prod(g).produce(RAW, ATT, [E(), E("records/b", "secret-B", required=False)], "p", RA, NOW)
        self.assertTrue(rc["ok"]); self.assertEqual(list(b["bytes"]), ["records/a"])
        self.assertNotIn(b"secret-B", b"".join(b["bytes"].values())); self.assertNotIn("secret-B", json.dumps(b["manifest"]))
    def test_cross_principal_cache_no_leak(self):
        pr = self.prod(grants(("p", "records/a", ALLOW)))
        self.assertTrue(pr.produce(RAW, ATT, [E()], "p", RA, NOW)[0]["ok"])
        rc, b = pr.produce(RAW, ATT, [E()], "q", RA, NOW); self.assertIsNone(b)
        rc, b = pr.produce(RAW, ATT, [E()], "p", "recv-B", NOW); self.assertTrue(rc["ok"]); self.assertEqual(b["manifest"]["receiver"], "recv-B")
    def test_stale_and_revoked_grants(self):
        g = grants(("p", "records/a", ALLOW), exp=NOW + 10)
        self.assertIsNone(self.prod(g).produce(RAW, ATT, [E()], "p", RA, NOW + 10)[1])
        g = grants(("p", "records/a", ALLOW)); g.revoke("p", "records/a")
        self.assertIsNone(self.prod(g).produce(RAW, ATT, [E()], "p", RA, NOW)[1])
    def test_grant_source_exception_is_unknown(self):
        class Boom:
            def decide(self, *a): raise RuntimeError("down")
        self.assertIsNone(self.prod(Boom()).produce(RAW, ATT, [E()], "p", RA, NOW)[1])
    def test_deny_has_no_fallback(self):
        calls = []
        class G:
            def decide(s, p, r, n): calls.append(r); return DENY
        rc, b = self.prod(G()).produce(RAW, ATT, [E()], "p", RA, NOW)
        self.assertIsNone(b); self.assertEqual(rc["items"][0]["reason"], "grant-denied"); self.assertEqual(rc["items"][0]["bytes"], 0)
    def test_mtime_ignored_and_attestation_required(self):
        self.assertEqual(Producer(grants(("p", "records/a", ALLOW)), KEY).produce(RAW, None, [E()], "p", RA, NOW)[0]["reason"], "no-trusted-capture")
        forged = dict(ATT, capturedAt=NOW); self.assertEqual(self.prod(grants()).produce(RAW, forged, [E()], "p", RA, NOW)[0]["reason"], "capture-attestation-invalid")
        wrongkey = attest(b"z" * 32, RAW, "r", NOW); self.assertEqual(self.prod(grants()).produce(RAW, wrongkey, [E()], "p", RA, NOW)[0]["reason"], "capture-attestation-invalid")
        other = attest(KEY, b'{"docs":{}}', "r", NOW); self.assertEqual(self.prod(grants()).produce(RAW, other, [E()], "p", RA, NOW)[0]["reason"], "capture-does-not-match-bytes")
        old = attest(KEY, RAW, "r", NOW - 601); self.assertEqual(self.prod(grants()).produce(RAW, old, [E()], "p", RA, NOW)[0]["reason"], "snapshot-stale")
    def test_total_budget_and_per_entry(self):
        g = grants(("p", "records/a", ALLOW), ("p", "records/c", ALLOW))
        rc, b = self.prod(g, total_budget=20).produce(RAW, ATT, [E(), E("records/c", "x" * 50)], "p", RA, NOW)
        self.assertIsNone(b); self.assertEqual(rc["items"][1]["reason"], "total-budget-exceeded")
        self.assertIsNone(self.prod(g).produce(RAW, ATT, [E(maxBytes=3)], "p", RA, NOW)[1])
        self.assertIsNone(self.prod(g).produce(RAW, ATT, [E(body="other")], "p", RA, NOW)[1])  # stale digest
    def test_recipient_scope(self):
        self.assertIsNone(self.prod(grants(("p", "records/a", ALLOW))).produce(RAW, ATT, [E(scope=["zz"])], "p", RA, NOW)[1])

class Accept_(unittest.TestCase):
    def setUp(self):
        self.g = grants(("p", "records/a", ALLOW)); self.rc, self.b = Producer(self.g, KEY).produce(RAW, ATT, [E()], "p", RA, NOW)
    def test_accept_ok(self): self.assertTrue(accept_bundle(self.b, RA, "p", self.g, NOW, expected_digest=self.rc["bundleDigest"])["ok"])
    def test_wrong_receiver_or_principal(self):
        self.assertEqual(accept_bundle(self.b, "recv-B", "p", self.g, NOW, expected_digest=self.rc["bundleDigest"])["reason"], "bundle-bound-to-other-receiver")
        self.assertEqual(accept_bundle(self.b, RA, "q", self.g, NOW, expected_digest=self.rc["bundleDigest"])["reason"], "bundle-bound-to-other-receiver")
    def test_tamper_bytes_and_manifest_and_extra(self):
        b = json.loads(json.dumps({"manifest": self.b["manifest"]})); b["bytes"] = {"records/a": b"evil"}
        self.assertTrue(accept_bundle(b, RA, "p", self.g, NOW, expected_digest=self.rc["bundleDigest"])["reason"].startswith("bytes-differ"))
        b["manifest"]["entries"][0]["sha256"] = sha256(b"evil"); self.assertEqual(accept_bundle(b, RA, "p", self.g, NOW, expected_digest=self.rc["bundleDigest"])["reason"], "manifest-tampered")
        b2 = {"manifest": self.b["manifest"], "bytes": dict(self.b["bytes"], **{"records/b": b"secret-B"})}
        self.assertEqual(accept_bundle(b2, RA, "p", self.g, NOW, expected_digest=self.rc["bundleDigest"])["reason"], "bundle-contents-differ-from-manifest")
    def test_revoked_after_capture_and_stale(self):
        self.g.revoke("p", "records/a"); self.assertTrue(accept_bundle(self.b, RA, "p", self.g, NOW, expected_digest=self.rc["bundleDigest"])["reason"].startswith("grant-no-longer"))
        self.assertEqual(accept_bundle(self.b, RA, "p", self.g, NOW + 700, expected_digest=self.rc["bundleDigest"])["reason"], "snapshot-stale")

class Led_(unittest.TestCase):
    def setUp(self):
        self.d = os.path.join(tempfile.mkdtemp(), "led"); self.L = AssignmentLedger.initialize(self.d, "asg1", "p")
        self.g = grants(("p", "records/a", ALLOW)); self.pr = Producer(self.g, KEY)
    def run_(self, rid, man=None, g=None):
        if g: self.pr.grants = g
        return prepare_dispatch(self.L, self.pr, RAW, ATT, man or [E()], RA, "read", rid, NOW)
    def test_missing_ledger_fails_closed_and_no_implicit_create(self):
        L = AssignmentLedger(os.path.join(self.d, "nope"), "asg1", "p")
        with self.assertRaises(LedgerError): prepare_dispatch(L, self.pr, RAW, ATT, [E()], RA, "read", "r1", NOW)
        self.assertFalse(os.path.exists(os.path.join(self.d, "nope")))
        os.remove(self.L.path)                               # deletion after init must not reset to zero
        with self.assertRaises(LedgerError): self.run_("r1")
        with self.assertRaises(LedgerError): self.L.state("b")
    def test_reinit_refused(self):
        with self.assertRaises(LedgerError): AssignmentLedger.initialize(self.d, "asg1", "p")
    def test_success_with_actual_acceptance_is_terminal(self):
        dec = self.run_("r1"); self.assertTrue(dec["readyForAcceptance"]); self.assertFalse(dec["infer"])
        completed = complete_dispatch(self.L, dec, dec["bundle"], RA, self.g, NOW)
        self.assertTrue(completed["infer"]); acc = completed["acceptance"]
        st = self.L.state(dec["blockerId"]); self.assertEqual(st["terminal"], "resolved")
        self.assertEqual(st["attempts"][0]["evidenceAfter"], sha256(canon(acc))); self.assertNotIsInstance(st["attempts"][0]["evidenceAfter"], bool)
        d2 = self.run_("r2"); self.assertEqual((d2["infer"], d2["reason"]), (False, "terminal:resolved"))
    def test_bool_or_wrong_acceptance_not_success(self):
        dec = self.run_("r1")
        self.assertFalse(complete_dispatch(self.L, dec, True, RA, self.g, NOW)["infer"])
        dec = self.run_("r2")
        self.assertFalse(complete_dispatch(self.L, dec, dec["bundle"], "recv-B", self.g, NOW)["infer"])
        self.assertEqual(self.L.state(dec["blockerId"])["terminal"], "budget-exhausted")
        self.assertEqual(self.run_("r3")["reason"], "terminal:budget-exhausted")
    def test_two_corrective_attempts_shared_across_callers(self):
        L2 = AssignmentLedger(self.d, "asg1", "p")           # restart / second worker
        a = self.run_("r1"); self.assertTrue(a["readyForAcceptance"]); self.assertFalse(a["infer"]); complete_dispatch(self.L, a, {"ok": False}, RA, self.g, NOW)
        self.L = L2; b = self.run_("r2"); complete_dispatch(L2, b, {"ok": False}, RA, self.g, NOW)
        self.assertFalse(self.run_("r3")["infer"])
    def test_duplicate_request_spends_nothing(self):
        self.assertTrue(self.run_("r1")["readyForAcceptance"]); d = self.run_("r1"); self.assertEqual((d["infer"], d["reason"]), (False, "duplicate-request"))
        self.assertEqual(len(self.L.state(d["blockerId"])["attempts"]), 1)
    def test_denied_required_is_terminal_spends_nothing_and_no_inference(self):
        d = self.run_("r1", g=grants(("p", "records/a", DENY))); self.assertFalse(d["infer"])
        st = self.L.state(d["blockerId"]); self.assertEqual((st["terminal"], st["attempts"]), ("denied", []))
        self.pr.grants = self.g                               # even after a later allow, denial stays terminal
        self.assertEqual(self.run_("r2")["reason"], "terminal:denied")
    def test_unknown_blocked_prerequisite_no_inference(self):
        d = Producer(None, KEY); self.pr = d; r = self.run_("r1"); self.assertFalse(r["infer"]); self.assertIsNone(r["bundle"])
    def test_non_authority_failure_spends_attempt(self):
        d = self.run_("r1", man=[E(body="stale")]); self.assertFalse(d["infer"])
        st = self.L.state(d["blockerId"]); self.assertEqual((len(st["attempts"]), st["attempts"][0]["outcome"], st["terminal"]), (1, "failed", None))
    def test_other_assignment_and_principal_isolated(self):
        self.run_("r1"); self.run_("r2", man=[E(body="stale")])
        L2 = AssignmentLedger.initialize(self.d, "asg2", "p"); L3 = AssignmentLedger.initialize(self.d, "asg1", "q")
        self.assertNotEqual(L2.path, self.L.path); self.assertNotEqual(L3.path, self.L.path)
        self.assertTrue(prepare_dispatch(L2, self.pr, RAW, ATT, [E()], RA, "read", "r1", NOW)["readyForAcceptance"])
    def test_foreign_file_content_is_corrupt(self):
        with open(self.L.path, "w") as f: json.dump({"assignment": "other", "principal": "p", "blockers": {}}, f)
        with self.assertRaises(LedgerError): self.L.state("b")
    def test_concurrent_attempts_cap_two(self):
        got = []; bid = "b"
        ts = [threading.Thread(target=lambda i=i: got.append(AssignmentLedger(self.d, "asg1", "p").reserve(bid, "req%d" % i, "x")["granted"])) for i in range(12)]
        [t.start() for t in ts]; [t.join() for t in ts]; self.assertEqual(sum(got), 2)
    def test_concurrent_same_request_one_grant(self):
        got = []
        ts = [threading.Thread(target=lambda: got.append(AssignmentLedger(self.d, "asg1", "p").reserve("b", "same", "x")["granted"])) for _ in range(8)]
        [t.start() for t in ts]; [t.join() for t in ts]; self.assertEqual(sum(got), 1)

class BoundaryRegression(unittest.TestCase):
    def setUp(self):
        self.g = grants(("p", "records/a", ALLOW))
        self.rc, self.b = Producer(self.g, KEY).produce(RAW, ATT, [E()], "p", RA, NOW)

    def test_missing_key_refuses_issuance_and_verification(self):
        for key in (b"", b"short"):
            with self.assertRaises(ValueError): attest(key, RAW, "rev", NOW)
            self.assertFalse(verify_capture(ATT, RAW, key, NOW)[0])

    def test_missing_trusted_expectation(self):
        self.assertEqual(accept_bundle(self.b, RA, "p", self.g, NOW)["reason"], "untrusted-bundle-digest")

    def test_recomputed_bundle_digest_does_not_replace_trusted_expectation(self):
        b = {"manifest": json.loads(json.dumps(self.b["manifest"])), "bytes": {"records/a": b"altered"}}
        m = b["manifest"]; m.pop("bundleDigest"); m["entries"][0]["sha256"] = sha256(b"altered")
        m["entries"][0]["bytes"] = 7; m["totalBytes"] = 7; m["bundleDigest"] = sha256(canon(m))
        self.assertEqual(accept_bundle(b, RA, "p", self.g, NOW, expected_digest=self.rc["bundleDigest"])["reason"], "untrusted-bundle-digest")

    def test_actual_bytes_and_duplicate_reference(self):
        m = self.b["manifest"]; m.pop("bundleDigest"); m["totalBytes"] = 1; m["bundleDigest"] = sha256(canon(m))
        self.assertEqual(accept_bundle(self.b, RA, "p", self.g, NOW, max_total=2, expected_digest=m["bundleDigest"])["reason"], "total-budget-exceeded")
        self.assertEqual(accept_bundle(self.b, RA, "p", self.g, NOW, expected_digest=m["bundleDigest"])["reason"], "total-byte-count-mismatch")
        m.pop("bundleDigest"); m["entries"] *= 2; m["bundleDigest"] = sha256(canon(m))
        self.assertEqual(accept_bundle(self.b, RA, "p", self.g, NOW, expected_digest=m["bundleDigest"])["reason"], "duplicate-bundle-reference")

    def test_revoked_between_prepare_and_accept(self):
        with tempfile.TemporaryDirectory() as d:
            ledger = AssignmentLedger.initialize(d, "assignment", "p")
            dec = prepare_dispatch(ledger, Producer(self.g, KEY), RAW, ATT, [E()], RA, "read", "req", NOW)
            self.assertTrue(dec["readyForAcceptance"]); self.assertFalse(dec["infer"])
            self.g.revoke("p", "records/a")
            self.assertFalse(complete_dispatch(ledger, dec, dec["bundle"], RA, self.g, NOW)["infer"])

if __name__ == "__main__": unittest.main()
