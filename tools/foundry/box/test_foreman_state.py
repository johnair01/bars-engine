import tempfile
import unittest
from foreman_state import Undertakings

REQUEST = dict(repository='johnair01/bars-engine',commit='a'*40,profile='development',argv=['python3','-m','unittest'],cwd='tools/foundry/box',timeout=60,idempotencyKey='foreman-state-001')
class Gateway:
    def __init__(self):
        self.jobs = {}; self.calls = 0; self.lose_reply = False
    def submit(self, req):
        self.calls += 1
        key = req['idempotencyKey']
        job = self.jobs.setdefault(key, 'job-1')
        if self.lose_reply:
            self.lose_reply = False
            raise ConnectionError('reply lost')
        return {'jobId':job}
class StateTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
        self.gw = Gateway()
    def store(self): return Undertakings(self.tmp.name)
    def test_restart(self):
        self.assertEqual(self.store().submit('one',REQUEST,self.gw),'job-1')
        self.assertEqual(self.store().submit('one',REQUEST,self.gw),'job-1')
        self.assertEqual(self.gw.calls,1)
    def test_lost_reply(self):
        self.gw.lose_reply=True
        with self.assertRaises(ConnectionError): self.store().submit('one',REQUEST,self.gw)
        self.assertEqual(self.store().submit('one',REQUEST,self.gw),'job-1')
        self.assertEqual((self.gw.calls,len(self.gw.jobs)),(2,1))
    def test_changed_request(self):
        self.store().submit('one',REQUEST,self.gw)
        with self.assertRaises(ValueError): self.store().submit('one',dict(REQUEST,timeout=61),self.gw)
    def test_path_escape(self):
        with self.assertRaises(ValueError): self.store().submit('../one',REQUEST,self.gw)
    def test_bad_reply(self):
        class Bad:
            def submit(self, req): return {}
        with self.assertRaises(ValueError): self.store().submit('one',REQUEST,Bad())
        self.assertEqual(self.store().submit('one',REQUEST,self.gw),'job-1')
