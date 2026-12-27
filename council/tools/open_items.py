"""Hold a report that ends in a list of undone work until every item on the list names how it ends.

Wendell, 2026-12-25: "This should trigger another loop". A worker's list headed "Not done", "Not tested", "Left out"
or "Limits" is a work list. Each item on it must end in one of four states before the session or worker stops:

    done, with the evidence
    blocked, naming the blocker and the ticket or record that holds it
    out of the ask, with the reason
    Wendell's own decision, named as his

Ticket cmy2780tz0rbt9o99zh4uzq8l asks for the same rule inside log_move. This file is the part that works before that
ships; the four states above are that ticket's four states.

    python3 council/tools/open_items.py <report.txt>     check a text file; exit 1 and list the open items, or exit 0
    python3 council/tools/open_items.py --rule           print the rule every worker is given at its start
    python3 council/tools/open_items.py --hook           Claude Code hook (stdin JSON), wired in .claude/settings.json

What the hook does on each event (https://code.claude.com/docs/en/hooks, read 2026-12-25):

    Stop, SubagentStop        reads last_assistant_message; an open item answers {"decision": "block", "reason": ...}
    PreToolUse on             reads tool_input.message, the report a worker hands back; an open item answers
      SubagentHandback        permissionDecision "deny" with the same reason (since Claude Code 2.1.271 a worker's report
                              travels in this call, and SubagentStop sees only its closing text)
    SubagentStart             adds RULE to the worker's context before its first prompt (additionalContext)

Loop guard, so the three-strikes rule holds: the gate blocks one session or worker at most twice in a row. The third
stop goes through and the owner sees that three tries were used. The count lives in a small file under the system temp
folder, keyed by session and agent id, and starts again at each new prompt from the owner (prompt_id). stop_hook_active
is read only as a floor for that count: if the file is lost while a hook is already continuing the turn, the count
starts at one, never at zero.

It is a heuristic. Known misses:
    - open work told in a paragraph with no heading ("I did not test the phone load.")
    - a heading outside HEADS (the list below is what is known today)
    - a list inside a table or a code fence (fenced text is skipped, so a pasted log cannot trip the gate)
    - an item that names a ticket id the board does not hold: the id's shape is checked, the board is not asked
    - "blocked by <name>" passes without a ticket beside it; log_move will be the stricter check
    - a "done" item is taken at its word when it shows a commit, a test, a picture or a log; nothing opens the evidence
    - a plain lead-in with a comma, a pronoun or "is"/"was" before its colon reads as a sentence
    - a report split across two messages: only the last message is read
Any error exits 0 with no output (a hook must never break a turn).
"""
import json
import os
import re
import sys
import tempfile
from pathlib import Path

MAX_BLOCKS = 2  # two blocks, then the third stop goes through: three tries at one report

RULE = (
    "Worker rule (Wendell, 2026-12-25). Finish each item, or name its blocker and the ticket that holds it. "
    "\"Not done\" alone is not a legal last line: mark what is out of the ask, and what is his decision. "
    "Search the board before building what may exist. Look at every picture before judging it. "
    "Three failed tries at one approach, then stop and report the failure."
)

# Headings and lead-ins that open a list of undone work. Longest first, so "bad news and limits" wins over "limits".
HEADS = [
    "bad news and limits", "bad news", "what still fails", "what still does not work", "what is still not done",
    "still not done", "still fails", "still failing", "still open", "not done", "not tested", "not checked",
    "not verified", "not built", "not fixed", "not covered", "untested", "unverified", "left out", "left undone",
    "skipped", "known limits", "limits", "limitations", "did not", "didn't", "could not", "couldn't",
    "caveats", "follow-ups", "follow ups", "followups", "todo", "to do", "gaps", "open questions", "open items",
    "leftovers", "left over",
]
_HEAD = re.compile(r"^(?:%s)\b" % "|".join(re.escape(h) for h in HEADS), re.I)
_BULLET = re.compile(r"^(\s*)(?:[-*+•·‣◦–—]|\d{1,2}[.)])\s+(.*)$")
_EMPTY_ITEM = re.compile(r"^(?:none|nothing|n/a|no items?)\b", re.I)

# The four end states, as an item can show them.
_TICKET = re.compile(r"\bcm[a-z0-9]{20,}\b")
_RECORD = re.compile(
    r"#\d+|/pull/\d+|\b(?:pull request|pr|issue)\s*#?\d+"
    r"|\b(?:record|row|ticket|bar|card|look)\s+`?(?=[\w-]*[\d-])[\w-]{4,}", re.I)
_BLOCKED = re.compile(r"\b(?:blocked (?:by|on)|waits (?:on|for)|waiting (?:on|for))\s+\S{2,}", re.I)
_OUT = re.compile(r"\bout(?:side)? of (?:the |this |your |his )?(?:ask|scope|brief)\b\W+\w+", re.I)
_HIS = re.compile(
    r"\b(?:his|your|wendell'?s|the owner'?s) (?:own )?(?:decision|call|ruling|judg(?:e)?ment)\b"
    r"|\byours to (?:judge|decide|rule|choose|answer)\b|\bonly (?:you|he|wendell|the owner) can\b"
    r"|\b(?:for|up to) (?:you|him|wendell|the owner) to (?:judge|decide|rule|choose)\b", re.I)
_DONE = re.compile(
    r"\b(?:done|fixed|finished|shipped|now passes)\b.*"
    r"(?:\bcommit\b|\b[0-9a-f]{7,40}\b|\btests?\b|\bpicture|\bscreenshot|\.png\b|\blog\b|\bpass(?:es|ed)\b)", re.I)


def end_state(item):
    """Which of the four end states the item names, or '' when it names none."""
    text = item.replace("\u2019", "'")
    if _HIS.search(text):
        return "his decision"
    if _OUT.search(text):
        return "out of the ask"
    if _TICKET.search(text) or _RECORD.search(text) or _BLOCKED.search(text):
        return "blocked"
    if _DONE.search(text):
        return "done"
    return ""


def _plain(line):
    """A line without its markdown dress: quote marks, heading hashes, bullet, bold and italic marks."""
    line = re.sub(r"^\s*(?:>\s*)+", "", line)
    bullet = _BULLET.match(line)
    if bullet:
        line = bullet.group(2)
    line = re.sub(r"^\s*#{1,6}\s*", "", line)
    return re.sub(r"[*_`]+", "", line).strip().strip("\"'\u201c\u201d").strip()


# Words that make the text before a colon a sentence, such as "Gaps in the boards are fixed: ...", and not a lead-in.
_SENTENCE = re.compile(r",|\b(?:i|we|you|he|she|it|they|is|are|was|were|because)\b", re.I)


def _heading(raw):
    """(title, inline item) when the line opens a list of undone work, else None."""
    plain = _plain(raw)
    found = _HEAD.match(plain)
    if not found:
        return None
    rest = plain[found.end():]
    title = plain[:found.end()]
    dressed = bool(re.match(r"^\s*(?:>\s*)*(?:#{1,6}\s|\*\*|__)", raw))
    if ":" in rest[:60]:
        more, _, inline = rest.partition(":")
        if dressed or not _SENTENCE.search(more):
            return (title + more).strip(), inline.strip()
    if not rest.strip(" .") or (dressed and len(plain) <= 80):
        return plain.rstrip(" ."), ""
    return None  # a sentence that only starts with the words, such as "Did not see a plain phone load."


def open_item_lists(text):
    """Every list of undone work in the text: [(heading, [item, ...]), ...]. Fenced code is skipped."""
    lines, fenced = [], False
    for line in text.replace("\r\n", "\n").split("\n"):
        if line.strip().startswith("```"):
            fenced = not fenced
            continue
        lines.append("" if fenced else re.sub(r"^\s*(?:>\s?)+", "", line))
    found, i = [], 0
    while i < len(lines):
        head = _heading(lines[i]) if lines[i].strip() else None
        if not head:
            i += 1
            continue
        title, inline = head
        own = _BULLET.match(lines[i])
        floor = len(own.group(1)) if own else -1  # a heading that is itself a bullet owns only deeper bullets
        items = [inline] if inline else []
        j, bulleted, blanks = i + 1, False, 0
        while j < len(lines):
            line = lines[j]
            if not line.strip():
                blanks += 1
                if blanks > 1 or (items and not bulleted):
                    break
                j += 1
                continue
            bullet = _BULLET.match(line)
            if bullet and len(bullet.group(1)) > floor and not _heading(line):
                if items and not bulleted and not inline:
                    break
                items.append(bullet.group(2).strip())
                bulleted = True
            elif bulleted:
                if blanks or not line.startswith((" ", "\t")):
                    break
                items[-1] += " " + line.strip()  # a wrapped bullet
            elif inline or _heading(line) or bullet:
                break
            else:
                items.append(line.strip())  # plain lines under the heading, one item each
            blanks = 0
            j += 1
        items = [it for it in (_plain(x) for x in items) if it and not _EMPTY_ITEM.match(it)]
        if items:
            found.append((title, items))
        i = j
    return found


def open_items(text):
    """The items that name no end state: [(heading, item), ...]. Empty means the report may stand."""
    return [(title, item) for title, items in open_item_lists(text or "") for item in items if not end_state(item)]


def _short(item, limit=160):
    return item if len(item) <= limit else item[:limit - 1].rstrip() + "…"


def reason(items, block_number):
    """What the session or worker is told when its stop is refused."""
    heads = sorted({title for title, _ in items})
    out = ["Open items gate (council/tools/open_items.py). This report cannot stand yet: %d item%s under \"%s\" "
           "name%s no end state." % (len(items), "" if len(items) == 1 else "s", "\", \"".join(heads),
                                    "s" if len(items) == 1 else "")]
    out += ["  %d. %s" % (n, _short(item)) for n, (_, item) in enumerate(items, 1)]
    out.append("A list of undone work is a work list. Work each item you can reach now. Then write the list again, and "
               "end every item in one of four states: done, with the evidence; blocked, naming the blocker and the "
               "ticket or record that holds it (post the ticket if none exists); out of the ask, with the reason; or "
               "Wendell's own decision, named as his.")
    out.append("This is refusal %d of %d. After %d the report goes through as it stands and he is told three tries "
               "were used." % (block_number, MAX_BLOCKS, MAX_BLOCKS))
    return "\n".join(out)


RELEASED = ("Open items gate: three tries were used and %d item%s still name%s no end state. The report went through "
            "as it stands (three-strikes rule). The open list is a work list for the session that reads it.")


# The loop guard: one small file per session and agent.

def state_dir():
    return Path(os.environ.get("OPEN_ITEMS_STATE_DIR") or Path(tempfile.gettempdir()) / "open-items-gate")


def _state_file(session, agent):
    key = re.sub(r"[^A-Za-z0-9_.-]", "_", "%s__%s" % (session or "no-session", agent or "main"))[:180]
    return state_dir() / (key + ".json")


def _read(path, prompt):
    try:
        state = json.loads(path.read_text())
    except (OSError, ValueError):
        return {"blocks": 0, "released": False, "prompt": prompt}
    if prompt and state.get("prompt") and state["prompt"] != prompt:
        return {"blocks": 0, "released": False, "prompt": prompt}  # the owner spoke again: a new count
    state.setdefault("blocks", 0)
    state.setdefault("released", False)
    state["prompt"] = prompt or state.get("prompt")
    return state


def _write(path, state):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(state))


def gate(text, session="", agent="", prompt="", continuing=False):
    """('pass' | 'block' | 'release', message). Blocks twice in a row for one session and agent, then releases."""
    path = _state_file(session, agent)
    state = _read(path, prompt)
    items = open_items(text)
    if not items:
        if state["blocks"] or state["released"]:
            _write(path, {"blocks": 0, "released": False, "prompt": state["prompt"]})
        return "pass", ""
    if state["released"]:
        return "pass", ""  # this report already used its three tries
    if continuing and state["blocks"] == 0:
        state["blocks"] = 1  # the file was lost mid-loop; never count a continued turn from zero
    if state["blocks"] >= MAX_BLOCKS:
        state["released"] = True
        _write(path, state)
        n = len(items)
        return "release", RELEASED % (n, "" if n == 1 else "s", "s" if n == 1 else "")
    state["blocks"] += 1
    _write(path, state)
    return "block", reason(items, state["blocks"])


def _last_text(path):
    """The last assistant text in a transcript, for a Claude Code too old to send last_assistant_message."""
    last = ""
    try:
        for line in Path(os.path.expanduser(path)).open(errors="replace"):
            if '"assistant"' not in line:
                continue
            message = json.loads(line).get("message") or {}
            if message.get("role") != "assistant":
                continue
            content = message.get("content")
            parts = [content] if isinstance(content, str) else [
                b.get("text", "") for b in content or [] if isinstance(b, dict) and b.get("type") == "text"]
            if "".join(parts).strip():
                last = "\n".join(parts)
    except (OSError, ValueError):
        pass
    return last


def hook(stdin):
    try:
        event = json.load(stdin)
        name = event.get("hook_event_name", "")
        if name == "SubagentStart":
            print(json.dumps({"hookSpecificOutput": {"hookEventName": "SubagentStart", "additionalContext": RULE}}))
            return 0
        if name == "PreToolUse":
            if event.get("tool_name") != "SubagentHandback":
                return 0
            text = (event.get("tool_input") or {}).get("message") or ""
        elif name in ("Stop", "SubagentStop"):
            text = event.get("last_assistant_message")
            if text is None:
                text = _last_text(event.get("agent_transcript_path") or event.get("transcript_path") or "")
        else:
            return 0
        verdict, message = gate(text, event.get("session_id", ""), event.get("agent_id", ""),
                                event.get("prompt_id", ""), bool(event.get("stop_hook_active")))
        if verdict == "release":
            print(json.dumps({"systemMessage": message}))
        elif verdict == "block" and name == "PreToolUse":
            print(json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny",
                                                     "permissionDecisionReason": message}}))
        elif verdict == "block":
            print(json.dumps({"decision": "block", "reason": message}))
    except Exception:
        pass
    return 0


def main(argv):
    if len(argv) > 1 and argv[1] == "--hook":
        return hook(sys.stdin)
    if len(argv) > 1 and argv[1] == "--rule":
        print(RULE)
        return 0
    if len(argv) < 2:
        print(__doc__.strip().split("\n\n")[0])
        print("usage: open_items.py <report.txt> | --rule | --hook")
        return 2
    text = sys.stdin.read() if argv[1] == "-" else Path(argv[1]).read_text(errors="replace")
    lists = open_item_lists(text)
    items = open_items(text)
    if not items:
        print("ok: %d list%s of undone work, every item names an end state" % (len(lists), "" if len(lists) == 1 else "s"))
        return 0
    for title, item in items:
        print("open  [%s]  %s" % (title, _short(item)))
    print("%d item%s name no end state: done with evidence, blocked with a ticket or record, out of the ask with the "
          "reason, or his decision." % (len(items), "" if len(items) == 1 else "s"))
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
