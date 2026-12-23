import unittest
from execution_adapter import supervise

class Fake:
    kind='simulation'
    def __init__(self, code=0, clean=True):
        self.code=code
        self.clean=clean
        self.stopped=False
    def poll(self):
        return [('stdout',b'abcdef')],self.code
    def stop_and_confirm(self):
        self.stopped=True
        return self.clean
    def drain(self):
        return [('stderr',b'end')]

class AdapterTests(unittest.TestCase):
    def run_job(self,b,**kw):
        ticks=iter(range(100))
        return supervise(b,**(dict(timeout=3,clock=lambda:next(ticks),cancelled=lambda:False,persist=lambda x:None,limit=4)|kw))
    def test_success(self):
        r=self.run_job(Fake())
        self.assertEqual(r['outcome'],'succeeded')
        self.assertEqual(r['backend'],'simulation')
        self.assertTrue(r['streams']['stdout']['truncated'])
        self.assertEqual(r['streams']['stderr']['text'],'end')
    def test_failure(self):
        self.assertEqual(self.run_job(Fake(2))['outcome'],'failed')
    def test_timeout(self):
        self.assertEqual(self.run_job(Fake(None))['outcome'],'timeout')
    def test_cancel(self):
        self.assertEqual(self.run_job(Fake(),cancelled=lambda:True)['outcome'],'cancelled')
    def test_cleanup(self):
        with self.assertRaises(RuntimeError): self.run_job(Fake(clean=False))
    def test_persist_failure_stops(self):
        b=Fake()
        def fail(x): raise IOError('storage')
        with self.assertRaises(IOError): self.run_job(b,persist=fail)
        self.assertTrue(b.stopped)
