import unittest
from foreman import next_action

class ForemanTests(unittest.TestCase):
    def check(self, expected, **kw):
        args=dict(revision='a'*40,approved_commits=['a'*40],dependencies_ready=True,candidate_ready=True)
        args.update(kw)
        self.assertEqual(next_action(**args).action,expected)
    def test_ready(self): self.check('submit')
    def test_candidate(self): self.check('prepare_candidate',candidate_ready=False)
    def test_dependencies(self): self.check('resolve_dependencies',dependencies_ready=False)
    def test_review(self): self.check('request_review',approved_commits=[])
    def test_running(self): self.check('observe',job_state='running')
    def test_queued(self): self.check('observe',job_state='queued')
    def test_quarantine(self): self.check('reconcile',job_state='quarantined')
    def test_unverified_success(self): self.check('verify_receipt',job_state='succeeded')
    def test_unverified_failure(self): self.check('verify_receipt',job_state='failed')
    def test_repair(self): self.check('repair',job_state='failed',receipt_verified=True,attempts=1)
    def test_exhaustion(self): self.check('escalate',job_state='failed',receipt_verified=True,attempts=3)
    def test_publish(self): self.check('publish',job_state='succeeded',receipt_verified=True)
    def test_complete(self): self.check('complete',job_state='succeeded',receipt_verified=True,published=True)
    def test_false_publication(self):
        with self.assertRaises(ValueError): self.check('complete',published=True)
    def test_bad_revision(self):
        with self.assertRaises(ValueError): self.check('submit',revision='main')
    def test_bad_budget(self):
        with self.assertRaises(ValueError): self.check('submit',attempts=-1)
    def test_bad_state(self):
        with self.assertRaises(ValueError): self.check('submit',job_state='unknown')
    def test_exhausted_submission(self): self.check('escalate',attempts=3)
    def test_non_boolean(self):
        with self.assertRaises(ValueError): self.check('submit',receipt_verified='yes')
