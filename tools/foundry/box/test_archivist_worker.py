"""python3 -m unittest tools/foundry/box/test_archivist_worker.py   (offline: fake queue, fake git, fake node)"""
import json, os, subprocess, sys, unittest

sys.path.insert(0, os.path.dirname(__file__))
import archivist_worker as w  # noqa: E402

COMMIT = "a" * 40


class Queue:
    def __init__(self, tickets, brief):
        self.tickets, self.brief, self.moves = tickets, brief, []

    def __call__(self, method, path, body=None):
        if path.startswith("/api/work/tickets"):
            return {"tickets": self.tickets}
        if path.startswith("/api/work/claim"):
            tid = path.split("id=")[1]
            self.moves.append(("claim", tid, body["by"]))
            return {"ticket": {"id": tid, "brief": self.brief}}
        self.moves.append((path.rsplit("/", 1)[1], path.split("/")[3], body))
        return {}


def runner(head=COMMIT, dirty="", code=0, receipt=None):
    def run(args, **kw):
        if args[-2:] == ["rev-parse", "HEAD"]:
            return subprocess.CompletedProcess(args, 0, head + "\n", "")
        if "status" in args:
            return subprocess.CompletedProcess(args, 0, dirty, "")
        assert args[:2] == w.ENTRY and kw["input"].startswith("Find"), args
        assert "AI_GATEWAY_KEY" not in kw["env"]
        out = json.dumps(receipt if receipt is not None else {"operation": "archivist-001", "verdict": "selected"})
        return subprocess.CompletedProcess(args, code, out + "\n", "")
    return run


BRIEF = "foundry-op:archivist-001\nFind existing research that would help Calrunian inhabitants rest on a bench"
T = {"id": "t1", "title": w.TITLE}


class Worker(unittest.TestCase):
    def setUp(self):
        os.environ["COUNCIL_MENU_TOKEN"] = "dummy"
        os.environ["FOUNDRY_ARCHIVIST_COMMIT"] = COMMIT

    def test_other_titles_are_never_claimed(self):
        q = Queue([{"id": "r", "title": "Foundry operation: routing-001"}, {"id": "x", "title": "Report the deck"}], BRIEF)
        self.assertEqual(w.run_once(api=q, run=runner()), "idle")
        self.assertEqual(q.moves, [])

    def test_a_brief_without_the_operation_line_is_held(self):
        q = Queue([T], "Find something\nrm -rf /")
        self.assertEqual(w.run_once(api=q, run=runner()), "refused")
        self.assertEqual(q.moves[-1][0], "release")
        self.assertTrue(q.moves[-1][2]["hold"])

    def test_a_checkout_off_the_approved_commit_is_held(self):
        q = Queue([T], BRIEF)
        self.assertEqual(w.run_once(api=q, run=runner(head="b" * 40)), "held")
        self.assertIn("approved commit", q.moves[-1][2]["result"])

    def test_a_dirty_checkout_is_held(self):
        q = Queue([T], BRIEF)
        self.assertEqual(w.run_once(api=q, run=runner(dirty="?? x\n")), "held")

    def test_selected_and_abstained_are_done_with_the_receipt(self):
        for code in (0, 5):
            q = Queue([T], BRIEF)
            self.assertEqual(w.run_once(api=q, run=runner(code=code)), "done")
            self.assertEqual(q.moves[0], ("claim", "t1", w.BY))
            self.assertEqual(q.moves[-1][0], "done")
            self.assertEqual(json.loads(q.moves[-1][2]["result"])["operation"], "archivist-001")

    def test_a_refusal_is_failed(self):
        q = Queue([T], BRIEF)
        self.assertEqual(w.run_once(api=q, run=runner(code=2, receipt={"verdict": "refused"})), "failed")
        self.assertEqual(q.moves[-1][0], "failed")

    def test_undertaking_bounds(self):
        self.assertIsNone(w.undertaking_of("foundry-op:archivist-001\n"))
        self.assertIsNone(w.undertaking_of("foundry-op:archivist-001\n" + "x" * 501))
        self.assertEqual(w.undertaking_of(BRIEF), BRIEF.split("\n", 1)[1])


if __name__ == "__main__":
    unittest.main()
