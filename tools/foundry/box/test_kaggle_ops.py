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

    def test_output_timeout_is_scoped(self):
        calls = []
        def run(argv, timeout):
            calls.append(timeout)
            return 0, '{"ok":true}'
        req = {"op":"run","timeout":130,"steps":[{"primitive":"kaggle.output","args":{"recipe":d.KAGGLE_RECIPE}}]}
        self.assertTrue(d.handle(json.dumps(req).encode(),run=run,euid=1001)["ok"])
        self.assertGreater(calls[0],120)
        req["steps"] = [{"primitive":"kaggle.quota","args":{}}]
        self.assertFalse(d.handle(json.dumps(req).encode(),run=run,euid=1001)["ok"])

    def test_output_without_stage_metadata(self):
        with patch.object(k.Path,"mkdir"), patch.object(k.subprocess,"run") as run:
            run.return_value.returncode=0
            self.assertTrue(k.invoke(["output",k.RECIPE])["ok"])
            self.assertIn(k.OUTPUT_KERNEL,run.call_args.args[0])
            self.assertEqual(run.call_args.kwargs["timeout"],120)

    def test_helper_quota_argv(self):
        with patch.object(k.subprocess,"run") as run:
            run.return_value.returncode=0
            run.return_value.stdout="GPU remaining 30\n"
            self.assertTrue(k.invoke(["quota"])["ok"])
            self.assertEqual(run.call_args.args[0],[k.CLI,"quota"])

if __name__=="__main__":
    unittest.main()
