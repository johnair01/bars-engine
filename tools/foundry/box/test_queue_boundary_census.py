import pathlib
import subprocess
import tempfile
import unittest
from queue_boundary_census import census

class CensusTest(unittest.TestCase):
    def test_tracked_references_and_changed_digest(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            subprocess.run(["git", "init", "-q", tmp], check=True)
            a = root / "a.ts"
            a.write_text("db.workTicket.findMany({})\n")
            (root / "b.sql").write_text('SELECT * FROM "work_tickets";\n')
            (root / "c.ts").write_text("unrelated\n")
            subprocess.run(["git", "-C", tmp, "add", "."], check=True)
            (root / "untracked.ts").write_text("db.workTicket")
            first = census(root)
            self.assertEqual([x["path"] for x in first], ["a.ts", "b.sql"])
            a.write_text("db.workTicket.deleteMany({})\n")
            self.assertNotEqual(first[0]["sha256"], census(root)[0]["sha256"])

if __name__ == "__main__":
    unittest.main()
