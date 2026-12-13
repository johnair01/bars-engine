import unittest
from unittest.mock import patch, Mock
from datetime import datetime, timezone, timedelta
from pathlib import Path
import tempfile
import os
import json
import installer as i

class ActivationIntegrationTests(unittest.TestCase):
    def setUp(self):
        self.rev="a"*40
        self.args=dict(principal="chatgpt:fixture",target="box",revision=self.rev)
        self.policy=dict(principal="chatgpt:fixture",target="box",operations=["stage-broker"],expires=(datetime.now(timezone.utc)+timedelta(days=1)).isoformat(),revoked=False)
        self.release=dict(revision=self.rev,target="box",operation="stage-broker",reviewer="owner",qualified=True)
    def test_reads_fixed_authority_files(self):
        with patch.object(i,"_trusted_json",side_effect=[self.policy,self.release]) as read:
            self.assertEqual(i.authorized_lifecycle_request(**self.args,operation="stage-broker")["revision"],self.rev)
            self.assertEqual([c.args[1] for c in read.call_args_list],["permission.json","stage-broker-"+self.rev+".json"])
    def test_unapproved_revision_stops(self):
        self.release["revision"]="b"*40
        with patch.object(i,"_trusted_json",side_effect=[self.policy,self.release]), self.assertRaises(PermissionError):
            i.authorized_lifecycle_request(**self.args,operation="stage-broker")
    def test_no_privileged_stage_from_worker(self):
        with patch.object(i.os,"geteuid",return_value=1001),patch.object(i,"authorized_lifecycle_request") as authorize,self.assertRaises(PermissionError):
            i.stage_authorized_broker(**self.args,installed_stage_script="/usr/local/lib/bars-execution/stage-broker.sh")
        authorize.assert_not_called()
    def test_denial_prevents_stage(self):
        with patch.object(i.os,"geteuid",return_value=0),patch.object(i,"authorized_lifecycle_request",side_effect=PermissionError),patch.object(i.subprocess,"run") as run,self.assertRaises(PermissionError):
            i.stage_authorized_broker(**self.args,installed_stage_script="/usr/local/lib/bars-execution/stage-broker.sh")
        run.assert_not_called()
    def test_fixed_path_required(self):
        with patch.object(i.os,"geteuid",return_value=0),patch.object(i,"authorized_lifecycle_request",return_value=self.args),patch.object(i.subprocess,"run") as run,self.assertRaises(PermissionError):
            i.stage_authorized_broker(**self.args,installed_stage_script="/tmp/other.sh")
        run.assert_not_called()
    def test_authority_directory_must_be_absolute(self):
        with self.assertRaises(PermissionError): i._trusted_json(Path("relative"),"permission.json")
    def test_traversal_refused(self):
        with self.assertRaises(ValueError): i._trusted_json(Path("/etc"),"../permission.json")
    def test_writable_ancestor_refused(self):
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(PermissionError): i._trusted_json(Path(d),"permission.json",owner=os.getuid())
