import tempfile
import unittest
from unittest.mock import patch
from types import SimpleNamespace
from broker_journal import Journal
from broker_startup import startup_cleanup

class StartupTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.journal=Journal(self.tmp.name)
        self.name="bars-"+"a"*32
        self.calls=[]
        self.names=set()
    def run_command(self,argv,**kwargs):
        args=argv[1:]
        self.calls.append(args)
        if args[0]=="rm":
            self.names.remove(args[-1])
        return SimpleNamespace(stdout=("\n".join(sorted(self.names))).encode())
    def cleanup(self):
        with patch("broker_startup.os.geteuid",return_value=1003):
            return startup_cleanup(self.journal,run=self.run_command)
    def test_empty(self):
        self.assertEqual(self.cleanup(),set())
    def test_unknown(self):
        self.names.add(self.name)
        with self.assertRaisesRegex(RuntimeError,"unknown"):
            self.cleanup()
        self.assertFalse(any(a[0]=="rm" for a in self.calls))
    def test_known(self):
        self.names.add(self.name)
        self.journal.save("job-1",dict(container=self.name,claim=dict(id="job-1"),state="launching"))
        self.assertEqual(self.cleanup(),{self.name})
        self.assertFalse(self.names)
        self.assertEqual(self.journal.unresolved()[0][1]["state"],"launching")
    def test_bad_identity(self):
        self.journal.save("job-1",dict(container=self.name,claim=dict(id="other")))
        with self.assertRaisesRegex(RuntimeError,"identity"):
            self.cleanup()
