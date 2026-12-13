import os, tempfile, unittest
import activation as a

AK, BK = b"a" * 32, b"b" * 32
C1, C2 = "1" * 40, "2" * 40
N = "nonce-0123456789ab"

class T(unittest.TestCase):
    def setUp(self):
        self.l = a.Ledger(os.path.join(tempfile.mkdtemp(), "ledger.json"))
    def ap(self, commit=C1, exp=1000, nonce=N, approver="operator", key=AK):
        return a.make_approval(key, approver, commit, exp, nonce)
    def act(self, commit=C1, ap=None, now=10, worker="worker", op=a.OPERATION):
        return a.activate(self.l, AK, BK, worker, op, commit, ap or self.ap(commit), now)
    def test_happy_receipt_authentic(self):
        r = self.act()
        self.assertEqual(r["verdict"], "pass"); self.assertFalse(r["live"])
        self.assertEqual(r["argv"][0], "python3")
        self.assertTrue(a.verify_receipt(BK, r))
        r["verdict"] = "x"; self.assertFalse(a.verify_receipt(BK, r))
    def test_unauthorized_operation(self):
        with self.assertRaises(ValueError): self.act(op="rm-rf")
    def test_unauthorized_revision(self):
        with self.assertRaises(ValueError): self.act(commit=C2, ap=self.ap(C1))
        with self.assertRaises(ValueError): self.act(commit="main")
    def test_forged_approval(self):
        with self.assertRaises(ValueError): self.act(ap=self.ap(key=b"w" * 32))
    def test_self_approval_refused(self):
        with self.assertRaises(ValueError): self.act(ap=self.ap(approver="worker"))
    def test_duplicate_idempotent(self):
        calls = []
        def run(): calls.append(1); return a._run()
        for _ in range(2):
            r = a.activate(self.l, AK, BK, "worker", a.OPERATION, C1, self.ap(), 10, run)
        self.assertEqual(len(calls), 1); self.assertTrue(r["replay"])
    def test_expiry(self):
        with self.assertRaises(ValueError): self.act(now=1000)
    def test_rollback_blocks_then_other_revision_ok(self):
        self.act()
        a.rollback(self.l, AK, self.ap(nonce="rollback-0123456789"), C1)
        with self.assertRaises(ValueError): self.act(ap=self.ap(nonce="nonce-second-12345"))
        self.assertEqual(self.act(commit=C2, ap=self.ap(C2, nonce="nonce-third-123456"))["verdict"], "pass")
    def test_rollback_unauthentic(self):
        with self.assertRaises(ValueError): a.rollback(self.l, AK, self.ap(key=b"w" * 32), C1)
    def test_failed_run_not_recorded(self):
        r = a.activate(self.l, AK, BK, "worker", a.OPERATION, C1, self.ap(), 10, lambda: (0, "bad"))
        self.assertEqual(r["verdict"], "fail"); self.assertEqual(self.l.load()["activations"], {})
    def test_argv_constant(self):
        self.assertEqual(a.ARGV[0], "python3"); self.assertEqual(len(a.ARGV), 3)

if __name__ == "__main__": unittest.main()
