import tempfile
import unittest
from pathlib import Path
from runtime_registry import registry, select, recovery_image, PYTHON_IMAGE
from isolation_plan import container_argv

NODE = "docker.io/library/node@sha256:" + "a"*64  # synthetic test fixture only

class RuntimeTests(unittest.TestCase):
    def request(self, runtime):
        return dict(repository="johnair01/bars-engine", commit="b"*40,
                    profile="development", argv=[runtime,"--version"], cwd=".",
                    timeout=30, idempotencyKey="runtime-fixture-001")

    def test_python_default(self):
        self.assertEqual(select("python3", registry()).memory_mib, 512)
        self.assertEqual(select("python3", registry()).image, PYTHON_IMAGE)

    def test_node_disabled(self):
        with self.assertRaises(ValueError):
            select("node", registry())

    def test_invalid_images(self):
        for image in ("node:latest", "docker.io/library/node:22", "other@sha256:"+"a"*64, ""):
            with self.subTest(image=image), self.assertRaises(ValueError):
                registry(image)

    def test_unknown_runtime(self):
        with self.assertRaises(ValueError):
            select("bash", registry(NODE))

    def test_recovery(self):
        self.assertEqual(recovery_image({}), PYTHON_IMAGE)
        self.assertEqual(recovery_image(dict(runtime="node",image=NODE)), NODE)
        self.assertEqual(recovery_image(dict(runtime="python3",image=PYTHON_IMAGE)), PYTHON_IMAGE)
        for record in (dict(runtime="node"),dict(image=NODE),dict(runtime="python3",image=NODE)):
            with self.subTest(record=record), self.assertRaises(ValueError):
                recovery_image(record)

    def test_plans(self):
        with tempfile.TemporaryDirectory() as tmp:
            for runtime,image,mem,entry in (("python3",PYTHON_IMAGE,512,"python3"),("node",NODE,5120,"node")):
                args=container_argv(self.request(runtime),image=image,workspace=str(Path(tmp).resolve()),job_id="a"*32,runtime_config=registry(NODE))
                for flag in ("--network=none","--read-only","--cap-drop=ALL","--security-opt=no-new-privileges","--pull=never",f"--memory={mem}m",f"--memory-swap={mem}m","--entrypoint=/usr/local/bin/"+entry):
                    self.assertIn(flag,args)
                self.assertIn(image,args)
            with self.assertRaises(ValueError):
                container_argv(self.request("node"),image=PYTHON_IMAGE,workspace=str(Path(tmp).resolve()),job_id="a"*32,runtime_config=registry(NODE))
            with self.assertRaises(ValueError):
                container_argv(self.request("node"),image=NODE,workspace=str(Path(tmp).resolve()),job_id="a"*32)
            raw=self.request("node")
            raw["memory_mib"]=99999
            with self.assertRaises(ValueError):
                container_argv(raw,image=NODE,workspace=str(Path(tmp).resolve()),job_id="a"*32,runtime_config=registry(NODE))

if __name__ == "__main__":
    unittest.main()
