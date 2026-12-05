import json
import unittest
from pydantic import ValidationError
from ontology_kernel import ArtifactRef, InstrumentRef, AssertionResult, QualificationReceipt, Finding

H = "a"*64
class KernelTests(unittest.TestCase):
    def artifact(self):
        return dict(sha256=H, bytes=123, mediaType="application/json", sourceId="fixture")

    def receipt(self):
        return dict(experimentId="fixture", executionReceiptSha256=H,
                    assertions=(AssertionResult(id="a", passed=True),),
                    verdict="pass", modelTokens=0)

    def test_artifact(self):
        a=ArtifactRef(**self.artifact())
        self.assertEqual(ArtifactRef.model_validate_json(a.model_dump_json()),a)
        for patch in (dict(bytes="123"),dict(bytes=True),dict(bytes=-1),dict(sha256="bad"),dict(root=True),dict(version=2),dict(version=True),dict(version=1.0),dict(version="1")):
            with self.subTest(patch=patch), self.assertRaises(ValidationError):
                ArtifactRef(**(self.artifact() | patch))

    def test_receipt(self):
        r=QualificationReceipt(**self.receipt())
        self.assertEqual(QualificationReceipt.model_validate_json(r.model_dump_json()),r)
        for patch in (dict(verdict="fail"),dict(assertions=()),dict(assertions=r.assertions*2),dict(modelTokens=-1),dict(authorized=True)):
            with self.subTest(patch=patch), self.assertRaises(ValidationError):
                QualificationReceipt(**(self.receipt() | patch))

    def test_negative_finding_after_pass(self):
        r=QualificationReceipt(**self.receipt())
        f=Finding(qualificationReceiptSha256=H, conclusion="No candidate advanced", disposition="unsupported", evidence=(H,))
        self.assertEqual(r.verdict,"pass")
        self.assertEqual(f.disposition,"unsupported")

    def test_schema(self):
        for model in (ArtifactRef, InstrumentRef, AssertionResult, QualificationReceipt, Finding):
            schema=model.model_json_schema()
            self.assertFalse(schema["additionalProperties"])
            self.assertEqual(json.dumps(schema,sort_keys=True),json.dumps(model.model_json_schema(),sort_keys=True))

if __name__ == "__main__":
    unittest.main()
