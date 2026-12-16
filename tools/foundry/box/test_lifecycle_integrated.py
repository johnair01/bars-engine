import hashlib
import json
import tempfile
import unittest
from unittest.mock import Mock, patch
import broker_lifecycle_worker as w

class IntegratedLifecycleExercise(unittest.TestCase):
    def job(self,operation,key,revision="a"*40):
        q=dict(repository="johnair01/bars-engine",commit=revision,profile="broker-lifecycle",argv=[operation],cwd=".",timeout=300,idempotencyKey=key)
        return dict(id=key,attempts=1,claimedBy="box-lifecycle-001:fixture",basis=dict(request=q,requester="b"*64,fingerprint=hashlib.sha256(json.dumps(q,separators=(",",":")).encode()).hexdigest()))
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.transport=Mock()
        self.transport.heartbeat.return_value=True
        self.transport.complete.return_value=True
        self.permission=patch("broker_lifecycle.authorized_lifecycle_request",side_effect=lambda **x:x).start()
        self.addCleanup(patch.stopall)
        self.root=patch.object(w.os,"geteuid",return_value=0).start()
        self.adapters={}
        for name in ("stage","activate","rollback"):
            self.adapters[name]=patch.object(w,name,side_effect=lambda x:dict(x,verified=True)).start()
    def run_job(self,job):
        self.transport.claim.return_value=job
        return w.run_once(self.transport,self.tmp.name)
    def test_full_claim_receipt_and_replay(self):
        for op in ("stage-broker","activate-broker","rollback-broker"):
            job=self.job(op,"fixture-"+op)
            r=self.run_job(job)
            self.assertEqual(r["operation"],op)
            self.assertEqual(r["requestFingerprint"],job["basis"]["fingerprint"])
            self.assertEqual(r["jobId"],job["id"])
            digest=r.pop("receiptSha256")
            self.assertEqual(digest,hashlib.sha256(json.dumps(r,sort_keys=True,separators=(",",":"),ensure_ascii=True,allow_nan=False).encode()).hexdigest())
            self.assertEqual(self.run_job(job)["receiptSha256"],digest)
        for a in self.adapters.values(): a.assert_called_once()
        self.assertEqual(self.transport.complete.call_count,6)
    def test_delivery_failure_preserves_receipt(self):
        job=self.job("stage-broker","fixture-delivery-001")
        self.transport.complete.return_value=False
        with self.assertRaises(RuntimeError): self.run_job(job)
        self.transport.complete.return_value=True
        self.assertEqual(self.run_job(job)["outcome"],"succeeded")
        self.adapters["stage"].assert_called_once()
    def test_heartbeat_denial_prevents_mutation(self):
        self.transport.heartbeat.return_value=False
        with self.assertRaises(RuntimeError): self.run_job(self.job("activate-broker","fixture-heartbeat-001"))
        self.adapters["activate"].assert_not_called()
        self.transport.complete.assert_not_called()
    def test_revocation_blocks_operation(self):
        self.permission.side_effect=PermissionError
        with self.assertRaises(PermissionError): self.run_job(self.job("rollback-broker","fixture-revoked-001"))
        self.adapters["rollback"].assert_not_called()
        self.transport.complete.assert_not_called()
