"""Each greybox tool's minimal input (fixtures/greybox-minimal-inputs.json, built from the MCP schema's required fields only)
is accepted by the real instrument. Also used by src/lib/mcp/__tests__/foundry-schema.test.ts.
Run:  python3 tools/foundry/instruments/test_schema_inputs.py"""
import json, sys, unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import serve  # noqa: E402

FIXTURE = json.loads((HERE / "fixtures" / "greybox-minimal-inputs.json").read_text())


class MinimalInputs(unittest.TestCase):
    def test_each_tool_accepts_its_minimal_input(self):
        self.assertEqual(sorted(FIXTURE), sorted(serve.TOOLS))
        for name, body in FIXTURE.items():
            with self.subTest(tool=name):
                code, out = serve.run_limited(serve.TOOLS[name], body)
                self.assertEqual(code, 200, out)

    def test_audit_without_solid_kind_is_refused(self):
        m = json.loads(json.dumps(FIXTURE["greybox_audit"]))
        m["map"]["solids"].append({"id": "x"})
        code, out = serve.run_limited(serve.TOOLS["greybox_audit"], m)
        self.assertEqual(code, 422)
        self.assertIn("kind", out["error"])


if __name__ == "__main__":
    unittest.main()
