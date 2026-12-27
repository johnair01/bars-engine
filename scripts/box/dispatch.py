#!/usr/bin/env python3
"""Box agent dispatcher (pass box-eligibility-1, rung 1). Runs as root from box-agent-dispatch.timer.

Each run it does two things and exits:
 1. collect: for every job whose agent unit has stopped, check the agent's receipt against its logs (every log file
    the receipt names must exist and hash to what the receipt says), then move the ticket: done, failed, or released
    and held with the reason. A claim of success the logs do not back is filed as failed, never done.
 2. launch: while fewer agent units run than the level in /etc/box-agent/level allows, claim one eligible ticket and
    start Claude Code for it as bars-exec in the fenced sandbox (receipt 0). Heavy work waits on a shared lock.

Eligible: a ready ticket in the calrunian lane that is not a Foundry operation or a self-job (those stay with their
own workers), or a ticket whose id is listed in /etc/box-agent/allow (one id a line, any lane): the hand route for
moving Claude-lane build tickets to the box. Nothing else.

The council token stays in this process. The agent gets only its own Claude token (box-agent.env) and its job folder.
Standard library only.
"""
import datetime
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import inherit_dispatch  # Communion inheritance: resolve the ticket's manifest before the agent starts

BARS = os.environ.get("BARS_URL", "https://bars-engine.vercel.app").rstrip("/")
BY = "box: agent worker"
CONF = Path("/etc/box-agent")
JOBS = Path("/home/bars-exec/jobs")
ARCHIVE = Path("/var/lib/box-agent/receipts")
RUN_JOB = "/opt/box-agent/bin/run-job"
VERIFY_Q = Path("/home/bars-exec/verify-queue")
VERIFY_UNIT = "box-agent-verify"
WALL_SEC = int(os.environ.get("BOX_AGENT_WALL_SEC", "2700"))
MEM_MAX = os.environ.get("BOX_AGENT_MEM_MAX", "4G")
MIN_FREE_GB = float(os.environ.get("BOX_AGENT_MIN_FREE_GB", "4"))
SKIP_TITLE = re.compile(r"^Foundry operation:", re.I)
SKIP_BRIEF = re.compile(r"^(self-job:|foundry-op:)")


def log(msg):
    print(msg, flush=True)


def api(method, path, body=None):
    req = urllib.request.Request(BARS + path, method=method,
                                 data=None if body is None else json.dumps(body).encode(),
                                 headers={"Authorization": f"Bearer {os.environ['COUNCIL_MENU_TOKEN']}",
                                          "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            raw = r.read()
            return r.status, (json.loads(raw) if raw else None)
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read() or b"null")
        except ValueError:
            return e.code, None


def level():
    try:
        return max(0, int((CONF / "level").read_text().strip()))
    except (OSError, ValueError):
        return 0


def allowed_ids():
    try:
        return {l.strip() for l in (CONF / "allow").read_text().splitlines() if l.strip() and not l.startswith("#")}
    except OSError:
        return set()


def unit(tid):
    return f"box-agent-job-{tid}"


def unit_active(tid):
    r = subprocess.run(["systemctl", "is-active", "--quiet", unit(tid) + ".service"])
    return r.returncode == 0


def running():
    if not JOBS.exists():
        return []
    return [d for d in JOBS.iterdir() if d.is_dir() and (d / "state").is_file()
            and (d / "state").read_text().strip() == "running"]


def sha(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def verify(job):
    """The dispatcher's own check of the agent's receipt. Returns (receipt, problems)."""
    problems = []
    rp = job / "out" / "receipt.json"
    if not rp.is_file() and (job / "receipt.json").is_file():
        rp = job / "receipt.json"  # an agent that wrote it one folder up
    try:
        receipt = json.loads(rp.read_text())
    except (OSError, ValueError) as e:
        return None, [f"no readable out/receipt.json ({type(e).__name__})"]
    if receipt.get("verdict") not in ("pass", "fail", "blocked"):
        problems.append("verdict is not pass, fail or blocked")
    cmds = receipt.get("commands") or []
    if receipt.get("verdict") == "pass" and not cmds:
        problems.append("a pass with no commands recorded")
    for c in cmds:
        lp = c.get("log")
        if not lp:
            problems.append(f"command without a log: {str(c.get('cmd'))[:80]}")
            continue
        p = (job / lp).resolve()
        if not str(p).startswith(str(job.resolve()) + "/") or not p.is_file():
            problems.append(f"log missing: {lp}")
            continue
        if sha(p) != c.get("logSha256"):
            problems.append(f"log hash mismatch: {lp}")
        if receipt.get("verdict") == "pass" and c.get("required", True) and c.get("exitCode") != 0:
            problems.append(f"pass claimed but exit {c.get('exitCode')}: {str(c.get('cmd'))[:80]}")
    problems += inherit_dispatch.check(job, job.name, receipt, INHERIT_STATE)
    return receipt, problems


def agent_meta(job):
    try:
        d = json.loads((job / "agent.json").read_text())
        return {"costUsd": d.get("total_cost_usd"), "turns": d.get("num_turns"), "durationMs": d.get("duration_ms"),
                "isError": d.get("is_error"), "usage": d.get("usage")}
    except (OSError, ValueError):
        return {"costUsd": None, "note": "agent.json missing or unreadable"}


CONTENT_OK = re.compile(r"^(council/callsheets/[A-Za-z0-9._-]+\.md|council/loops/[A-Za-z0-9._-]+\.json|"
                        r"council/ledger/[A-Za-z0-9._-]+\.json|canon/mechanics/[A-Za-z0-9._-]+\.yaml|"
                        r"\.specify/specs/[a-z0-9][a-z0-9._-]*/(spec|plan|tasks|research)\.md)$")


def mcp(tool, arguments):
    """Call a Council Board MCP tool with the dispatcher's token (the same server sessions use)."""
    body = {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": tool, "arguments": arguments}}
    req = urllib.request.Request(BARS + "/api/mcp", method="POST", data=json.dumps(body).encode(),
                                 headers={"Authorization": f"Bearer {os.environ['COUNCIL_MENU_TOKEN']}",
                                          "Content-Type": "application/json",
                                          "Accept": "application/json, text/event-stream"})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            out = json.loads(r.read())
    except (urllib.error.HTTPError, urllib.error.URLError, ValueError) as e:
        return False, f"{type(e).__name__}: {str(e)[:200]}"
    res = out.get("result") or {}
    text = "".join(c.get("text", "") for c in res.get("content") or [] if isinstance(c, dict))
    return not res.get("isError") and "error" not in out, text[:1500]


def relay_files(job, want, tid):
    """content: [{path, text}] to the content store (put_content); live: [{path, text|base64}] to /live/
    (put_live_files). Content paths are limited to callsheets, spec kits, loops, ledger and mechanics; the council's
    own standards (faces.yaml, pipeline.yaml, ontology) are never written by a worker."""
    report = {}
    content = [f for f in (want.get("content") or [])[:20] if isinstance(f, dict)]
    bad = [str(f.get("path"))[:80] for f in content if not CONTENT_OK.match(str(f.get("path", "")))
           or not isinstance(f.get("text"), str)]
    content = [{"path": f["path"], "text": f["text"]} for f in content
               if CONTENT_OK.match(str(f.get("path", ""))) and isinstance(f.get("text"), str)]
    if content:
        ok, txt = mcp("put_content", {"dry": True, "by": f"box agent {tid}", "files": content})
        if ok and '"refused"' not in txt.replace('"refused": []', ''):
            ok, txt = mcp("put_content", {"by": f"box agent {tid}", "files": content})
        report["content"] = {"ok": ok, "paths": [f["path"] for f in content], "answer": txt[:600]}
    if bad:
        report["contentRefused"] = bad
    live = [f for f in (want.get("live") or [])[:30] if isinstance(f, dict) and f.get("path")
            and (isinstance(f.get("text"), str) or isinstance(f.get("base64"), str))]
    if live:
        files = [{k: f[k] for k in ("path", "text", "base64") if k in f} for f in live]
        ok, txt = mcp("put_live_files", {"by": f"box agent {tid}", "ticket": tid, "files": files})
        report["live"] = {"ok": ok, "paths": [f["path"] for f in files], "answer": txt[:600]}
    return report


ROW_ID = re.compile(r"^[a-z0-9][a-z0-9-]{2,80}$")


def relay(job, tid):
    """Post what the agent asked to put on the board (out/board.json), within fixed limits. Returns a short report.
    rows: question rows only, new ids only, at most 10. records: ids under box-<ticket>-, at most 10.
    positions: filed as one position-batch ledger record. Everything is dry-run first; a refusal is reported."""
    f = job / "out" / "board.json"
    if not f.is_file():
        return None
    try:
        want = json.loads(f.read_text())
    except ValueError:
        return {"error": "out/board.json is not JSON"}
    prefix = f"box-{tid}-"
    files_report = relay_files(job, want, tid)
    docs, skipped = [], []
    for r in (want.get("rows") or [])[:10]:
        did, data = str(r.get("docId", "")), dict(r.get("data") or {})
        if not ROW_ID.match(did) or data.get("kind") != "questions":
            skipped.append(f"row {did[:40]}: only question rows with a plain id")
            continue
        s, out = api("GET", f"/api/board/session-writes?collection=rows&ids=rows/{did}")
        if s == 200 and ((out or {}).get("docs") or {}).get(f"rows/{did}"):
            skipped.append(f"row {did}: already exists")
            continue
        data["lane"] = "box"
        data.setdefault("ticket", tid)
        docs.append({"collection": "rows", "docId": did, "data": data, "mode": "set"})
    for r in (want.get("records") or [])[:10]:
        did, data = str(r.get("docId", "")), dict(r.get("data") or {})
        if not did.startswith(prefix) or not ROW_ID.match(did):
            skipped.append(f"record {did[:40]}: id must start with {prefix}")
            continue
        data.setdefault("source", f"box agent, ticket {tid}")
        docs.append({"collection": "records", "docId": did, "data": data, "mode": "set"})
    pos = [p for p in (want.get("positions") or [])[:10] if p.get("id") and p.get("pos") and p.get("changed")
           and p.get("reverse")]
    if pos:
        stamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d-%H%M%S")
        did = f"{stamp}-positions-box-{tid}"
        for p in pos:
            p.setdefault("at", stamp[:10]); p.setdefault("status", "standing"); p.setdefault("review", None)
        body = json.dumps({"title": f"Positions from box agent ticket {tid}", "kind": "position-batch",
                           "positions": pos}, indent=1)
        docs.append({"collection": "records", "docId": did,
                     "data": {"kind": "ledger", "path": f"council/ledger/{did}.json", "body": body}, "mode": "set"})
    if not docs:
        return {"posted": [], "skipped": skipped, **files_report}
    s, out = api("POST", "/api/board/session-writes", {"docs": docs, "dry": True})
    if s != 200:
        return {"posted": [], "skipped": skipped, "dryRefused": f"HTTP {s}", "detail": str(out)[:300], **files_report}
    s, out = api("POST", "/api/board/session-writes", {"docs": docs})
    return {"posted": [d["collection"] + "/" + d["docId"] for d in docs] if s == 200 else [],
            "http": s, "skipped": skipped, "detail": None if s == 200 else str(out)[:300], **files_report}


SNAPSHOT = Path("/home/bars-exec/board-live.json")


def refresh_snapshot():
    """A read-only copy of the live Council Board (GET /api/board/live) for agents, at most 10 minutes old."""
    import time
    if SNAPSHOT.exists() and time.time() - SNAPSHOT.stat().st_mtime < 600:
        return True
    s, out = api("GET", "/api/board/live")
    if s != 200 or not out:
        log(f"board snapshot not refreshed (HTTP {s})")
        return SNAPSHOT.exists()
    tmp = SNAPSHOT.with_suffix(".tmp")
    tmp.write_text(json.dumps(out))
    os.chmod(tmp, 0o644)
    tmp.replace(SNAPSHOT)
    return True


def board_context(ticket):
    """For a ticket made from an answered board row, the row and his answer, so the agent need not read the board."""
    m = re.match(r"council/questions/([a-z0-9-]+)@", ticket.get("sourceKey") or "") \
        or re.search(r"Wendell answered ([a-z0-9-]+) on the Council Board", ticket.get("brief") or "")
    if not m:
        return None
    rid = m.group(1)
    s, out = api("GET", f"/api/board/session-writes?collection=rows&ids=rows/{rid}")
    row = ((out or {}).get("docs") or {}).get(f"rows/{rid}") if s == 200 else None
    return {"rowId": rid, "row": row, "note": "the ruling is the answer quoted in the ticket brief"}


INHERIT_STATE = Path("/var/lib/box-agent/inherit")  # root-only: expected consumption challenges the agent cannot read


def council_post(body):
    req = urllib.request.Request(BARS + "/api/mcp", method="POST", data=json.dumps(body).encode(),
                                 headers={"Authorization": f"Bearer {os.environ['COUNCIL_MENU_TOKEN']}",
                                          "Content-Type": "application/json",
                                          "Accept": "application/json, text/event-stream"})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, None
    except (urllib.error.URLError, ValueError, OSError):
        return None, None


PAUSE = Path("/var/lib/box-agent/paused-until")


def usage_limit(job):
    """The agent's last words when Claude refused for the subscription's usage limit, else None."""
    try:
        res = str(json.loads((job / "agent.json").read_text()).get("result") or "")
    except (OSError, ValueError):
        return None
    if re.search(r"hit your .{0,20}limit|usage limit|limit reached", res, re.I):
        return res[:200]
    return None


def pause_until(msg):
    """Pause launches until the reset the message names ("resets 10pm (UTC)"), else for an hour."""
    now = datetime.datetime.now(datetime.timezone.utc)
    until = now + datetime.timedelta(hours=1)
    m = re.search(r"resets\s+(\d{1,2})(?::(\d\d))?\s*(am|pm)", msg, re.I)
    if m:
        h = int(m.group(1)) % 12 + (12 if m.group(3).lower() == "pm" else 0)
        t = now.replace(hour=h, minute=int(m.group(2) or 0), second=0, microsecond=0)
        until = t if t > now else t + datetime.timedelta(days=1)
        until += datetime.timedelta(minutes=5)
    PAUSE.write_text(until.isoformat())
    log(f"Claude usage limit: launches paused until {until:%H:%M} UTC")


def collect(job):
    tid = job.name
    if unit_active(tid):
        return
    started = (job / "started").read_text().strip() if (job / "started").exists() else None
    receipt, problems = verify(job)
    ur = job / "unit-result"
    if ur.is_file():
        unit_result = ur.read_text().split()[0] if ur.read_text().split() else "unknown"
    else:
        r = subprocess.run(["systemctl", "show", unit(tid) + ".service", "-p", "Result", "--value"],
                           capture_output=True, text=True)
        unit_result = r.stdout.strip() or "unknown"
    filed = {
        "worker": BY, "ticketId": tid, "pass": "box-eligibility-1_2026-12-04", "level": level(),
        "startedAt": started, "finishedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds") + "",
        "unitResult": unit_result, "agent": agent_meta(job), "verifyProblems": problems,
        "receipt": receipt,
    }
    board = relay(job, tid) if receipt and not problems else None
    filed["board"] = board
    rc = receipt or {}
    short = {
        "worker": BY, "verdict": rc.get("verdict"), "summary": str(rc.get("summary", ""))[:600],
        "branch": rc.get("branch"), "commit": rc.get("commit"),
        "commands": len(rc.get("commands") or []),
        "nonzero": [str(c.get("cmd"))[:100] for c in (rc.get("commands") or []) if c.get("exitCode") != 0][:5],
        "notDone": [str(x)[:200] for x in (rc.get("notDone") or [])][:5], "blocker": rc.get("blocker"),
        "verifyProblems": problems[:5], "unitResult": unit_result,
        "inherited": [{"ref": x.get("ref"), "sha256": x.get("sha256"), "challenge": x.get("challenge")}
                      for x in (rc.get("inherited") or []) if isinstance(x, dict)][:12],
        "costUsd": filed["agent"].get("costUsd"), "durationMs": filed["agent"].get("durationMs"),
        "receiptOnBox": f"{ARCHIVE}/{tid}/filed.json",
        "boardPosted": (board or {}).get("posted"), "boardSkipped": (board or {}).get("skipped"),
    }
    text = json.dumps(short)[:3800]
    if receipt and not problems and rc.get("verdict") == "pass":
        move, body = "done", {"result": text}
    elif receipt and not problems and rc.get("verdict") == "blocked":
        move, body = "release", {"hold": True, "holdReason": "run-failed", "result": "box agent blocked: " + text}
    elif not receipt and usage_limit(job):
        msg = usage_limit(job)
        pause_until(msg)
        move, body = "release", {"result": f"box agent paused by the Claude usage limit before it started ({msg}); "
                                           "the ticket goes back to ready and runs after the reset"}
    elif not receipt:
        move, body = "release", {"hold": True, "holdReason": "run-failed", "result": f"box agent stopped ({unit_result}) before a receipt; "
                                                         f"logs on the box in {ARCHIVE}/{tid}"}
    else:
        move, body = "failed", {"result": text, "waitsOn": "nothing"}
    dest = ARCHIVE / tid
    dest.mkdir(parents=True, exist_ok=True)
    (dest / "filed.json").write_text(json.dumps(filed, indent=1))
    for name in ("out", "agent.json", "prompt.md", "ticket.json", "agent.stderr", "inherited-receipt.json"):
        src = job / name
        if src.is_dir():
            shutil.copytree(src, dest / name, dirs_exist_ok=True)
        elif src.exists():
            shutil.copy2(src, dest / name)
    if move == "done" and rc.get("look"):
        body["look"] = str(rc["look"])
    s, err = api("POST", f"/api/work/{tid}/{move}", body)
    if s == 400 and move == "done" and "no look" in json.dumps(err or ""):
        # A picture ticket closes with the look's row id, or with a result that says why there is none.
        why = str(rc.get("summary") or "no look was posted")[:600]
        body = {"result": ("no look: " + why + " | " + text)[:3800]}
        s, err = api("POST", f"/api/work/{tid}/{move}", body)
    if s not in (200, 201, 204):
        log(f"collect {tid}: board said {str(err)[:200]}")
        log(f"collect {tid}: board answered {s} to {move}; will retry next run")
        return
    (job / "state").write_text(f"{move}:{s}\n")
    shutil.rmtree(job / "work", ignore_errors=True)  # checkouts and node_modules go; the receipt and logs stay
    log(f"collected {tid}: {move} (HTTP {s}), problems={len(problems)}, cost={filed['agent'].get('costUsd')}")


def eligible():
    allow = allowed_ids()
    s, out = api("GET", "/api/work/tickets?lane=calrunian&state=ready")
    pool = [t for t in ((out or {}).get("tickets") or []) if s == 200]
    pool = [t for t in pool if not SKIP_TITLE.match(t.get("title") or "") and not SKIP_BRIEF.match(t.get("brief") or "")]
    if allow:
        for lane in ("claude", "freebuff", "deepai"):
            s, out = api("GET", f"/api/work/tickets?lane={lane}&state=ready")
            pool += [t for t in ((out or {}).get("tickets") or []) if t.get("id") in allow]
    pool.sort(key=lambda t: t.get("createdAt") or "")
    return pool


PROMPT = """You are the box agent worker on Wendell's server (pass box-eligibility-1, rung 1). You run unattended as
the unprivileged user bars-exec. Nobody is watching; do the ticket below as far as the evidence allows, then stop.

## The ticket
id: {id}
title: {title}
lane: {lane}

{brief}

## Where you work
- Work only inside {job}/work (clone repositories there). Your home is {home}. Write nothing anywhere else.
- A shared mirror of johnair01/bars-engine is at {home}/mirror/bars-engine.git; clone with
  `git clone --reference {home}/mirror/bars-engine.git https://github.com/johnair01/bars-engine.git` to save disk.
- Run heavy commands through `{heavy}` so only one runs on the box at a time: npm install, npm ci, next build,
  scripts/local/check.sh, tsc or npm run check, and vitest or npm test (run only the test files the change touches,
  e.g. `{heavy} npx vitest run src/lib/work`). Your job is stopped if it passes 4 GB of memory. Call the local models
  (Ollama at 127.0.0.1:11434, LiteLLM at 127.0.0.1:4000) only when the ticket asks for them, and through `{heavy}`
  as well: loading qwen2.5:7b takes about 5 GB of the box's memory, which it shares with live services.
- Wendell's deterministic greybox and spatial instruments are installed read-only at /opt/foundry/instruments
  (spatial-transformer, architect); /opt/foundry/instruments/INDEX.md lists every module and function, and each
  folder's qualify*.py files and evidence/ show the inputs they take. For any spatial, greybox, foundry or Grammar
  Foundry work, read INDEX.md first and use an instrument wherever one does the step; write new geometry code only
  where none does, and say in the receipt which instrument did each step. When the ticket gives the work to a local
  model, give that model the instruments too: put the INDEX.md entries it needs in its prompt and have it answer as
  calls to those functions (or a plan they consume), then run the calls yourself; the model plans, the instruments build.
- You cannot use sudo, systemd, docker or /etc/box, and you hold no council credential. If GH_TOKEN_JOHNAIR01 or GH_TOKEN_WENDELL_BRITT is set,
  git already uses it (johnair01/bars-engine and wendell-britt/six-faces-council respectively): work on a branch named
  box/{id}, push it, and open a pull request with the GitHub API (curl -H "Authorization: Bearer <the matching
  token>"). Never push to main, never merge a pull request, never change repository settings or workflows. In
  bars-engine, run only the tests your change touches and tsc on the files you changed; do NOT run
  scripts/local/check.sh --build yourself (on a shared box it outlasts your time limit). Leave the PR draft and queue
  it for the box's verify step: write {home}/verify-queue/{id}.json as
  {{"repo": "johnair01/bars-engine", "branch": "box/{id}", "pr": <number>}}. The verify step runs the full check
  alone, after your job, and marks the PR ready with ship-next only when it is green (bars-engine's CLAUDE.md rule).
  A queued PR with your touched tests passing is a "done" receipt; say in notDone that the full check is queued.
  Commit with --no-verify for the same reason, and say so. Never print a token. If the REST API answers
  "rate limit exceeded", open the pull request with the GraphQL createPullRequest mutation instead (a separate
  allowance); a git push is never rate limited. Without a token for that repo, commit to the local branch box/{id} and say so in the receipt.
- If {job}/board-context.json exists, it holds the board row this ticket came from and Wendell's answer; read it
  first. A read-only snapshot of the whole live board (at most 10 minutes old) is at {home}/board-live.json:
  {{"docs": {{"<collection>": {{"<id>": {{...}}}}}}}} with collections such as questions, rows, records, resolved,
  positions, steps, lists, terms and steer (for example docs["questions"]["ff-look-1"]; his answers are in
  docs["resolved"] and docs["steer"]). Read
  rows, answers, records, gates and callsheets from it with python3 or jq instead of the network. Scripts that fetch
  the board themselves (board/read.py --live, gates.py --live) cannot reach it from here; read the snapshot instead
  and say so in the receipt.
- To put something on the Council Board, write {job}/out/board.json:
  {{"rows": [{{"docId": "...", "data": {{"kind": "questions", "q": "...", "faces": [...], "options": [...], ...}}}}],
    "records": [{{"docId": "box-{id}-<name>", "data": {{"title": "...", "kind": "research", "body": "..."}}}}],
    "positions": [{{"id": "...", "pass": "...", "faces": [...], "pos": "...", "why": "...", "changed": [...],
    "reverse": "..."}}]}}
  Two more keys go to the store the same way:
    "content": [{{"path": "council/callsheets/<name>.md" | ".specify/specs/<strand>/<file>.md" |
                 "council/loops/<name>.json" | "council/ledger/<name>.json", "text": "..."}}]
    "live": [{{"path": "<game>/<file>", "text": "..."}} or {{"path": "...", "base64": "..."}}]   (served at
             https://bars-engine.vercel.app/live/<game>/<file>, no pull request, no build)
  The worker posts it after checking your receipt: question rows only (new ids), records only under box-{id}-,
  positions as a ledger record, content only on those paths (never faces.yaml, pipeline.yaml or the ontology).
  A question for Wendell goes here, never only in the receipt. Never point anything at a production database or URL that
  writes. Do not start long-lived servers.
- You have about {wall_min} minutes of wall clock before you are stopped. Leave time to write the receipt.

## Where your work lands (Wendell, 2026-12-04)
"SOME things really do need to be PRs to be useful (like If I'm making a link for the app that's customer facing) but
a lot of it is internal work and agents not being smart around where changes and decisions should go."
- The store is the default. Decisions, positions, questions, looks, research, audits, plans, spec kits, callsheets,
  ledger and loop records, receipts and playable prototypes all go to the Council Board store through
  {job}/out/board.json (below). None of these is a reason to open a pull request.
- Open a pull request only when the change must ship in a codebase to work: bars-engine product code that players or
  customers reach (pages, routes, API, schema and migrations, sign-in and security fixes, the MCP server's tools), the
  council's own scripts that sessions run from the repository, and instruction files agents read from a repository
  (CLAUDE.md, AGENTS.md, skills). One pull request per ticket at most.
- A spec kit never rides in a pull request with its code (Wendell, 2026-12-04, row pr-rider-rule-1: "a spec kit riding
  with the code breaks its rule. It can point to the board but those should've been 2 separate moves"). Put spec.md,
  plan.md, tasks.md and research.md in "content" under .specify/specs/<feature>/, anything else of the kit in a record,
  keep .specify/ and council/ files off the branch, and link the board record or content path in the pull request
  body. A hook blocks any pull request whose branch carries store files.
- When unsure, put it in the store and ask the question as a board row; never open a pull request to hold a decision.
- Do not poll pull request status or checks in a loop: every call spends Wendell's shared GitHub allowance.

## What counts
Every claim must be backed by a command you ran. For each command that matters, save its full output to a file
under {job}/out/logs/ and record it. Do not summarize a result you did not run. If the ticket needs a decision only
Wendell can make, or a credential or privilege you lack, stop and use verdict "blocked" with the exact blocker.

## The receipt (required, last thing you do)
Write {job}/out/receipt.json (in out/, not in {job} itself):
{{
  "verdict": "pass" | "fail" | "blocked",
  "summary": "two or three plain sentences: what was done and what it showed",
  "commit": "<sha you worked at, if any>", "branch": "box/{id} or null",
  "commands": [{{"cmd": "...", "cwd": "...", "exitCode": 0, "log": "out/logs/<file>", "logSha256": "<sha256 of that
  file>", "required": true}}],
  "artifacts": [{{"path": "out/...", "sha256": "..."}}],
  "notDone": ["what the ticket asked that was not done, and why"],
  "look": "the docId of a look row you posted through board.json, or omit",
  "blocker": "only for blocked: the one thing needed"
}}
"log" paths are relative to {job}. Compute each logSha256 with sha256sum after the log is final. "pass" means every
required command exited 0 and the ticket's acceptance is met by the logs. "blocked" means what you ran is sound but the
acceptance needs something you cannot supply: a decision only Wendell can make, a credential, a privilege, a file you
cannot reach, or code that does not exist yet and whose design is not given. "fail" means a command you ran failed and
you could not repair it within the ticket's scope. Work done but not finished for one of the blocked reasons is
"blocked", never "fail".
"""


def launch(t):
    tid = t["id"]
    lane = t.get("lane") or "calrunian"
    s, out = api("POST", f"/api/work/claim?lane={lane}&id={tid}", {"by": BY})
    ticket = (out or {}).get("ticket")
    if ticket and not ticket.get("sourceKey") and t.get("sourceKey"):
        ticket["sourceKey"] = t["sourceKey"]  # the claim answer leaves it out; the listing has it
    if s != 200 or not ticket or ticket.get("id") != tid:
        log(f"claim of {tid} answered {s}; skipped")
        return False
    job = JOBS / tid
    (job / "out" / "logs").mkdir(parents=True, exist_ok=True)
    (job / "work").mkdir(exist_ok=True)
    (job / "ticket.json").write_text(json.dumps(ticket, indent=1))
    inh = inherit_dispatch.prepare(ticket, job, inherit_dispatch.mcp_caller(council_post), INHERIT_STATE,
                                   principal=BY, deployment=BARS)
    if inh is not None and not inh["ok"]:
        why = inh["receipt"].get("blocked") or json.dumps([i for i in inh["receipt"]["items"] if i["status"] == "blocked"])[:300]
        (job / "state").write_text("blocked-inheritance\n")
        api("POST", f"/api/work/{tid}/release", {"hold": True, "holdReason": "run-failed", "result": f"box agent did not start: inheritance blocked ({why})"[:1900]})
        log(f"inheritance of {tid} blocked: {why[:200]}")
        return False
    refresh_snapshot()
    ctx = board_context(ticket)
    if ctx:
        (job / "board-context.json").write_text(json.dumps(ctx, indent=1))
    (job / "prompt.md").write_text(PROMPT.format(
        id=tid, title=ticket.get("title", ""), lane=lane,
        brief=(inh["section"] if inh else "") + ticket.get("brief", ""), job=job,
        home="/home/bars-exec", heavy="/opt/box-agent/bin/heavy", wall_min=WALL_SEC // 60 - 5))
    (job / "started").write_text(datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds") + "\n")
    (job / "state").write_text("running\n")
    subprocess.run(["chown", "-R", "bars-exec:bars-exec", str(job)], check=True)
    cmd = ["systemd-run", "--quiet", "--unit", unit(tid), "--collect",
           "-p", "User=bars-exec", "-p", "Group=bars-exec",
           "-p", "EnvironmentFile=/etc/box/box-agent.env",
           "-p", "EnvironmentFile=-/etc/box/box-agent-github.env",
           "-p", "Environment=HOME=/home/bars-exec",
           "-p", "Environment=PATH=/opt/box-agent/bin:/usr/local/bin:/usr/bin:/bin",
           "-p", f"WorkingDirectory={job}",
           "-p", "NoNewPrivileges=yes", "-p", "ProtectSystem=strict", "-p", "PrivateTmp=yes",
           "-p", "ReadWritePaths=/home/bars-exec", "-p", "InaccessiblePaths=/etc/box",
           "-p", f"RuntimeMaxSec={WALL_SEC}", "-p", f"MemoryMax={MEM_MAX}", "-p", "MemoryHigh=3G",
           "-p", "Environment=NODE_OPTIONS=--max-old-space-size=3072", "-p", "Nice=10",
           "-p", f"ExecStopPost=/bin/sh -c 'echo $SERVICE_RESULT $EXIT_CODE $EXIT_STATUS > {job}/unit-result'",
           RUN_JOB, str(job)]
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        (job / "state").write_text("launch-failed\n")
        api("POST", f"/api/work/{tid}/release", {"result": f"box agent could not start: {r.stderr[:200]}"})
        log(f"launch of {tid} failed: {r.stderr.strip()[:200]}")
        return False
    log(f"launched {tid}: {ticket.get('title','')[:80]}")
    return True


def verify_next():
    """Run one queued full check (verify-pr) at a time, with no model, when the box has the memory for it."""
    VERIFY_Q.mkdir(exist_ok=True)
    subprocess.run(["chown", "bars-exec:bars-exec", str(VERIFY_Q)])
    if subprocess.run(["systemctl", "is-active", "--quiet", VERIFY_UNIT + ".service"]).returncode == 0:
        return
    queue = sorted(VERIFY_Q.glob("*.json"), key=lambda p: p.stat().st_mtime)
    if not queue:
        return
    avail_gb = int(next(l for l in open("/proc/meminfo") if l.startswith("MemAvailable")).split()[1]) / 1e6
    if avail_gb < 4.5:
        log(f"verify waiting: {len(queue)} queued, only {avail_gb:.1f} GB memory available")
        return
    r = subprocess.run(["systemd-run", "--quiet", "--unit", VERIFY_UNIT, "--collect",
                        "-p", "User=bars-exec", "-p", "Group=bars-exec",
                        "-p", "EnvironmentFile=-/etc/box/box-agent-github.env",
                        "-p", "Environment=HOME=/home/bars-exec",
                        "-p", "Environment=PATH=/opt/box-agent/bin:/usr/local/bin:/usr/bin:/bin",
                        "-p", "WorkingDirectory=/home/bars-exec",
                        "-p", "NoNewPrivileges=yes", "-p", "ProtectSystem=strict", "-p", "PrivateTmp=yes",
                        "-p", "ReadWritePaths=/home/bars-exec", "-p", "InaccessiblePaths=/etc/box",
                        "-p", "RuntimeMaxSec=5400", "-p", "MemoryMax=5G", "-p", "Nice=5",
                        "-p", "Environment=NODE_OPTIONS=--max-old-space-size=4096",
                        "/opt/box-agent/bin/verify-pr", str(queue[0])], capture_output=True, text=True)
    log(f"verify launched for {queue[0].stem}" if r.returncode == 0 else f"verify launch failed: {r.stderr[:200]}")


def main():
    JOBS.mkdir(parents=True, exist_ok=True)
    verify_next()
    subprocess.run(["chown", "bars-exec:bars-exec", str(JOBS)])
    ARCHIVE.mkdir(parents=True, exist_ok=True)
    for job in running():
        collect(job)
    if PAUSE.exists():
        try:
            until = datetime.datetime.fromisoformat(PAUSE.read_text().strip())
        except ValueError:
            until = None
        if until and until > datetime.datetime.now(datetime.timezone.utc):
            log(f"paused for the Claude usage limit until {until:%H:%M} UTC; nothing launched")
            return
        PAUSE.unlink(missing_ok=True)
    lv, active = level(), len(running())
    if active >= lv:
        log(f"level {lv}, {active} running; nothing launched")
        return
    free_gb = shutil.disk_usage("/").free / 1e9
    if free_gb < MIN_FREE_GB:
        log(f"only {free_gb:.1f} GB free (floor {MIN_FREE_GB}); nothing launched")
        return
    avail_gb = int(next(l for l in open("/proc/meminfo") if l.startswith("MemAvailable")).split()[1]) / 1e6
    if avail_gb < float(os.environ.get("BOX_AGENT_MIN_MEM_GB", "3.5")):
        log(f"only {avail_gb:.1f} GB memory available; nothing launched")
        return
    busy = {d.name for d in JOBS.iterdir() if d.is_dir()}
    for t in eligible():
        if active >= lv:
            break
        if t["id"] in busy:
            continue
        if launch(t):
            active += 1
    if active == len(running()) and active == 0:
        log("no eligible ticket")


if __name__ == "__main__":
    if os.geteuid() != 0:
        sys.exit("run as root (it launches the sandboxed agent with systemd-run)")
    if "--list" in sys.argv:  # show what would be eligible; claims nothing
        for t in eligible():
            print(t["id"], t.get("lane"), "|", (t.get("title") or "")[:90])
        print(f"level={level()} running={len(running())} free_gb={shutil.disk_usage('/').free / 1e9:.1f}")
        sys.exit(0)
    main()
