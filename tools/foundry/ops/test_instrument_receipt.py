import unittest
from instrument_receipt import execute, seal

COMMIT = "a" * 40

def fixture(name):
    return {"verdict":"pass","result":{"outcome":"unsupported"},
            "selected":["check_evidence"],"persistentWrite":False,
            "scope":"synthetic_fixture_only","modelTokens":205}

class ReceiptTests(unittest.TestCase):
    def test_binding(self):
        r=execute("ticket-1",COMMIT,"fertilization",fixture)
        self.assertEqual((r["ticketId"],r["commit"],r["exitCode"]),("ticket-1",COMMIT,0))
        self.assertEqual(r["passed"],1)
        self.assertEqual(r,seal(r))
    def test_tamper(self):
        r=execute("ticket-1",COMMIT,"fertilization",fixture)
        for key,value in [("ticketId","ticket-2"),("commit","b"*40),("modelTokens",0),("verdict","fail")]:
            changed=dict(r,**{key:value})
            self.assertNotEqual(seal(changed)["outputSha256"],r["outputSha256"])
    def test_invalid_authority(self):
        for ticket,commit,case in [("../x",COMMIT,"fertilization"),("t","bad","fertilization"),("t",COMMIT,"compost")]:
            with self.assertRaises(ValueError):
                execute(ticket,commit,case,lambda _: self.fail("inference must not run"))
    def test_failure(self):
        for key,value in [("verdict","refused"),("persistentWrite",True),("selected",["abstain"]),("scope","production")]:
            r=execute("t",COMMIT,"fertilization",lambda name:dict(fixture(name),**{key:value}))
            self.assertEqual((r["verdict"],r["exitCode"],r["passed"]),("fail",1,0))
if __name__=="__main__":
    unittest.main()
