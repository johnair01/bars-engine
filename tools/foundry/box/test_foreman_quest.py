import unittest
from execution_evidence import StreamEvidence
from foreman_quest import accept_suite, ARGV

def stream(text):
    s=StreamEvidence(); s.feed(text.encode()); return s.snapshot()
def receipt(log):
    return dict(outcome='succeeded',exitCode=0,streams=dict(stdout=stream(''),stderr=stream(log)))
LOG='test_one (test_example.C.test_one) ... ok\n\n----------------------------------------------------------------------\nRan 1 test in 0.001s\n\nOK\n'
REQ=dict(argv=ARGV,cwd='tools/foundry/box')
class QuestTests(unittest.TestCase):
    def test_accept(self): self.assertTrue(accept_suite(REQ,receipt(LOG),1))
    def test_wrong_count(self): self.assertFalse(accept_suite(REQ,receipt(LOG),2))
    def test_wrong_command(self): self.assertFalse(accept_suite(dict(REQ,argv=['python3','-c','print(1)']),receipt(LOG),1))
    def test_tampered_stream(self):
        r=receipt(LOG); r['streams']['stderr']['text']+='x'
        self.assertFalse(accept_suite(REQ,r,1))
    def test_truncated(self):
        r=receipt(LOG); r['streams']['stderr']['truncated']=True
        self.assertFalse(accept_suite(REQ,r,1))
    def test_skipped(self): self.assertFalse(accept_suite(REQ,receipt(LOG.replace('... ok','... skipped')),1))
    def test_bad_exit(self):
        r=receipt(LOG);r['exitCode']=1
        self.assertFalse(accept_suite(REQ,r,1))
