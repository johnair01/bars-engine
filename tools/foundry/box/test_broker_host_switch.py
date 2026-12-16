import unittest
from unittest.mock import patch
import broker_host_switch as h

class HostSwitchTests(unittest.TestCase):
    def test_worker_refused(self):
        with patch.object(h.os,"geteuid",return_value=1001),self.assertRaises(PermissionError):
            h.activate({"operation":"activate-broker"})
    def test_adapter_operation_binding(self):
        with self.assertRaises(ValueError): h.activate({"operation":"rollback-broker"})
        with self.assertRaises(ValueError): h.rollback({"operation":"activate-broker"})
    def test_denied_before_service_access(self):
        with patch.object(h.os,"geteuid",return_value=0),patch.object(h,"authorized_lifecycle_request",side_effect=PermissionError),patch.object(h,"systemctl") as service,self.assertRaises(PermissionError):
            h.activate(dict(operation="activate-broker",revision="a"*40,principal="fixture",target="box"))
        service.assert_not_called()
    def test_bad_revision(self):
        with self.assertRaises(ValueError): h.staged("../other")
    def test_already_selected_requires_health(self):
        from pathlib import Path
        p=Path("/opt/bars-execution-"+"a"*40)
        req=dict(operation="activate-broker",revision="a"*40,principal="fixture",target="box")
        with patch.object(h.os,"geteuid",return_value=0),patch.object(h,"authorized_lifecycle_request",return_value=req),patch.object(h,"staged",return_value=p),patch.object(h,"current",return_value=p),patch.object(h,"active",return_value=False),self.assertRaises(RuntimeError):
            h.activate(req)
