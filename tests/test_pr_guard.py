"""Tests for .claude/hooks/pr-guard.py (position store-first-prs-rare)."""
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HOOK = Path(__file__).resolve().parent.parent / ".claude" / "hooks" / "pr-guard.py"
GH = "gh pr create --title t --body"


def git(repo, *args):
    subprocess.run(["git", "-C", str(repo), "-c", "user.name=t", "-c", "user.email=t@t", *args],
                   check=True, capture_output=True)


def make_branch(files):
    """A temp repo with main (one commit) and a branch adding `files`, with main as origin/main."""
    d = Path(tempfile.mkdtemp())
    subprocess.run(["git", "init", "-q", "-b", "main", str(d)], check=True)
    (d / "README.md").write_text("x")
    git(d, "add", "-A")
    git(d, "commit", "-qm", "init")
    git(d, "checkout", "-qb", "box/test")
    for f in files:
        p = d / f
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text("y")
    git(d, "add", "-A")
    git(d, "commit", "-qm", "work")
    return d


def run_hook(repo, command):
    payload = json.dumps({"tool_input": {"command": command}, "cwd": str(repo)})
    return subprocess.run([sys.executable, str(HOOK)], input=payload, capture_output=True, text=True)


class PrGuard(unittest.TestCase):
    def test_store_only_branch_blocked(self):
        d = make_branch([".specify/specs/x/spec.md", "council/ledger/a.json"])
        r = run_hook(d, f'{GH} "body"')
        self.assertEqual(r.returncode, 2, r.stderr)

    def test_code_only_branch_allowed(self):
        # code plus instruction files: nothing store-type
        d = make_branch(["src/app.py", "CLAUDE.md", "AGENTS.md"])
        r = run_hook(d, f'{GH} "body"')
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_mixed_branch_blocked(self):
        # ruling pr-rider-rule-1: a spec kit never rides with its code
        d = make_branch(["src/app.py", ".specify/specs/x/spec.md"])
        r = run_hook(d, f'{GH} "body"')
        self.assertEqual(r.returncode, 2, r.stderr)

    def test_override_allowed(self):
        d = make_branch([".specify/specs/x/spec.md"])
        r = run_hook(d, f'{GH} "body\nstore-exception: must ship in the repo"')
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_mixed_branch_with_store_exception_allowed(self):
        d = make_branch(["src/app.py", ".specify/specs/x/spec.md"])
        r = run_hook(d, f'{GH} "body\nstore-exception: must ship in the repo"')
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_non_pr_command_ignored(self):
        d = make_branch([".specify/specs/x/spec.md"])
        self.assertEqual(run_hook(d, "ls").returncode, 0)


if __name__ == "__main__":
    unittest.main()
