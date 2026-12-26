"""Ask the board before acting: a chat that holds no claim cannot publish, push or edit a repo file.

Wendell, 2026-12-26: "Why aren't hooks being made or being respected? What it costs to force all chats to look at the
server and follow through its deterministic flows before going off". On that day two chats, hours apart, told him five
moves they had written themselves. The board refuses a bad move, but only when a chat calls it, so this gate calls it.

    python3 council/tools/work_gate.py --hook      Claude Code hook (stdin JSON)
    python3 council/tools/work_gate.py --install   write the hook into ~/.claude/settings.json (user level)
    python3 council/tools/work_gate.py --remove    take it out again

Why user level: a session with several repositories starts in their parent folder and loads none of the repositories'
.claude/settings.json hooks. The environment's setup script can run --install, and then every cloud chat has the gate.

What it does on each event:

    UserPromptSubmit   reads this chat's claim (loop_status) and the engine's answer (next_move), and puts both in front
                       of the chat before it thinks. With no claim it gives the exact work_begin call.
    PreToolUse         an acting call with no live claim is refused, and the refusal carries the way back. Reading,
                       searching, board calls and the scratchpad are always open.
    Stop               shows the owner the engine's own answer beside the chat's words, whatever the chat said. If the
                       chat acted this turn and logged no move, it is sent back with the next move, at most twice.

The board's record decides; nothing here reads prose. A chat is known by its session id, so the name it claims under is
the name this file prints, and a scripted board call counts the same as a tool call.

Design choices (mine, open to change): two send-backs, then the turn ends and the owner is told; when the board cannot
be reached, publishing and pushing ask the owner and repo edits go ahead with a warning; the owner's words "no ticket"
open the gate for that one prompt.

A hook that dies is silent by default (exit 1 lets the call through), and that is the failure other people report most.
So any error here is printed for the owner, and Stop always prints one "Board:" line: no line means no gate.

Known holes: a Bash command that writes a file or publishes through a script this list does not name. The closing lock
for publishing is on the server (ticket cmy3r4ept0t249o99mx33q8jn), where no chat can route around it.
"""
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path

URL = os.environ.get("WORK_GATE_URL", "https://bars-engine.vercel.app/api/mcp")
MAX_SENDS = 2
OUTWARD = re.compile(r"(put_live_files|remove_live_file|publish_files|publish_version|edit_version|put_kit_files)$")
EDITS = {"Edit", "Write", "NotebookEdit"}
BASH_OUT = re.compile(r"\bgit\b[^\n;&|]*\b(push|commit)\b|put_live_files|put_kit_files|/pulls\b[^\n]*(-X|-f|--method)")
MATCHER = "Bash|Edit|Write|NotebookEdit|mcp__.*(put_live_files|remove_live_file|publish_files|publish_version|edit_version|put_kit_files)"
NAMES = {"wakeUp": "Wake Up", "openUp": "Open Up", "cleanUp": "Clean Up", "growUp": "Grow Up", "showUp": "Show Up"}


def board(tool, args):
    """One board call. None when the board cannot be reached; a refusal comes back as {'refused': text}."""
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": tool, "arguments": args}})
    run = subprocess.run(
        ["curl", "-s", "-m", "8", "-X", "POST", URL, "-H", "content-type: application/json", "-H",
         "accept: application/json, text/event-stream", "-H", "authorization: Bearer injected-by-proxy",
         "--data-binary", "@-"], input=body, capture_output=True, text=True)
    text = run.stdout.strip()
    if text.startswith(("event:", "data:")):
        text = next((x[5:] for x in text.splitlines() if x.startswith("data:")), "")
    try:
        said = json.loads(text)["result"]["content"][0]["text"]
    except (ValueError, KeyError, IndexError, TypeError):
        return None
    try:
        return json.loads(said)
    except ValueError:
        return {"refused": said[:300]}


def chat_name(session):
    return "chat-" + re.sub(r"[^a-z0-9]", "", (session or "unknown").lower())[:12]


def look(session):
    """(reached, claim, engine): this chat's live claim and the engine's next move on it."""
    loops = board("loop_status", {"by": chat_name(session)})
    if not loops or "loops" not in loops:
        return False, None, None
    claim = next((x for x in loops["loops"] if x.get("claimStatus") == "active"), None)
    return True, claim, board("next_move", {"ticket": claim["ticketId"]}) if claim else None


# One small file per session: what happened this turn. The claim itself is never kept here; the board holds it.

def _file(session):
    root = Path(os.environ.get("WORK_GATE_STATE_DIR") or Path(tempfile.gettempdir()) / "work-gate")
    root.mkdir(parents=True, exist_ok=True)
    return root / (chat_name(session) + ".json")


def _load(session):
    try:
        return json.loads(_file(session).read_text())
    except (OSError, ValueError):
        return {}


def _save(session, state):
    _file(session).write_text(json.dumps(state))


def step(engine):
    if not engine or "next" not in engine:
        return "the engine gave no answer"
    move = NAMES.get(engine["next"], engine["next"] or "none, the round is complete")
    needs = ", ".join(engine.get("needs") or [])
    return "next move %s%s" % (move, " (it must carry: %s)" % needs if needs else "")


def way_back(session):
    return ("The way back: 1) find the ticket (list_tickets, whats_next) or post one; 2) work_begin with by \"%s\"; "
            "3) next_move on it; 4) do that move and log it with log_move. If work is already done, log it now and say "
            "in the record that it was done first." % chat_name(session))


def acting(tool, args):
    """'out' for a call that leaves this machine, 'edit' for a repo file, '' for everything else."""
    if OUTWARD.search(tool or ""):
        paths = [str(f.get("path") or f.get("as") or "") for f in args.get("files") or [] if isinstance(f, dict)]
        return "" if paths and all("/candidate/" in p for p in paths) and "live" in tool else "out"
    if tool == "Bash":
        return "out" if BASH_OUT.search(args.get("command") or "") else ""
    if tool in EDITS:
        path = Path(args.get("file_path") or args.get("notebook_path") or "/")
        return "edit" if any((p / ".git").exists() for p in path.parents) else ""
    return ""


def moves(engine):
    return sum(len(f.get("moves") or []) for f in (engine or {}).get("frames") or [])


def on_prompt(event):
    session = event.get("session_id")
    reached, claim, engine = look(session)
    free = bool(re.search(r"\bno ticket\b", event.get("prompt") or "", re.I))
    _save(session, {"acted": 0, "sent": 0, "free": free, "moves": moves(engine),
                    "ticket": claim["ticketId"] if claim else None})
    if not reached:
        said = "Board gate: the board could not be reached. Say so; do not name a next move for it."
    elif claim:
        said = "Board gate: you hold %s. The engine says: %s. Name no other move as next." % (
            claim["ticketId"], step(engine))
    else:
        said = ("Board gate: this chat holds no ticket. Reading and answering are open; publishing, pushing and repo "
                "edits are refused until it does. " + way_back(session))
    return {"hookSpecificOutput": {"hookEventName": "UserPromptSubmit", "additionalContext": said}}


def on_tool(event):
    session = event.get("session_id")
    kind = acting(event.get("tool_name"), event.get("tool_input") or {})
    if not kind:
        return None
    state = _load(session)
    if not state.get("free") and time.time() - state.get("seen", 0) > 60:  # one check a minute is enough
        reached, claim, _ = look(session)
        if reached and not claim:
            return {"hookSpecificOutput": {
                "hookEventName": "PreToolUse", "permissionDecision": "deny",
                "permissionDecisionReason": "This chat holds no ticket, so this was refused. " + way_back(session)}}
        if not reached and kind == "out":
            return {"hookSpecificOutput": {
                "hookEventName": "PreToolUse", "permissionDecision": "ask",
                "permissionDecisionReason": "The board could not be reached to check this chat's ticket."}}
        if reached:
            state["seen"] = time.time()
            state["ticket"] = claim["ticketId"]
    state["acted"] = state.get("acted", 0) + 1
    _save(session, state)
    return None if state.get("seen") or state.get("free") else {
        "systemMessage": "Board gate: the board could not be reached; a repo edit went ahead unchecked."}


def on_stop(event):
    session = event.get("session_id")
    state = _load(session)
    reached, claim, engine = look(session)
    if not reached:
        return {"systemMessage": "Board: not reached, so nothing here was checked against it."}
    if not claim:
        return {"systemMessage": "Board: this chat holds no ticket. Any next move it named is its own idea."}
    logged = moves(engine) - state.get("moves", 0) if state.get("ticket") == claim["ticketId"] else moves(engine)
    line = "Board: %s, %s." % (claim["ticketId"], step(engine))
    if state.get("acted") and logged <= 0 and not state.get("free"):
        if state.get("sent", 0) < MAX_SENDS:
            state["sent"] = state.get("sent", 0) + 1
            _save(session, state)
            return {"decision": "block", "reason": (
                "You acted this turn and logged no move. The engine says: %s. Log the work that was done, or release "
                "the ticket with the reason and what it waits on, then finish your answer." % step(engine))}
        line += " This chat acted and logged no move after %d reminders." % MAX_SENDS
    return {"systemMessage": line}


EVENTS = {"UserPromptSubmit": on_prompt, "PreToolUse": on_tool, "Stop": on_stop}


def settings(add):
    path = Path(os.path.expanduser("~/.claude/settings.json"))
    data = json.loads(path.read_text()) if path.exists() else {}
    hooks = data.setdefault("hooks", {})
    command = 'python3 "%s" --hook' % Path(__file__).resolve()
    for name in EVENTS:
        kept = [g for g in hooks.get(name, []) if not any("work_gate.py" in h.get("command", "") for h in g["hooks"])]
        if add:
            group = {"hooks": [{"type": "command", "command": command, "timeout": 30}]}
            if name == "PreToolUse":
                group["matcher"] = MATCHER
            kept.append(group)
        hooks[name] = kept
        if not kept:
            del hooks[name]
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=1))
    print("%s %s" % ("installed in" if add else "removed from", path))


def main(argv):
    if argv[1:] == ["--install"] or argv[1:] == ["--remove"]:
        settings(argv[1] == "--install")
        return 0
    if argv[1:] != ["--hook"]:
        print(__doc__)
        return 2
    try:
        event = json.load(sys.stdin)
        handler = EVENTS.get(event.get("hook_event_name"))
        said = handler(event) if handler else None
        if said:
            print(json.dumps(said))
    except Exception as error:  # a broken gate must not break the turn, and must not be silent either
        print(json.dumps({"systemMessage": "Board gate failed and checked nothing: %s" % error}))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
