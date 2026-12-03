#!/usr/bin/env python3
"""Foundry worker for one named operation, archivist-001. Standard library only.

It runs beside the installed routing-001 worker and does not replace or edit it. Each run it looks for one ready
ticket in the calrunian lane titled exactly "Foundry operation: archivist-001", claims that ticket by id, checks the
brief starts with the line "foundry-op:archivist-001", and passes the rest of the brief (the ordinary-language
undertaking) on stdin to tools/foundry/ops/archivist.mjs at the approved commit. The ticket never names a command, a
path, a host or a record id. The worker files the operation's compact receipt as the ticket's result through the
queue's own done/failed move, which is its only write.

Environment (from the operator's EnvironmentFile, never from a ticket):
  COUNCIL_MENU_TOKEN        the existing Council credential (broad; see the spec's "Known limits")
  FOUNDRY_ARCHIVIST_COMMIT  the 40-hex commit the operator approved; the checkout must sit exactly there, clean
  FOUNDRY_ARCHIVIST_MODEL   optional local model for the enum step, e.g. llama3.2:3b; unset means lexical only
  OLLAMA_URL                optional, loopback only (archivist.mjs refuses anything else)
"""
import json, os, re, subprocess, sys, urllib.request

BASE = "https://bars-engine.vercel.app"
LANE = "calrunian"
TITLE = "Foundry operation: archivist-001"
HEAD_LINE = "foundry-op:archivist-001"
BY = "box: foundry archivist"
CHECKOUT = "/opt/foundry/archivist-001"
ENTRY = ["/usr/bin/node", "tools/foundry/ops/archivist.mjs"]
TIMEOUT = 300


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


OPENER = urllib.request.build_opener(NoRedirect())


def api(method, path, body=None):
    req = urllib.request.Request(BASE + path, method=method,
                                 data=None if body is None else json.dumps(body).encode(),
                                 headers={"Authorization": "Bearer " + os.environ["COUNCIL_MENU_TOKEN"],
                                          "Content-Type": "application/json"})
    with OPENER.open(req, timeout=20) as r:
        raw = r.read()
        return json.loads(raw) if raw else {}


def undertaking_of(brief):
    """The undertaking text, or None when the brief is not this operation's."""
    if not isinstance(brief, str):
        return None
    first, _, rest = brief.partition("\n")
    if first.strip() != HEAD_LINE:
        return None
    rest = rest.strip()
    return rest if 0 < len(rest) <= 500 else None


def checkout_ok(commit, run=subprocess.run):
    env = {"PATH": "/usr/bin:/bin", "HOME": "/nonexistent", "GIT_CONFIG_NOSYSTEM": "1"}
    if not re.fullmatch(r"[0-9a-f]{40}", commit or ""):
        return "no approved commit"
    head = run(["/usr/bin/git", "rev-parse", "HEAD"], cwd=CHECKOUT, env=env, capture_output=True, text=True, timeout=10)
    if head.returncode != 0 or head.stdout.strip() != commit:
        return "checkout is not at the approved commit"
    dirty = run(["/usr/bin/git", "status", "--porcelain", "--untracked-files=all"], cwd=CHECKOUT, env=env,
                capture_output=True, text=True, timeout=10)
    if dirty.returncode != 0 or dirty.stdout.strip():
        return "checkout is not clean"
    return None


def operate(tid, undertaking, run=subprocess.run):
    env = {"PATH": "/usr/bin:/bin", "HOME": "/nonexistent", "COUNCIL_MENU_TOKEN": os.environ["COUNCIL_MENU_TOKEN"]}
    for k in ("FOUNDRY_ARCHIVIST_MODEL", "OLLAMA_URL"):
        if os.environ.get(k):
            env[k] = os.environ[k]
    p = run(ENTRY + ["--ticket", tid], cwd=CHECKOUT, env=env, input=undertaking, capture_output=True, text=True,
            timeout=TIMEOUT)
    lines = [l for l in p.stdout.splitlines() if l.strip()]
    receipt = json.loads(lines[-1]) if lines else None
    return p.returncode, receipt


def run_once(api=api, run=subprocess.run):
    tickets = api("GET", f"/api/work/tickets?lane={LANE}&state=ready").get("tickets", [])
    for cand in tickets:
        if cand.get("title") != TITLE:
            continue
        tid = cand["id"]
        ticket = api("POST", f"/api/work/claim?lane={LANE}&id={tid}", {"by": BY}).get("ticket")
        if not ticket:
            continue
        undertaking = undertaking_of(ticket.get("brief"))
        if undertaking is None:
            api("POST", f"/api/work/{tid}/release", {"hold": True, "result": "Not an archivist-001 brief"})
            return "refused"
        why = checkout_ok(os.environ.get("FOUNDRY_ARCHIVIST_COMMIT"), run)
        if why:
            api("POST", f"/api/work/{tid}/release", {"hold": True, "result": "Archivist not run: " + why})
            return "held"
        try:
            code, receipt = operate(tid, undertaking, run)
        except Exception as exc:  # timeout or unreadable output: hold it for a person, never retry blindly
            api("POST", f"/api/work/{tid}/release", {"hold": True, "result": "Archivist error: " + type(exc).__name__})
            return "held"
        if receipt is None:
            api("POST", f"/api/work/{tid}/release", {"hold": True, "result": f"Archivist gave no receipt (exit {code})"})
            return "held"
        text = json.dumps(receipt, separators=(",", ":"))
        print(text, flush=True)
        # 0 selected and 5 abstained are both a finished undertaking; 2 refused and 3 store-unreadable are failures.
        api("POST", f"/api/work/{tid}/" + ("done" if code in (0, 5) else "failed"), {"result": text})
        return "done" if code in (0, 5) else "failed"
    print("No eligible archivist undertaking")
    return "idle"


if __name__ == "__main__":
    sys.exit(0 if run_once() in ("done", "idle") else 1)
