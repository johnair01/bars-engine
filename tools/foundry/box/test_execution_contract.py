import unittest
from execution_contract import validate, fingerprint

def request():
    return dict(repository="johnair01/bars-engine", commit="a"*40, profile="development", argv=["python3","-B","-m","unittest"], cwd="tools/foundry/ops", timeout=60, idempotencyKey="test-request-0001")

class ContractTests(unittest.TestCase):
    def test_valid(self):
        self.assertEqual(validate(request()), request())
    def test_reject_invalid(self):
        for key, value in [("repository","other/repo"),("commit","main"),("profile","root"),("argv",["sh","-c","echo hi"]),("argv",["python3","a\x00b"]),("cwd","../etc"),("cwd","/etc"),("cwd","a//b"),("timeout",True),("timeout",301),("idempotencyKey","x")]:
            with self.subTest(key=key,value=value), self.assertRaises(ValueError):
                validate(dict(request(), **{key:value}))
    def test_unknown_fields(self):
        with self.assertRaises(ValueError):
            validate(dict(request(), network=True))
    def test_fingerprint(self):
        r=request()
        self.assertEqual(fingerprint(r),fingerprint(dict(reversed(list(r.items())))))
        self.assertNotEqual(fingerprint(r),fingerprint(dict(r,timeout=61)))
    def test_copy(self):
        r=request()
        v=validate(r)
        r["argv"].append("changed")
        self.assertNotEqual(r,v)

if __name__ == "__main__":
    unittest.main()
