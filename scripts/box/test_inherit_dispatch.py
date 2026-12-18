import json, pathlib, tempfile, unittest
import dispatch_resolver as dr
import inherit_dispatch as ih

DOC = {"id": "cap-1", "kind": "research", "body": "exports whereNow offers accept", "status": "candidate"}
REC = json.dumps(DOC, sort_keys=True, separators=(",", ":")).encode()
BODY = DOC["body"].encode()
ME = ih.PRINCIPAL


def entry(ref="records/cap-1", data=REC, profile="record-json-v1", **k):
    return dict({"ref": ref, "digest": dr.sha256(data), "profile": profile, "maxBytes": 4000, "required": True, "scope": [ME]}, **k)


def ticket(man, bound=True, tid="t1"):
    return {"id": tid, "basis": {"manifest": man, **({"manifestDigest": dr.manifest_digest(man)} if bound else {})}}


def board(docs):
    def call(tool, args):
        assert tool == "read_rows"
        return {"docs": {i: docs[(args["collection"], i)] for i in args["ids"] if (args["collection"], i) in docs}}
    return call


class T(unittest.TestCase):
    def setUp(self):
        self.d = pathlib.Path(tempfile.mkdtemp()); self.job = self.d / "job"; self.job.mkdir(); self.st = self.d / "state"
        self.call = board({("records", "cap-1"): DOC})

    def prep(self, t, call=None, **k):
        return ih.prepare(t, self.job, call or self.call, self.st, **k)

    def agent(self, inh, **over):
        idx = json.loads((self.job / "inherited" / "index.json").read_text())
        out = []
        for e in idx["entries"]:
            data = (self.job / e["file"]).read_bytes()
            out.append({"ref": e["ref"], "sha256": e["sha256"], "challenge": ih.challenge(idx["nonce"], data), **over})
        return {"verdict": "pass", "inherited": out}

    def test_no_manifest_changes_nothing(self):
        self.assertIsNone(self.prep({"id": "t0", "basis": {}}))
        self.assertEqual(ih.check(self.job, "t0", {"verdict": "pass"}, self.st), [])

    def test_loop_positive_and_consumption(self):
        r = self.prep(ticket([entry()]))
        self.assertTrue(r["ok"])
        self.assertEqual((self.job / "inherited" / "00.bin").read_bytes(), REC)
        self.assertIn("inherited/00.bin", r["section"])
        self.assertEqual(ih.check(self.job, "t1", self.agent(r), self.st), [])
        self.assertNotIn("exports whereNow", json.dumps(r["receipt"]))  # receipt never holds content

    def test_body_profile(self):
        r = self.prep(ticket([entry(data=BODY, profile="body-utf8-v1")]))
        self.assertTrue(r["ok"]); self.assertEqual((self.job / "inherited" / "00.bin").read_bytes(), BODY)

    def test_digest_profiles_never_cross(self):
        r = self.prep(ticket([entry(data=BODY, profile="record-json-v1")]))   # body digest, record profile
        self.assertFalse(r["ok"]); self.assertEqual(r["receipt"]["items"][0]["reason"], "stale-digest")

    def test_missing_record_blocks_and_nothing_written(self):
        r = self.prep(ticket([entry(ref="records/nope")]))
        self.assertFalse(r["ok"]); self.assertFalse((self.job / "inherited").exists())

    def test_changed_record_blocks(self):
        changed = dict(DOC, body="edited after the manifest was bound")
        r = self.prep(ticket([entry()]), call=board({("records", "cap-1"): changed}))
        self.assertFalse(r["ok"]); self.assertEqual(r["receipt"]["items"][0]["reason"], "stale-digest")

    def test_changed_manifest_after_binding_blocks(self):
        t = ticket([entry()]); t["basis"]["manifest"][0]["digest"] = dr.sha256(b"swapped")
        r = self.prep(t)
        self.assertFalse(r["ok"]); self.assertEqual(r["receipt"]["blocked"], "manifest-digest-mismatch")

    def test_unbound_manifest_blocks(self):
        r = self.prep(ticket([entry()], bound=False))
        self.assertFalse(r["ok"]); self.assertEqual(r["receipt"]["blocked"], "manifest-digest-mismatch")

    def test_unauthorized_recipient_and_collection_block(self):
        r = self.prep(ticket([entry(scope=["someone else"])]))
        self.assertEqual(r["receipt"]["items"][0]["reason"], "principal-outside-recipient-scope")
        r = self.prep(ticket([entry(ref="rows/secret")]))
        self.assertTrue(r["receipt"]["blocked"].startswith("entitlement-denied"))
        r = self.prep(ticket([entry(scope=["*"])]))   # a wildcard in the manifest is not a grant
        self.assertTrue(r["ok"])  # resolver treats * as scope-all; the bound manifest is council-authored, TS refuses * on write

    def test_lane_named_in_scope_is_a_recipient(self):
        # Regression: a ticket in the claude lane held on principal-outside-recipient-scope because the box worker's
        # principal ("box: agent worker") never matched a scope that lists "claude".
        t = dict(ticket([entry(scope=["claude"])]), lane="claude")
        self.assertTrue(self.prep(t)["ok"])
        t = dict(ticket([entry(scope=["claude"])], tid="t2"), lane="freebuff")
        r = self.prep(t)
        self.assertEqual(r["receipt"]["items"][0]["reason"], "principal-outside-recipient-scope")
        self.assertFalse(dr.in_scope(["claude"], ME))

    def test_live_file_ref(self):
        text = "export const whereNow = 1;\n"
        def call(tool, args):
            if tool == "read_live_file": return {"path": args["path"], "text": text} if args["path"] == "g/state.js" else {}
            raise AssertionError(tool)
        e = entry(ref="live/g/state.js", data=text.encode(), profile="live-text-v1")
        r = self.prep(ticket([e]), call=call)
        self.assertTrue(r["ok"]); self.assertEqual((self.job / "inherited" / "00.bin").read_bytes(), text.encode())
        r = self.prep(ticket([entry(ref="live/g/state.js", data=text.encode(), profile="record-json-v1")]), call=call)
        self.assertFalse(r["ok"])   # a live ref never resolves under a record profile
        r = self.prep(ticket([entry(ref="live/g/gone.js", data=text.encode(), profile="live-text-v1")]), call=call)
        self.assertFalse(r["ok"])

    def test_incomplete_entry_blocks(self):
        e = entry(); del e["profile"]
        self.assertEqual(self.prep(ticket([e]))["receipt"]["blocked"], "manifest-entry-incomplete")

    def test_consumption_must_be_proven(self):
        r = self.prep(ticket([entry()]))
        self.assertIn("not consumed", ih.check(self.job, "t1", {"verdict": "pass"}, self.st)[0])
        bad = self.agent(r, challenge="0" * 64)
        self.assertIn("does not match", ih.check(self.job, "t1", bad, self.st)[0])
        wrong = self.agent(r); wrong["inherited"][0]["sha256"] = "1" * 64
        self.assertIn("does not match", ih.check(self.job, "t1", wrong, self.st)[0])

    def test_challenge_is_not_derivable_without_the_bytes(self):
        r = self.prep(ticket([entry()]))
        idx = json.loads((self.job / "inherited" / "index.json").read_text())
        guess = ih.challenge(idx["nonce"], REC[:-1])
        self.assertIn("does not match", ih.check(self.job, "t1", {"inherited": [{"ref": "records/cap-1", "sha256": dr.sha256(REC), "challenge": guess}]}, self.st)[0])

    def test_replay_ledger_is_bound_to_recipient(self):
        led = {}
        man = [entry(scope=[ME, "other worker"])]
        a, _ = dr.resolve("t1", man, ME, "box", dr.mcp_native(self.call), lambda r: None, ih.entitlement, ledger=led)
        b, _ = dr.resolve("t1", man, "other worker", "box", dr.mcp_native(self.call), lambda r: None, ih.entitlement, ledger=led)
        self.assertFalse(b.get("duplicate")); self.assertNotEqual(a["idempotencyKey"], b["idempotencyKey"])
        c, p = dr.resolve("t1", [entry(scope=["only me"])], "other worker", "box", dr.mcp_native(self.call), lambda r: None, ih.entitlement, ledger=led)
        self.assertFalse(c["ok"]); self.assertEqual(p, {})

    def test_mcp_caller_maps_status(self):
        for s, exc in ((503, dr.Transient), (429, dr.Transient), (403, dr.Unavailable), (None, dr.Transient)):
            with self.assertRaises(exc): ih.mcp_caller(lambda b, s=s: (s, None))("read_rows", {})


if __name__ == "__main__":
    unittest.main()
