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


from foreman_context import advance, checkpoint, inherit
import test_foreman_state as fixtures

class IntegrationTests(unittest.TestCase):
    setUp = fixtures.CompletionTests.setUp
    store = fixtures.CompletionTests.store
    def project(self, accept=lambda req, receipt: True):
        return advance(self.store(), 'one', self.gw, fixtures.IMAGE, accept, self.pub)
    def test_packet_complete_restart(self):
        first = self.project()
        self.assertEqual(first['status'], 'complete')
        self.assertIn(first['evidence'], self.pub.records)
        self.assertEqual(self.project(), first)
        self.assertEqual((self.gw.calls, self.pub.calls), (1, 1))
    def test_packet_readback_recovery(self):
        self.pub.hide = True
        p = self.project()
        self.assertEqual(p['next'], 'retry_publication_readback')
        self.assertIsNone(p['evidence'])
        self.pub.hide = False
        self.assertEqual(self.project()['status'], 'complete')
        self.assertEqual(self.gw.calls, 1)
    def test_packet_semantic_failure(self):
        p = self.project(lambda req, receipt: False)
        self.assertEqual(p['next'], 'inspect_evidence')
        self.assertIsNone(p['evidence'])
        self.assertEqual(self.pub.calls, 0)
    def test_packet_quarantine(self):
        self.gw.status = lambda job: dict(jobId=job, state='held')
        self.assertTrue(self.project()['human_intervention'])
        self.assertEqual(self.pub.calls, 0)

class CheckpointTests(unittest.TestCase):
    def test_unchanged_and_changed(self):
        a = packet('quest-1','observe','a'*40)
        b = packet('quest-1','reconcile','a'*40)
        first = inherit(a)
        self.assertEqual(first['packet'], a)
        self.assertEqual(inherit(a,first['checkpoint']),dict(checkpoint=first['checkpoint'],unchanged=True))
        changed = inherit(b,first['checkpoint'])
        self.assertEqual(changed['packet'], b)
        self.assertNotEqual(changed['checkpoint'], first['checkpoint'])
    def test_bad_cursor(self):
        with self.assertRaises(ValueError): inherit(packet('q','observe','a'*40),'latest')
    def test_canonical_order(self):
        self.assertEqual(checkpoint(dict(a=1,b=2)),checkpoint(dict(b=2,a=1)))
if __name__=="__main__": unittest.main()
