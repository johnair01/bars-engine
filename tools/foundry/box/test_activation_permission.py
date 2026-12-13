import unittest
from datetime import datetime, timezone
from installer import activation_permission

class ActivationPermissionTests(unittest.TestCase):
    def setUp(self):
        self.now = datetime(2026,12,12,tzinfo=timezone.utc)
        self.request = dict(principal="chatgpt:fixture",target="box-fixture",operation="activate-broker",revision="a"*40)
        self.policy = dict(principal=self.request["principal"],target=self.request["target"],operations=["activate-broker"],expires="2027-01-01T00:00:00+00:00",revoked=False)
        self.release = dict(revision=self.request["revision"],target=self.request["target"],operation=self.request["operation"],reviewer="owner:fixture",qualified=True)
    def check(self):
        return activation_permission(self.request,self.policy,self.release,self.now)
    def test_successive_qualified_revisions(self):
        self.assertEqual(self.check(),self.request)
        self.request["revision"]="b"*40
        with self.assertRaises(PermissionError): self.check()
        self.release["revision"]="b"*40
        self.assertEqual(self.check(),self.request)
    def test_self_approval(self):
        self.release["reviewer"]=self.request["principal"]
        with self.assertRaises(PermissionError): self.check()
    def test_revoked(self):
        self.policy["revoked"]=True
        with self.assertRaises(PermissionError): self.check()
    def test_expired(self):
        self.policy["expires"]="2026-01-01T00:00:00+00:00"
        with self.assertRaises(PermissionError): self.check()
    def test_wrong_target(self):
        self.request["target"]="other"
        with self.assertRaises(PermissionError): self.check()
    def test_unqualified(self):
        self.release["qualified"]=False
        with self.assertRaises(PermissionError): self.check()
    def test_out_of_scope(self):
        self.request["operation"]="rollback-broker"
        with self.assertRaises(PermissionError): self.check()
    def test_request_cannot_supply_grant(self):
        self.request["policy"]=self.policy
        with self.assertRaises(ValueError): self.check()
