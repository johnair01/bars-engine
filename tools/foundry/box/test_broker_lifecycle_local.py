import unittest
from unittest.mock import patch
import broker_lifecycle_local as local

class LocalCompositionTests(unittest.TestCase):
    def test_admission_only(self):
        with self.assertRaises(ValueError): local.admit({"admissionId":"a"*16,"principal":"self"})
    def test_admission_path_binding(self):
        key="a"*16
        req={"idempotencyKey":key,"principal":"fixture"}
        with patch.object(local,"_trusted_json",return_value=req) as read:
            self.assertEqual(local.admit({"admissionId":key}),req)
            read.assert_called_once_with(local.ADMISSIONS,key+".json")
    def test_mismatch(self):
        with patch.object(local,"_trusted_json",return_value={"idempotencyKey":"b"*16}),self.assertRaises(PermissionError):
            local.admit({"admissionId":"a"*16})
    def test_unprivileged_refusal(self):
        with patch.object(local.os,"geteuid",return_value=1001),patch.object(local,"Lifecycle") as life,self.assertRaises(PermissionError):
            local.execute("a"*16)
        life.assert_not_called()
    def test_composes_actual_adapters(self):
        with patch.object(local.os,"geteuid",return_value=0),patch.object(local,"Lifecycle") as life:
            local.execute("a"*16)
            life.assert_called_once_with(local.JOURNAL,local.admit,local.stage,local.activate,local.rollback)
            life.return_value.execute.assert_called_once_with({"admissionId":"a"*16})
    def test_stage_evidence_bound(self):
        req=dict(principal="fixture",target="box",revision="a"*40,operation="stage-broker")
        with patch.object(local,"stage_authorized_broker",return_value=dict(req,staged=True,activated=False)) as stage,patch.object(local,"staged") as verify:
            self.assertTrue(local.stage(req)["verified"])
            verify.assert_called_once_with(req["revision"])
