import hashlib
import json
import unittest
from legacy_evidence import inherit

def fixture(**patch):
    body = dict(version=1, operation="instrument-use", registry="foundry/instrument-use@1",
        ticketId="ticket-1", commit="a"*40, undertaking="fertilization", exitCode=0,
        passed=1, expected=1, verdict="pass", modelTokens=205,
        evidence=dict(verdict="pass", result=dict(outcome="unsupported"),
                      selected=["check_evidence"], persistentWrite=False,
                      scope="synthetic_fixture_only", modelTokens=205))
    body.update(patch)
    seal=hashlib.sha256(json.dumps(body,sort_keys=True,separators=(",",":"),ensure_ascii=False).encode()).hexdigest()
    return json.dumps(dict(body,outputSha256=seal)).encode()

class LegacyTests(unittest.TestCase):
    def test_inherit(self):
        raw=fixture()
        r=inherit(raw)
        self.assertEqual(r["originalBytesSha256"],hashlib.sha256(raw).hexdigest())
        self.assertEqual(r["interpretation"],json.loads(raw))
        self.assertEqual(r["authority"],"none")

    def test_tamper(self):
        with self.assertRaises(ValueError):
            inherit(fixture().replace(b"ticket-1",b"ticket-2"))

    def test_resealed_invalid(self):
        for patch in (dict(passed=True),dict(expected=1.0),dict(verdict="fail"),dict(modelTokens=0),dict(authorized=True),dict(ticketId="../x"),dict(ticketId="a b"),dict(ticketId="x"*101)):
            with self.subTest(patch=patch), self.assertRaises(ValueError):
                inherit(fixture(**patch))

    def test_duplicate(self):
        with self.assertRaises(ValueError):
            inherit(b'{"version":1,'+fixture()[1:])

    def test_failed_experiment(self):
        evidence=json.loads(fixture())["evidence"]
        evidence["persistentWrite"]=True
        r=inherit(fixture(evidence=evidence,passed=0,exitCode=1,verdict="fail"))
        self.assertEqual(r["interpretation"]["verdict"],"fail")

if __name__=="__main__":
    unittest.main()
