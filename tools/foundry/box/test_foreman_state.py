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


from foreman_broker import gateway_fingerprint
from execution_evidence import seal_receipt

IMAGE = 'python@sha256:' + 'b'*64
class CompletionGateway(Gateway):
    def status(self, job):
        return dict(jobId=job,state='done',attempts=1,receipt=seal_receipt(dict(
            jobId=job,commit=REQUEST['commit'],requestFingerprint=gateway_fingerprint(REQUEST),
            image=IMAGE,backend='podman',cleanupConfirmed=True,attempt=1,
            claimant='box-1',outcome='succeeded',exitCode=0)))
class Publisher:
    def __init__(self):
        self.records={}; self.calls=0; self.lose_reply=False; self.hide=False
    def put(self,key,evidence):
        self.calls+=1
        if key in self.records and self.records[key]!=evidence: raise ValueError('conflict')
        self.records[key]=evidence
        if self.lose_reply:
            self.lose_reply=False
            raise ConnectionError('publication reply lost')
    def read(self,key): return None if self.hide else self.records.get(key)

class CompletionTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
        self.gw=CompletionGateway(); self.pub=Publisher()
        self.store().submit('one',REQUEST,self.gw)
    def store(self): return Undertakings(self.tmp.name)
    def finish(self,accept=lambda req,receipt: True,image=IMAGE):
        return self.store().complete('one',self.gw,image,accept,self.pub)
    def test_complete_restart(self):
        self.assertEqual(self.finish(),'complete')
        self.assertEqual(self.finish(),'complete')
        self.assertEqual(self.pub.calls,1)
        self.assertEqual(self.store().submit('one',REQUEST,self.gw),'job-1')
        self.assertEqual(self.gw.calls,1)
    def test_publication_lost_reply(self):
        self.pub.lose_reply=True
        with self.assertRaises(ConnectionError): self.finish()
        self.assertEqual(self.finish(),'complete')
        self.assertEqual((self.pub.calls,len(self.pub.records)),(2,1))
    def test_no_readback(self):
        self.pub.hide=True
        self.assertEqual(self.finish(),'publication_unconfirmed')
        self.pub.hide=False
        self.assertEqual(self.finish(),'complete')
    def test_semantic_rejection(self):
        self.assertEqual(self.finish(lambda req,receipt: False),'qualification_failed')
        self.assertEqual(self.pub.calls,0)
    def test_runtime_mismatch(self):
        with self.assertRaises(ValueError): self.finish(image='python@sha256:'+'c'*64)
        self.assertEqual(self.pub.calls,0)
    def test_published_readback_missing(self):
        self.assertEqual(self.finish(),'complete')
        self.pub.records.clear()
        self.assertEqual(self.finish(),'publication_unconfirmed')
    def test_wait(self):
        self.gw.status=lambda job: dict(jobId=job,state='claimed')
        self.assertEqual(self.finish(),'observe')
    def test_quarantine(self):
        self.gw.status=lambda job: dict(jobId=job,state='held')
        self.assertEqual(self.finish(),'reconcile')
