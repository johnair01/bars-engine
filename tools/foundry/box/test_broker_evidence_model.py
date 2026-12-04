import json
import unittest
from execution_evidence import StreamEvidence, seal_receipt
from broker_receipt import bind_receipt
from broker_evidence_model import inherit_broker

def fixture(**patch):
    stream=StreamEvidence(4)
    stream.feed(b"hello")
    body=dict(backend="podman",outcome="succeeded",exitCode=0,cleanupConfirmed=True,
              streams=dict(stdout=stream.snapshot(),stderr=StreamEvidence().snapshot()))
    body.update(patch)
    return bind_receipt(seal_receipt(body),job_id="job-1",claimant="box:1",attempt=1,
        commit="a"*40,fingerprint="b"*64,image="docker.io/library/python@sha256:"+"c"*64)

def raw(obj):
    return json.dumps(obj).encode()

class BrokerEvidenceTests(unittest.TestCase):
    def test_original_producer(self):
        r=fixture()
        self.assertEqual(inherit_broker(raw(r))["interpretation"],r)
        self.assertEqual(inherit_broker(raw(r))["authority"],"none")

    def test_recovery(self):
        r=fixture(outcome="infrastructure_error",exitCode=None,streams=None,
                  recovery=dict(reason="broker interrupted",logsAvailable=False))
        self.assertEqual(inherit_broker(raw(r))["interpretation"],r)

    def test_outcomes(self):
        for outcome,code in (("failed",7),("timeout",None),("cancelled",None),("infrastructure_error",None)):
            r=fixture(outcome=outcome,exitCode=code)
            self.assertEqual(inherit_broker(raw(r))["interpretation"],r)

    def test_tamper(self):
        r=fixture()
        r["claimant"]="other"
        with self.assertRaises(ValueError):
            inherit_broker(raw(r))

    def test_outer_reseal(self):
        r=fixture()
        del r["receiptSha256"]
        r["exitCode"]=7
        with self.assertRaises(ValueError):
            inherit_broker(raw(seal_receipt(r)))

    def test_both_seals_semantically_invalid(self):
        for patch in (dict(exitCode=7),dict(streams=None),dict(outcome="failed",exitCode=0)):
            with self.subTest(patch=patch),self.assertRaises(ValueError):
                inherit_broker(raw(fixture(**patch)))

    def test_stream_counts(self):
        r=fixture()
        streams=r["streams"]
        streams["stdout"]["capturedBytes"]=6
        with self.assertRaises(ValueError):
            inherit_broker(raw(fixture(streams=streams)))

if __name__=="__main__":
    unittest.main()
