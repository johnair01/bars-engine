import json
import unittest
from unittest.mock import patch
import ops_dispatch as d
import kaggle_ops as k

class KaggleOps(unittest.TestCase):
    def ask(self, primitive, args, output='{"ok":true}'):
        calls=[]
        def run(argv, timeout):
            calls.append(argv)
            return 0, output
        result=d.handle(json.dumps({"op":"run","steps":[{"primitive":primitive,"args":args}]}).encode(),run=run,euid=1001)
        return result,calls

    def test_quota(self):
        r,c=self.ask("kaggle.quota",{})
        self.assertTrue(r["ok"])
        self.assertEqual(c[0],["/usr/bin/sudo","-n","-u","bars-kaggle",d.KAGGLE_HELPER,"quota"])

    def test_fixed_recipe(self):
        for op in ("submit","status","output"):
            r,c=self.ask("kaggle."+op,{"recipe":d.KAGGLE_RECIPE})
            self.assertTrue(r["ok"])
            self.assertEqual(c[0][-2:],[op,d.KAGGLE_RECIPE])

    def test_reject_other_recipe(self):
        r,c=self.ask("kaggle.submit",{"recipe":"../evil"})
        self.assertFalse(r["ok"])
        self.assertEqual(c,[])

    def test_chunks(self):
        r,c=self.ask("kaggle.chunk",{"recipe":d.KAGGLE_RECIPE,"file":"hoe.fused.json","offset":24000})
        self.assertTrue(r["ok"])
        self.assertEqual(c[0][-2:],["hoe.fused.json","24000"])

    def test_reject_invalid_chunks(self):
        for name,offset in [("../credentials",0),("extraction-receipt.json",-1),("extraction-receipt.json",True)]:
            r,c=self.ask("kaggle.chunk",{"recipe":d.KAGGLE_RECIPE,"file":name,"offset":offset})
            self.assertFalse(r["ok"])
            self.assertEqual(c,[])

    def test_invalid_helper_output(self):
        r,c=self.ask("kaggle.quota",{},"not JSON")
        self.assertFalse(r["ok"])

    def test_helper_rejects_unknown_recipe(self):
        with self.assertRaises(ValueError):
            k.invoke(["submit","other"])

    def test_output_target(self):
        self.assertEqual(k.OUTPUT_KERNEL, "wendellbritt/calrunia-hoe-extraction-001/2")
        self.assertEqual(set(d.KAGGLE_FILES), k.FILES)

    def test_helper_quota_argv(self):
        with patch.object(k.subprocess,"run") as run:
            run.return_value.returncode=0
            run.return_value.stdout="GPU remaining 30\n"
            self.assertTrue(k.invoke(["quota"])["ok"])
            self.assertEqual(run.call_args.args[0],[k.CLI,"quota"])

if __name__=="__main__":
    unittest.main()
