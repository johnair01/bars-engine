import tempfile
import unittest
from pathlib import Path
from contextlib import contextmanager
from unittest.mock import patch
import broker_loop as b
from broker_journal import Journal
from execution_evidence import seal_receipt

COMMIT='a'*40
JOB=dict(id='job-1',claimedBy='box-001:claim',attempts=1,basis=dict(fingerprint='b'*64,request=dict(repository='johnair01/bars-engine',commit=COMMIT,profile='development',argv=['python3','-c','print(1)'],cwd='.',timeout=10,idempotencyKey='proof-key-00000001')))

class Transport:
    def __init__(self):
        self.claims=0
        self.fail=False
        self.receipt=None
    def claim(self):
        self.claims+=1
        return JOB
    def heartbeat(self,claim): return True
    def complete(self,claim,receipt):
        if self.fail: raise OSError('offline')
        self.receipt=receipt
        return True

class Integration(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name)
        self.journal=Journal(self.root)
        self.transport=Transport()
        @contextmanager
        def workspace(*args):
            if COMMIT not in args[-1]: raise ValueError('unapproved')
            yield self.root
        for name,value in [('prepare_workspace',workspace),('container_argv',lambda *a,**k:[]),('PodmanBackend',lambda *a:object()),('supervise',self.supervise)]:
            p=patch.object(b,name,value)
            p.start()
            self.addCleanup(p.stop)
        self.outcome='succeeded'
        self.cleanup=True
    def supervise(self,backend,**kw):
        kw['persist'](self.outcome)
        if not self.cleanup: raise RuntimeError('cleanup unconfirmed')
        return seal_receipt(dict(backend='podman',cleanupConfirmed=True,outcome=self.outcome,exitCode=0 if self.outcome=='succeeded' else 7,streams={}))
    def run_job(self,approved=None):
        return b.run_once(self.transport,self.journal,self.root,self.root,{COMMIT} if approved is None else approved)
    def test_success(self):
        self.assertTrue(self.run_job())
        self.assertEqual(self.transport.receipt['jobId'],'job-1')
        self.assertEqual(self.journal.unresolved(),[])
    def test_nonzero(self):
        self.outcome='failed'
        self.run_job()
        self.assertEqual(self.transport.receipt['exitCode'],7)
    def test_publication_failure_restart(self):
        self.transport.fail=True
        with self.assertRaises(OSError): self.run_job()
        self.assertEqual(self.journal.unresolved()[0][1]['state'],'receipt')
        self.journal=Journal(self.root)
        self.transport.fail=False
        self.assertTrue(self.run_job())
        self.assertEqual(self.journal.unresolved(),[])
        self.assertEqual(self.transport.claims,1)
    def test_node_refused_unless_registered_and_provisioned(self):
        from registered_jobs import load
        job=load()['qualify-mcp-compact']
        for argv in (['node','-e','1'],list(job['argv'])):
            JOB['basis']['request']=dict(JOB['basis']['request'],argv=argv,timeout=60)
            self.addCleanup(JOB['basis']['request'].update,argv=['python3','-c','print(1)'])
            with self.assertRaises(ValueError): self.run_job()
            self.assertIsNone(self.transport.receipt)
            self.assertEqual(self.journal.unresolved(),[])
    def _node_job(self):
        from registered_jobs import load
        job=load()['qualify-mcp-compact']
        JOB['basis']['request']=dict(JOB['basis']['request'],argv=list(job['argv']),cwd=job['cwd'],timeout=60)
        self.addCleanup(JOB['basis']['request'].update,argv=['python3','-c','print(1)'],cwd='.',timeout=10)
    def test_refusal_does_not_strand_the_broker(self):
        self._node_job()
        with self.assertRaises(ValueError): self.run_job()
        self.assertEqual(self.journal.unresolved(),[])
        self.assertIsNone(self.transport.receipt)
    def test_missing_dependencies_do_not_strand_the_broker(self):
        self._node_job()
        deps=self.root/'deps'; deps.mkdir()
        with patch.object(b,'prepare_workspace',self.workspace_with_lock):
            with self.assertRaisesRegex(ValueError,'no prebuilt'):
                b.run_once(self.transport,self.journal,self.root,self.root,{COMMIT},node_image='localhost/node@sha256:'+'a'*64,deps_root=deps)
        self.assertEqual(self.journal.unresolved(),[])
        self.assertIsNone(self.transport.receipt)
    def workspace_with_lock(self,*args):
        @contextmanager
        def cm():
            ws=self.root/'wsx'; ws.mkdir(exist_ok=True); (ws/'package-lock.json').write_text('{}')
            yield ws
        return cm()
    def test_unapproved(self):
        with self.assertRaises(ValueError): self.run_job(set())
        self.assertIsNone(self.transport.receipt)
    def test_cleanup_failure(self):
        self.cleanup=False
        with self.assertRaises(RuntimeError): self.run_job()
        self.assertEqual(self.journal.unresolved()[0][1]['state'],'stopping')
        with self.assertRaises(RuntimeError): self.run_job()
        self.assertEqual(self.transport.claims,1)
    def test_heartbeat_loss(self):
        from broker_transport import LeaseGuard
        from unittest.mock import Mock
        transport=Mock()
        transport.heartbeat.side_effect=[True,False]
        with LeaseGuard(transport,{},interval=0.01) as guard:
            self.assertTrue(guard.lost.wait(1))
    def test_lock(self):
        import fcntl
        with (self.root/'broker.lock').open('a') as lock:
            fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
            with self.assertRaises(BlockingIOError): self.run_job()
        self.assertEqual(self.transport.claims,0)

if __name__=='__main__': unittest.main()
