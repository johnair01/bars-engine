import unittest
from execution_contract import fingerprint
from execution_evidence import seal_receipt
from foreman_broker import decide, verified_terminal

REQUEST=dict(repository='johnair01/bars-engine',commit='a'*40,profile='development',argv=['python3','-m','unittest'],cwd='tools/foundry/box',timeout=60,idempotencyKey='foreman-proof-001')
IMAGE='python@sha256:'+'b'*64
def status(**changes):
    body=dict(jobId='job-1',commit=REQUEST['commit'],requestFingerprint=fingerprint(REQUEST),image=IMAGE,backend='podman',cleanupConfirmed=True,attempt=1,claimant='box-1',outcome='succeeded',exitCode=0)
    body.update(changes)
    return dict(jobId='job-1',state=body['outcome'],attempts=1,receipt=seal_receipt(body))
class BrokerTests(unittest.TestCase):
    def decide(self, **kw):
        args=dict(approved_commits=[REQUEST['commit']],dependencies_ready=True,candidate_ready=True,expected_image=IMAGE)
        args.update(kw)
        return decide(REQUEST,**args)
    def test_submit(self): self.assertEqual(self.decide(),'submit')
    def test_wait(self): self.assertEqual(self.decide(job_id='job-1'),'observe')
    def test_success(self): self.assertEqual(self.decide(job_id='job-1',status=status()),'publish')
    def test_failure(self): self.assertEqual(self.decide(job_id='job-1',status=status(outcome='failed',exitCode=1)),'repair')
    def test_bindings(self):
        for changes in [dict(commit='c'*40),dict(requestFingerprint='c'*64),dict(image='python@sha256:'+'c'*64),dict(cleanupConfirmed=False),dict(attempt=2),dict(jobId='other'),dict(exitCode=1),dict(backend='process')]:
            with self.subTest(changes=changes),self.assertRaises(ValueError):
                verified_terminal(REQUEST,'job-1',status(**changes),IMAGE)
    def test_tamper(self):
        s=status();s['receipt']['claimant']='other'
        with self.assertRaises(ValueError): verified_terminal(REQUEST,'job-1',s,IMAGE)
    def test_wrong_job(self):
        with self.assertRaises(ValueError): self.decide(job_id='other',status=status())
    def test_quarantine(self): self.assertEqual(self.decide(job_id='job-1',status=dict(jobId='job-1',state='quarantined')),'reconcile')

    def test_live_ready_claimed(self):
        for state in ('ready','claimed'):
            self.assertEqual(self.decide(job_id='job-1',status=dict(jobId='job-1',state=state)),'observe')
    def test_live_done(self):
        s=status();s['state']='done'
        self.assertEqual(self.decide(job_id='job-1',status=s),'publish')
