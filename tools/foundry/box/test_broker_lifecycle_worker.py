import unittest
import hashlib
import json
from unittest.mock import patch
import broker_lifecycle_worker as w

class LifecycleWorkerTests(unittest.TestCase):
    def job(self):
        q=dict(repository="johnair01/bars-engine",commit="a"*40,profile="broker-lifecycle",argv=["stage-broker"],cwd=".",timeout=300,idempotencyKey="request-00000001")
        return dict(id="job",attempts=1,claimedBy="box-lifecycle-001:fixture",basis=dict(request=q,requester="b"*64,fingerprint=hashlib.sha256(json.dumps(q,separators=(",",":")).encode()).hexdigest()))
    def test_bound_oauth_identity(self):
        r=w.request_from_claim(self.job())
        self.assertEqual(r["principal"],"b"*64)
        self.assertEqual(r["target"],"box-001")
    def test_ordinary_worker_refused(self):
        j=self.job();j["claimedBy"]="box-001:fixture"
        with self.assertRaises(PermissionError):w.request_from_claim(j)
    def test_payload_change_refused(self):
        j=self.job();j["basis"]["request"]["commit"]="c"*40
        with self.assertRaises(PermissionError):w.request_from_claim(j)
    def test_arbitrary_operation_refused(self):
        j=self.job();j["basis"]["request"]["argv"]=["sh"]
        with self.assertRaises(PermissionError):w.request_from_claim(j)
    def test_unprivileged_refused(self):
        with patch.object(w.os,"geteuid",return_value=1000),self.assertRaises(PermissionError):w.run_once(None)
