import json
import unittest

import ops_dispatch as d

SHOW_OK = "LoadState=loaded\nActiveState=failed\nSubState=failed\nResult=exit-code\nExecMainStatus=1\nNRestarts=14\n"


class Runner:
    def __init__(self, answers):
        self.answers, self.calls = answers, []

    def __call__(self, argv, timeout):
        self.calls.append(argv)
        for key, value in self.answers.items():
            if key in argv:
                return value
        return 1, ""


def ask(req, run=None, euid=1001):
    raw = req if isinstance(req, bytes) else json.dumps(req).encode()
    return d.handle(raw, run=run or Runner({}), euid=euid)


class OpsDispatch(unittest.TestCase):
    def test_catalog_lists_kinds(self):
        a = ask({"op": "catalog"})
        self.assertTrue(a["ok"])
        self.assertEqual(a["catalog"]["primitives"]["unit.show"], "read")
        self.assertEqual(a["catalog"]["primitives"]["unit.restart"], "change")

    def test_broker_status_recipe(self):
        run = Runner({"show": (0, SHOW_OK),
                      "/usr/bin/journalctl": (0, "Traceback\nTimeoutError: The read operation timed out\n"),
                      "/usr/bin/find": (0, "/home/bars-exec/gateway/journal/a.json\n")})
        a = ask({"op": "run", "steps": [
            {"primitive": "unit.show", "args": {"unit": "bars-execution-broker.service"}},
            {"primitive": "unit.failure_class", "args": {"unit": "bars-execution-broker.service"}},
            {"primitive": "dir.count", "args": {"dir": "broker-journal"}}]}, run)
        self.assertTrue(a["ok"])
        self.assertEqual(a["steps"][0]["result"]["properties"]["NRestarts"], "14")
        self.assertEqual(a["steps"][1]["result"]["class"], "transport-timeout")
        self.assertEqual(a["steps"][2]["result"]["count"], 1)
        self.assertNotIn("Traceback", json.dumps(a))

    def test_start_limit_wins_over_timeout(self):
        run = Runner({"/usr/bin/journalctl": (0, "TimeoutError\nStart request repeated too quickly.\n")})
        a = ask({"op": "run", "steps": [{"primitive": "unit.failure_class",
                                          "args": {"unit": "bars-execution-broker.service"}}]}, run)
        self.assertEqual(a["steps"][0]["result"]["class"], "start-limit")

    def test_change_uses_fixed_sudo_argv(self):
        run = Runner({"reset-failed": (0, ""), "start": (0, "")})
        a = ask({"op": "run", "steps": [
            {"primitive": "unit.reset_failed", "args": {"unit": "bars-execution-broker.service"}},
            {"primitive": "unit.start", "args": {"unit": "bars-execution-broker.service"}}]}, run)
        self.assertTrue(a["ok"])
        self.assertEqual(run.calls[0], ["/usr/bin/sudo", "-n", "/usr/bin/systemctl", "reset-failed", "--",
                                        "bars-execution-broker.service"])

    def test_refusals_run_nothing(self):
        cases = [
            b"not json",
            {"op": "shell", "steps": []},
            {"op": "run", "steps": []},
            {"op": "run", "steps": [{"primitive": "sh", "args": {}}]},
            {"op": "run", "steps": [{"primitive": "unit.show", "args": {}, "argv": ["id"]}]},
            {"op": "run", "steps": [{"primitive": "unit.show", "args": {"unit": "x"}}], "timeout": 600},
            {"op": "run", "command": "id", "steps": [{"primitive": "host.resources"}]},
            b"x" * (d.MAX_REQUEST + 1),
        ]
        for c in cases:
            run = Runner({})
            a = ask(c, run)
            self.assertFalse(a["ok"])
            self.assertIn("refused", a)
            self.assertEqual(run.calls, [])

    def test_bad_arguments_stop_the_recipe(self):
        for step in [{"primitive": "unit.show", "args": {"unit": "ssh.service"}},
                     {"primitive": "unit.restart", "args": {"unit": "foundry-worker.service"}},
                     {"primitive": "dir.count", "args": {"dir": "/etc"}},
                     {"primitive": "unit.show", "args": {"unit": "bars-execution-broker.service", "extra": 1}}]:
            run = Runner({"show": (0, SHOW_OK)})
            a = ask({"op": "run", "steps": [step, {"primitive": "host.resources"}]}, run)
            self.assertFalse(a["ok"])
            self.assertEqual(a["steps"][0]["exit"], 2)
            self.assertEqual(a["ran"], 1)
            self.assertEqual(run.calls, [])

    def test_unknown_later_step_blocks_earlier_ones(self):
        run = Runner({"show": (0, SHOW_OK)})
        a = ask({"op": "run", "steps": [
            {"primitive": "unit.show", "args": {"unit": "bars-execution-broker.service"}},
            {"primitive": "rm", "args": {}}]}, run)
        self.assertIn("refused", a)
        self.assertEqual(run.calls, [])

    def test_failed_step_stops(self):
        run = Runner({"start": (5, "")})
        a = ask({"op": "run", "steps": [
            {"primitive": "unit.start", "args": {"unit": "bars-execution-broker.service"}},
            {"primitive": "unit.show", "args": {"unit": "bars-execution-broker.service"}}]}, run)
        self.assertFalse(a["ok"])
        self.assertEqual(a["ran"], 1)

    def test_root_is_refused(self):
        self.assertIn("refused", ask({"op": "catalog"}, euid=0))


if __name__ == "__main__":
    unittest.main()
