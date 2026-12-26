"""The board gate: no claim, no acting; the engine names the next move; a tool is not set down while a plot waits."""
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
        self.up, self.ticket, self.moves, self.calls, self.equip, self.next = True, None, [], 0, None, "openUp"
        self.saved = []

    def __call__(self, tool, args):
        self.calls += 1
        if not self.up:
            return None
        if tool == "post_board_docs":
            self.saved.append(args["docs"][0])
            return {"written": [1], "refused": []}
        if tool == "loop_status":
            assert args["by"] == "chat-s1"
            return {"loops": [{"ticketId": self.ticket, "claimStatus": "active"}] if self.ticket else [],
                    **({"equip": self.equip} if self.equip else {})}
        return {"next": self.next, "needs": ["cites"], "frames": [{"moves": list(self.moves)}]}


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


def test_a_command_that_only_mentions_publishing_is_open(board):
    for command in ("grep -rn put_live_files src", "git log --grep push", "git show HEAD | grep commit"):
        assert tool("Bash", command=command) == "open", command
    for command in ("python3 -c \"call('put_live_files', {})\"", "curl -d '{\"name\":\"put_live_files\"}' x",
                    "git -C /x push", "git -c a=b commit -m y"):
        assert tool("Bash", command=command) == "deny", command


def test_stopping_with_a_move_to_do_is_sent_back_twice_then_told_to_the_owner(board):
    board.ticket = "t1"
    fire("UserPromptSubmit", prompt="go")
    assert fire("Stop")["decision"] == "block"
    assert fire("Stop")["decision"] == "block"
    last = fire("Stop")
    assert "decision" not in last and "stopped anyway, after 2 reminders" in last["systemMessage"]


def test_a_logged_move_starts_the_count_again_up_to_eight(board):
    board.ticket = "t1"
    fire("UserPromptSubmit", prompt="go")
    for n in range(8):
        assert fire("Stop")["decision"] == "block", n
        board.moves.append("m")
    assert "after 8 reminders" in fire("Stop")["systemMessage"]


def test_a_finished_round_ends_the_turn(board):
    board.ticket, board.next = "t1", "returned"
    fire("UserPromptSubmit", prompt="go")
    assert fire("Stop")["systemMessage"].startswith("Board: t1")


PLOT = {"ticketId": "t2", "title": "Dry plot", "why": "Beside it.",
        "call": {"tool": "work_begin", "args": {"ticketId": "t2", "by": "chat-s1"}}}


def test_empty_hands_beside_a_ready_plot_are_sent_to_pick_it_up(board):
    board.equip = {"last": {"ticketId": "t1", "how": "put down", "exit": "next-move"}, "next": PLOT}
    assert "Pick up t2" in fire("UserPromptSubmit", prompt="go")["hookSpecificOutput"]["additionalContext"]
    said = fire("Stop")
    assert said["decision"] == "block" and '"ticketId": "t2"' in said["reason"]


def test_the_exits_let_the_turn_end(board):
    for equip in ({"last": {"ticketId": "t1", "how": "put down", "exit": "no-energy"}, "next": PLOT},
                  {"last": {"ticketId": "t1", "how": "finished", "exit": None}, "next": None}, None):
        board.equip = equip
        fire("UserPromptSubmit", prompt="go")
        assert "decision" not in fire("Stop")
    board.equip = {"last": {"ticketId": "t1", "how": "dropped", "exit": None}, "next": PLOT}
    fire("UserPromptSubmit", prompt="just talk, no ticket")
    assert "decision" not in fire("Stop")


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


def test_each_miss_is_counted_and_the_day_is_saved_once_a_working_turn(board):
    fire("UserPromptSubmit", prompt="what is this?")
    fire("Stop")
    assert not board.saved  # a turn of talk is not a working turn
    fire("UserPromptSubmit", prompt="go")
    tool("Edit", file_path=__file__)
    board.ticket = "t1"
    tool("Edit", file_path=__file__)
    fire("Stop"), fire("Stop"), fire("Stop")
    day = board.saved[-1]["data"]
    assert board.saved[-1]["docId"].startswith("gate-day-") and board.saved[-1]["docId"].endswith("chat-s1")
    assert [day[k] for k in ("working", "refused", "sentBack", "stoppedAnyway", "backOnPath")] == [1, 1, 2, 1, 1]
    assert [e["event"] for e in day["events"]] == ["refused", "sentBack", "sentBack", "stoppedAnyway", "backOnPath"]
    board.next = "returned"
    fire("UserPromptSubmit", prompt="again")
    fire("Stop")
    assert len(board.saved) == 2 and board.saved[-1]["data"]["working"] == 2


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
