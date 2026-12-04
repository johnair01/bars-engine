import tempfile
import unittest
from pathlib import Path
from provisioning_queue import Queue

class QueueTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path=Path(self.tmp.name)/'queue.db'
        self.q=Queue(self.path)
        self.addCleanup(self.q.db.close)
        self.raw=dict(instrument='node-development',recipe='first-light-002',revision='a'*40,idempotencyKey='qualification-0001')
    def test_idempotency(self):
        a=self.q.submit('alice',self.raw)
        self.assertEqual(a,self.q.submit('alice',self.raw))
        with self.assertRaisesRegex(ValueError,'conflict'):
            self.q.submit('alice',dict(self.raw,revision='b'*40))
    def test_ownership(self):
        a=self.q.submit('alice',self.raw)
        b=self.q.submit('bob',self.raw)
        self.assertNotEqual(a,b)
        with self.assertRaisesRegex(ValueError,'not found'):
            self.q.status('bob',a['id'])
    def test_claim_and_complete(self):
        a=self.q.submit('alice',self.raw)
        self.assertEqual(self.q.claim()['id'],a['id'])
        self.assertIsNone(self.q.claim())
        self.assertTrue(self.q.complete(a['id'],{'ok':True},True))
        self.assertFalse(self.q.complete(a['id'],{},False))
        self.assertEqual(self.q.status('alice',a['id'])['state'],'done')
    def test_recovery(self):
        a=self.q.submit('alice',self.raw)
        self.q.claim()
        other=Queue(self.path)
        self.addCleanup(other.db.close)
        self.assertEqual(other.quarantine(),1)
        self.assertIsNone(other.claim())
        self.assertFalse(other.complete(a['id'],{},True))
        self.assertEqual(other.status('alice',a['id'])['state'],'held')
