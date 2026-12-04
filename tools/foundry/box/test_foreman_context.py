import unittest
from foreman_context import packet, encode, OUTCOMES

class ContextTests(unittest.TestCase):
    def test_all_outcomes(self):
        for outcome in OUTCOMES:
            with self.subTest(outcome=outcome):
                p=packet("quest-1",outcome,"a"*40,"foreman-"+"b"*64 if outcome=="complete" else None)
                self.assertLess(len(encode(p)),512)
                self.assertEqual(p["human_intervention"],outcome in ("reconcile","request_review"))
                self.assertEqual(p["status"]=="complete",outcome=="complete")
    def test_no_unverified_completion(self):
        with self.assertRaises(ValueError): packet("quest-1","complete","a"*40)
    def test_no_evidence_on_failure(self):
        with self.assertRaises(ValueError): packet("quest-1","repair_review","a"*40,"foreman-"+"b"*64)
    def test_invalid_inputs(self):
        for args in [("../x","observe","a"*40),("q","invented","a"*40),("q","observe","main")]:
            with self.assertRaises(ValueError): packet(*args)
    def test_ownership(self):
        self.assertEqual(packet("q","publication_unconfirmed","a"*40)["owner"],"environment")
        self.assertEqual(packet("q","repair_review","a"*40)["owner"],"intelligence")
        self.assertEqual(packet("q","request_review","a"*40)["owner"],"operator")
if __name__=="__main__": unittest.main()
