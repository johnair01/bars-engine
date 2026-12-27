import unittest
from supervisor_state import decide

class SupervisorTests(unittest.TestCase):
    def step(self, **kw):
        return decide(**(dict(elapsed=1,timeout=10,cancelled=False,exit_code=None,cleanup_confirmed=False)|kw))
    def test_running(self):
        self.assertEqual(self.step().state,"running")
    def test_success_requires_cleanup(self):
        d=self.step(exit_code=0)
        self.assertFalse(d.terminal)
        self.assertTrue(d.stop)
        self.assertEqual(self.step(latched=d.outcome,cleanup_confirmed=True).state,"succeeded")
    def test_nonzero(self):
        self.assertEqual(self.step(exit_code=2,cleanup_confirmed=True).state,"failed")
    def test_timeout_latched(self):
        d=self.step(elapsed=10)
        self.assertEqual(self.step(latched=d.outcome,exit_code=137,cleanup_confirmed=True).state,"timeout")
    def test_cancel_latched(self):
        d=self.step(cancelled=True)
        self.assertEqual(self.step(latched=d.outcome,exit_code=0,cleanup_confirmed=True).state,"cancelled")
    def test_invalid_latch(self):
        with self.assertRaises(ValueError):
            self.step(latched="unknown")
