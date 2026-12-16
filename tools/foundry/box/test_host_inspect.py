import json
import unittest
from unittest.mock import patch
from types import SimpleNamespace
from execution_contract import validate
from host_inspect import execute_host_inspection,unit_status,UNITS

R=dict(repository="johnair01/bars-engine",commit="a"*40,profile="host-inspect",
       argv=["host-inspect-v1"],cwd=".",timeout=20,idempotencyKey="host-proof-000001")
C=dict(id="job",claimant="box-001:test",attempt=1)

class HostInspectTests(unittest.TestCase):
    def test_only_fixed_recipe(self):
        for diff in (dict(argv=["sh","-c","id"]),dict(argv=["host-inspect-v1","x"]),
                     dict(cwd="tools"),dict(timeout=21),dict(profile="development")):
            with self.assertRaises(ValueError): validate(dict(R,**diff))
    def test_root_refused(self):
        with patch("host_inspect.os.geteuid",return_value=0),self.assertRaises(ValueError):
            execute_host_inspection(R,C,"b"*64,lambda:False)
    def test_unit_allowlist_and_safe_properties(self):
        with self.assertRaises(ValueError): unit_status("arbitrary.service",1)
        with patch("host_inspect.subprocess.run",return_value=SimpleNamespace(
            stdout=b"LoadState=loaded\nActiveState=active\nSubState=running\nEnvironment=SECRET\n",returncode=0)) as run:
            self.assertEqual(unit_status(UNITS[0],1)["properties"],
                             dict(LoadState="loaded",ActiveState="active",SubState="running"))
            self.assertEqual(run.call_args.args[0][0],"/usr/bin/systemctl")
            self.assertNotIn("shell",run.call_args.kwargs)
    def test_receipt_and_cancel(self):
        with patch("host_inspect.os.geteuid",return_value=123),patch("host_inspect.unit_status",return_value={"status":"ok"}):
            r=execute_host_inspection(R,C,"b"*64,lambda:False)
            self.assertEqual(r["backend"],"host-readonly")
            self.assertEqual(r["recipeRevision"],R["commit"])
            self.assertEqual(r["exitCode"],0)
            self.assertEqual(set(json.loads(r["streams"]["stdout"]["text"])["units"]),set(UNITS))
            self.assertEqual(execute_host_inspection(R,C,"b"*64,lambda:True)["outcome"],"cancelled")
    def test_failed_unit_not_pass(self):
        with patch("host_inspect.os.geteuid",return_value=123),patch("host_inspect.unit_status",return_value={"status":"unavailable"}):
            self.assertEqual(execute_host_inspection(R,C,"b"*64,lambda:False)["outcome"],"failed")
