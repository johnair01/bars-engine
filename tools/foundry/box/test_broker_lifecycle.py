import tempfile
import unittest
from unittest.mock import Mock, patch
from broker_lifecycle import Lifecycle

class LifecycleTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.req=dict(principal="fixture",target="box",operation="stage-broker",revision="a"*40,idempotencyKey="first")
        self.auth=Mock(side_effect=lambda x:dict(x))
        self.stage=Mock(side_effect=lambda x:dict(operation=x["operation"],revision=x["revision"],verified=True))
        self.activate=Mock(side_effect=self.stage.side_effect)
        self.rollback=Mock(side_effect=self.stage.side_effect)
        self.life=Lifecycle(self.tmp.name,self.auth,self.stage,self.activate,self.rollback)
        self.permission=patch("broker_lifecycle.authorized_lifecycle_request",side_effect=lambda **x:x).start()
        self.addCleanup(patch.stopall)
    def test_successive_operations_and_replay(self):
        one=self.life.execute(self.req)
        self.assertEqual(self.life.execute(self.req),one)
        self.stage.assert_called_once()
        for operation in ("activate-broker","rollback-broker"):
            req=dict(self.req,operation=operation,idempotencyKey=operation)
            self.assertEqual(self.life.execute(req)["evidence"]["operation"],operation)
        self.activate.assert_called_once()
        self.rollback.assert_called_once()
    def test_changed_payload_conflict(self):
        self.life.execute(self.req)
        with self.assertRaises(ValueError): self.life.execute(dict(self.req,revision="b"*40))
        self.stage.assert_called_once()
    def test_denied_no_mutation(self):
        self.permission.side_effect=PermissionError
        with self.assertRaises(PermissionError): self.life.execute(self.req)
        self.stage.assert_not_called()
    def test_authentication_failure(self):
        self.auth.side_effect=PermissionError
        with self.assertRaises(PermissionError): self.life.execute(self.req)
        self.stage.assert_not_called()
    def test_interruption_blocks_replay_and_next_operation(self):
        self.stage.side_effect=RuntimeError
        with self.assertRaises(RuntimeError): self.life.execute(self.req)
        with self.assertRaises(RuntimeError): self.life.execute(self.req)
        with self.assertRaises(RuntimeError): self.life.execute(dict(self.req,idempotencyKey="second"))
        self.stage.assert_called_once()
    def test_wrong_receipt_quarantines(self):
        self.stage.side_effect=None
        self.stage.return_value=dict(verified=True,revision="b"*40,operation="stage-broker")
        with self.assertRaises(RuntimeError): self.life.execute(self.req)
        with self.assertRaises(RuntimeError): self.life.execute(self.req)
        self.stage.assert_called_once()
    def test_revoked_replay_denied(self):
        self.life.execute(self.req)
        self.permission.side_effect=PermissionError
        with self.assertRaises(PermissionError): self.life.execute(self.req)
        self.stage.assert_called_once()
