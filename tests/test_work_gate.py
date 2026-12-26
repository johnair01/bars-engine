"""The board gate: no claim, no acting; the engine names the next move; a skipped log is sent back twice."""
import importlib.util
import io
import json
from pathlib import Path

import pytest

SPEC = importlib.util.spec_from_file_location(
    "work_gate", Path(__file__).resolve().parents[1] / "council" / "tools" / "work_gate.py")
gate = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(gate)


class Board:
    def __init__(self):
        self.up, self.ticket, self.moves, self.calls = True, None, [], 0

    def __call__(self, tool, args):
        self.calls += 1
        if not self.up:
            return None
        if tool == "loop_status":
            assert args["by"] == "chat-s1"
            return {"loops": [{"ticketId": self.ticket, "claimStatus": "active"}] if self.ticket else []}
        return {"next": "openUp", "needs": ["cites"], "frames": [{"moves": list(self.moves)}]}


@pytest.fixture
def board(monkeypatch, tmp_path):
    monkeypatch.setenv("WORK_GATE_STATE_DIR", str(tmp_path))
    fake = Board()
    monkeypatch.setattr(gate, "board", fake)
    return fake


def fire(name, **more):
    return gate.EVENTS[name]({"hook_event_name": name, "session_id": "s1", **more})


def tool(name, **args):
    said = fire("PreToolUse", tool_name=name, tool_input=args)
    return (said or {}).get("hookSpecificOutput", {}).get("permissionDecision", "open")


LIVE = {"files": [{"path": "farm/bridge.js"}]}


def test_no_claim_refuses_acting_and_says_the_way_back(board):
    said = fire("UserPromptSubmit", prompt="go")["hookSpecificOutput"]["additionalContext"]
    assert 'work_begin with by "chat-s1"' in said
    assert tool("mcp__Council-board__put_live_files", **LIVE) == "deny"
    assert tool("Bash", command="cd x && git push origin y") == "deny"
    assert tool("Edit", file_path=__file__) == "deny"


def test_reading_candidates_and_scratch_stay_open_without_a_board_call(board, tmp_path):
    assert tool("Bash", command="git log -3 && ls") == "open"
    assert tool("Write", file_path=str(tmp_path / "note.py")) == "open"
    assert tool("mcp__Council-board__put_live_files", files=[{"path": "farm/candidate/bridge.js"}]) == "open"
    assert board.calls == 0


def test_a_mixed_publish_is_not_a_candidate_publish(board):
    assert tool("mcp__b__put_live_files", files=[{"path": "f/candidate/a.js"}, {"path": "f/a.js"}]) == "deny"


def test_a_claim_opens_the_gate_and_the_engine_names_the_move(board):
    board.ticket = "t1"
    said = fire("UserPromptSubmit", prompt="go")["hookSpecificOutput"]["additionalContext"]
    assert "you hold t1" in said and "next move Open Up" in said
    assert tool("mcp__Council-board__put_live_files", **LIVE) == "open"


def test_acting_without_a_log_is_sent_back_twice_then_told_to_the_owner(board):
    board.ticket = "t1"
    fire("UserPromptSubmit", prompt="go")
    tool("Edit", file_path=__file__)
    assert fire("Stop")["decision"] == "block"
    assert fire("Stop")["decision"] == "block"
    last = fire("Stop")
    assert "decision" not in last and "logged no move after 2 reminders" in last["systemMessage"]


def test_a_logged_move_ends_the_turn(board):
    board.ticket = "t1"
    fire("UserPromptSubmit", prompt="go")
    tool("Edit", file_path=__file__)
    board.moves.append("openUp")
    assert fire("Stop")["systemMessage"].startswith("Board: t1, next move Open Up")


def test_board_down_asks_before_publishing_and_warns_on_an_edit(board):
    board.up = False
    assert tool("mcp__Council-board__put_live_files", **LIVE) == "ask"
    assert "unchecked" in fire("PreToolUse", tool_name="Edit", tool_input={"file_path": __file__})["systemMessage"]
    assert "not reached" in fire("Stop")["systemMessage"]


def test_the_owner_can_open_it_for_one_prompt(board):
    fire("UserPromptSubmit", prompt="Just fix the typo, no ticket")
    assert tool("Edit", file_path=__file__) == "open"
    fire("UserPromptSubmit", prompt="and the next one")
    assert tool("Edit", file_path=__file__) == "deny"


def test_a_crash_is_said_out_loud(board, monkeypatch, capsys):
    monkeypatch.setattr(gate, "look", lambda s: 1 / 0)
    monkeypatch.setattr("sys.stdin", io.StringIO(json.dumps({"hook_event_name": "Stop", "session_id": "s1"})))
    monkeypatch.setitem(gate.EVENTS, "Stop", gate.on_stop)
    assert gate.main(["x", "--hook"]) == 0
    assert "failed and checked nothing" in json.loads(capsys.readouterr().out)["systemMessage"]


def test_install_is_repeatable_keeps_other_hooks_and_comes_out_clean(monkeypatch, tmp_path):
    monkeypatch.setenv("HOME", str(tmp_path))
    path = tmp_path / ".claude" / "settings.json"
    path.parent.mkdir()
    other = {"hooks": {"Stop": [{"hooks": [{"type": "command", "command": "other"}]}]}}
    path.write_text(json.dumps(other))
    gate.settings(True)
    gate.settings(True)
    made = json.loads(path.read_text())["hooks"]
    assert len(made["Stop"]) == 2 and len(made["PreToolUse"]) == 1
    gate.settings(False)
    assert json.loads(path.read_text()) == other
