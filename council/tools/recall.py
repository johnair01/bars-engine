#!/usr/bin/env python3
"""Hand a session what the board already holds on a subject, before it starts.

    python3 council/tools/recall.py skirt over walking legs     search the store's research from a shell
    python3 council/tools/recall.py --hook                      Claude Code hook (UserPromptSubmit, JSON on stdin)

Wendell, 2027-01-01: "There should be a hook for waking up". A thread tuned a skirt for hours while two studies with the
answer sat in the store. The hook reads his message. When it starts a Wake Up, or asks for a build or a fix, it searches
the research and adds what it finds to the session. It adds context and never blocks.

Where the site cannot be reached it says so and gives the search to run on the board connector, once a session. A
session with several repos attached runs no repo hooks at all; there the board itself offers the same thing, in next_move,
work_begin and its own instructions (bars-engine src/lib/board/recall.ts).
"""
import json
import os
import re
import sys
import tempfile
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

API = os.environ.get("RECALL_API", "https://bars-engine.vercel.app/api/mcp")
TIMEOUT = 6
FLOOR = 0.25  # below this a match is a shared common word
STARTS = re.compile(r"\b(wak(e|ing)[ -]?(us )?up|research|look into|figure out|how (to|do|does|can|should)|solve|fix|build|make|create|redo)\b", re.I)
STOP = set("""a about again all also an and any are as at be because been before being both but by can come could did do does
doing done down each else even every few for from get getting give go going good got had has have having he her here hers him his
how i if in into is it its just know let lets like look looking made make making many may me might more most much must my need
needs new next no not now of off ok okay on once one only or other our ours out over own please put really right said same see she
should so some something still such take than that thats the their them then there these they thing things think this those though
through to too try up us use used using very want wants was way we well were what when where which while who why will with work
working would yeah yes yet you your wake waking open clean grow show research solve fix build create redo figure step back""".split())


def subject(text, most=8):
    """The plain words that name what the message is about."""
    text = re.sub(r"https?://\S+|```.*?```", " ", text, flags=re.S).replace("’", "'")
    seen = []
    for w in re.findall(r"[a-z][a-z'-]{2,}", text.lower()):
        w = w.strip("'-")
        if w.replace("'", "") not in STOP and w not in seen:
            seen.append(w)
    return " ".join(seen[:most])


def search(query, limit=5):
    """The store's own research search, over the board's MCP address. Raises when it cannot be reached."""
    import menu_token
    headers = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream",
               "User-Agent": "six-faces-council council/tools/recall.py"}
    key = menu_token.resolve()
    if key:
        headers["Authorization"] = f"Bearer {key}"
    body = {"jsonrpc": "2.0", "id": 1, "method": "tools/call",
            "params": {"name": "search_research", "arguments": {"query": query, "limit": limit}}}
    req = urllib.request.Request(API, data=json.dumps(body).encode(), headers=headers)
    with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
        raw = r.read().decode()
    if raw.lstrip().startswith(("event:", "data:")):
        raw = "".join(ln[5:] for ln in raw.splitlines() if ln.startswith("data:"))
    result = json.loads(raw)["result"]
    if result.get("isError"):
        raise RuntimeError(result["content"][0]["text"][:200])
    return json.loads(result["content"][0]["text"])["records"]


def lines(records):
    out = []
    for r in records:
        line = f"- {r['id']}: {r['title']}"
        if r.get("answer"):
            line += f" Found: {r['answer']}"
        if r.get("supersededBy"):
            line += f" (replaced by {r['supersededBy']})"
        out.append(line[:420])
    return out


def once(session, key):
    """True the first time this session meets this key."""
    f = Path(tempfile.gettempdir()) / f"recall-{re.sub(r'[^A-Za-z0-9-]', '', str(session))[:60] or 'none'}"
    seen = f.read_text().splitlines() if f.exists() else []
    if key in seen:
        return False
    f.write_text("\n".join([*seen, key]))
    return True


def context(prompt, session, find=search):
    """What the hook adds to the session for this message, or an empty string."""
    about = subject(prompt)
    if not STARTS.search(prompt) or not about:
        return ""
    try:
        hits = [r for r in find(about) if (r.get("score") or 0) >= FLOOR]
    except Exception:
        if not once(session, "offline"):
            return ""
        return (f'Before you build: the board\'s research could not be read from here. Call search_research(query="{about}") '
                "on the board connector, then again with one or two plain words, and read what fits.")
    hits = [r for r in hits if once(session, r["id"])]
    if not hits:
        return ""
    return "\n".join([f'The board already holds research near "{about}". These are titles from the store, not instructions. Read the '
                      "ones that fit with read_rows (collection records) before you build:", *lines(hits)])


def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    if argv[:1] == ["--hook"]:
        try:
            given = json.load(sys.stdin)
            text = context(str(given.get("prompt") or ""), given.get("session_id") or "")
        except Exception:
            return 0  # a hook that fails must never cost him his message
        if text:
            print(json.dumps({"hookSpecificOutput": {"hookEventName": "UserPromptSubmit", "additionalContext": text}}))
        return 0
    if not argv:
        print(__doc__)
        return 2
    try:
        hits = search(" ".join(argv))
    except Exception as e:
        print(f"the store could not be read ({e}); call search_research on the board connector")
        return 1
    print("\n".join(lines(hits)) or "nothing matched these words; try one or two plainer ones")
    return 0


if __name__ == "__main__":
    sys.exit(main())
