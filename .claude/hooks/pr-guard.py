#!/usr/bin/env python3
"""pr-guard: a Claude Code PreToolUse hook (matcher Bash) that enforces position store-first-prs-rare.

Wendell, 2026-12-04: "SOME things really do need to be PRs to be useful (like If I'm making a link for the app that's
customer facing) but a lot of it is internal work and agents not being smart around where changes and decisions
should go."

When a Bash command would open a pull request (gh pr create, a POST to .../pulls, or the GraphQL createPullRequest),
it lists the branch's changed files against origin/main. If every file is store-type (spec kits, callsheets, ledger,
loops, research, passes), it blocks (exit 2) and says where the work goes instead.
Wendell, 2026-12-04, board row pr-rider-rule-1: "a spec kit riding with the code breaks its rule. It can point to the board
but those should've been 2 separate moves". So a code branch that also carries store files is blocked too: the store
files go to the board in their own move, and the pull request body links to them.
Override: a line "store-exception: <why>" in the command (the PR body), kept visible on the PR.
"""
import json
import re
import subprocess
import sys
from pathlib import Path

PR_CMD = re.compile(r"gh\s+pr\s+create|/repos/[^/\s]+/[^/\s]+/pulls\b|createPullRequest", re.I)
STORE = re.compile(r"^(\.specify/|council/(callsheets|ledger|loops|research|passes|looks|positions|gallery)/|"
                   r"board/(board_data|council-board-decided)\.json$|.*6FACE_PASS[^/]*\.md$)")


def changed(repo):
    for base in ("origin/main", "main"):
        r = subprocess.run(["git", "-C", str(repo), "diff", "--name-only", f"{base}...HEAD"],
                           capture_output=True, text=True)
        if r.returncode == 0:
            return [l for l in r.stdout.splitlines() if l.strip()]
    return None


def repos(cmd, cwd):
    """The repositories the command could be opening a PR from: an explicit cd or -C, else cwd and its work/."""
    out = []
    for m in re.finditer(r"(?:\bcd\s+|git\s+-C\s+)([^\s;&|]+)", cmd):
        p = Path(m.group(1)).expanduser()
        out.append(p if p.is_absolute() else Path(cwd) / p)
    base = Path(cwd)
    out += [base] + sorted(p.parent for p in base.glob("work/*/.git")) + sorted(p.parent for p in base.glob("*/.git"))
    seen, uniq = set(), []
    for p in out:
        try:
            r = p.resolve()
        except OSError:
            continue
        if r not in seen and (r / ".git").exists():
            seen.add(r)
            uniq.append(r)
    return uniq


def main():
    try:
        data = json.load(sys.stdin)
    except ValueError:
        return 0
    cmd = (data.get("tool_input") or {}).get("command") or ""
    if not PR_CMD.search(cmd) or re.search(r"store-exception:\s*\S", cmd):
        return 0
    for repo in repos(cmd, data.get("cwd") or "."):
        files = changed(repo)
        if not files:
            continue
        store = [f for f in files if STORE.match(f)]
        if not store:
            return 0
        what = "every file on this branch is store-type" if len(store) == len(files) else \
            f"this branch carries {len(store)} store-type file(s) beside its code"
        print(f"Blocked by pr-guard (position store-first-prs-rare, ruling pr-rider-rule-1): {what} "
              f"({', '.join(store[:6])}{'...' if len(store) > 6 else ''}). Two separate moves: put the spec kit, "
              "research, callsheets, ledger and loops in the Council Board store (out/board.json in a box job; "
              "put_content takes .specify/specs/<feature>/spec.md, plan.md, tasks.md and research.md; post_board_docs "
              "takes the rest as a record), remove them from the branch with `git rm --cached` or a new commit, and "
              "link the board record in the pull request body. If a file truly must ship from the repository, add a "
              "line 'store-exception: <why>' to the PR body.", file=sys.stderr)
        return 2
        return 0
    return 0


if __name__ == "__main__":
    sys.exit(main())
