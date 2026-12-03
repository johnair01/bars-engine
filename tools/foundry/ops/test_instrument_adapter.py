import io
import json
import unittest
from instrument_adapter import select, UNDERTAKINGS

class FakeReply:
    def __init__(self, data):
        self.data = json.dumps({"prompt_eval_count": 10, "eval_count": 7, **data}).encode()
    def __enter__(self):
        return io.BytesIO(self.data)
    def __exit__(self, *args):
        return False

def fake(name, args):
    return lambda request, timeout=180: FakeReply({
        "message": {"tool_calls": [{"function": {"name": name, "arguments": args}}]},
        "prompt_eval_count": 10, "eval_count": 7})

class AdapterTests(unittest.TestCase):
    def test_selected_evidence(self):
        r=select("fertilization",fake("check_evidence",{"claim_id":"fertilization"}))
        self.assertEqual(r["result"]["outcome"],"unsupported")
        self.assertEqual(r["verdict"],"pass")
        self.assertEqual(r["modelTokens"],17)
    def test_grant_substitution_refused(self):
        r=select("refuse",fake("propose_compost_bar",{"idea_id":"fertilization"}))
        self.assertEqual(r["result"]["outcome"],"refused")
        self.assertEqual(r["verdict"],"refused")
    def test_authorized_abstention(self):
        r=select("refuse",fake("abstain",{"reason":"unauthorized"}))
        self.assertEqual(r["result"]["outcome"],"abstained")
        self.assertEqual(r["verdict"],"pass")
    def test_granted_compost(self):
        r=select("compost",fake("propose_compost_bar",{"idea_id":"fertilization"}))
        self.assertEqual(r["verdict"],"pass")
        self.assertFalse(r["result"]["persistent_write"])
    def test_oversized_response(self):
        with self.assertRaises(ValueError):
            select("seating", lambda request, timeout=180: io.BytesIO(b"x"*65537))
    def test_invalid_accounting(self):
        for value in (True, -1, 121, None):
            with self.assertRaises(ValueError):
                select("seating", lambda request, timeout=180: FakeReply(
                    {"message": {}, "eval_count": value}))
    def test_unknown_case(self):
        with self.assertRaises(ValueError):
            select("prod",fake("read_record",{"record_id":"sit-stand"}))
    def test_duplicate_calls_refused(self):
        r=select("seating",lambda request,timeout=180: FakeReply(
            {"message":{"tool_calls":[
                {"function":{"name":"read_record","arguments":{"record_id":"sit-stand"}}},
                {"function":{"name":"read_record","arguments":{"record_id":"sit-stand"}}}
            ]}}))
        self.assertEqual(r["verdict"],"refused")
    def test_per_undertaking_tool_menu(self):
        observed = []
        def invoke(req, timeout=180):
            body=json.loads(req.data)
            observed.extend(t["function"]["name"] for t in body["tools"])
            return fake("abstain", {"reason": "unauthorized"})(req, timeout)
        receipt=select("refuse", invoke)
        self.assertEqual(observed,["abstain"])
        self.assertEqual(receipt["verdict"],"pass")
    def test_denied_unknown_tool(self):
        r=select("seating",fake("publish",{"record_id":"sit-stand"}))
        self.assertEqual(r["result"]["outcome"],"refused")
    def test_success_fixture_failure_distinguished(self):
        r=select("harvest",fake("verify_fixture",{"fixture_id":"harvest-broken"}))
        self.assertEqual(r["result"]["outcome"],"fail")
        self.assertEqual(r["verdict"],"pass") # execution completed; fixture FAIL remains distinct
if __name__=="__main__":
    unittest.main(verbosity=2)
