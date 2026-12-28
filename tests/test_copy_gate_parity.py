"""The writing checker lives twice: scripts/copy-scan.py before a push, src/lib/live/copy-gate.ts at publish. They must agree
on which villager may break which shape (Wendell, card villager-speech-checker-q-1: "Only the habits heard in lines I passed")."""
import importlib.util
import json
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("copy_scan", ROOT / "scripts/copy-scan.py")
scan = importlib.util.module_from_spec(spec)
spec.loader.exec_module(scan)
VOICES = json.loads((ROOT / "src/lib/story-quest/voices.json").read_text(encoding="utf-8"))["voices"]


def test_every_leave_is_proved_by_a_passed_line_that_has_the_shape():
    for v in VOICES.values():
        for s in v["pull"]["speech"]:
            assert s["proof"] in v["passed"]
            assert s["shape"] in {label for label, _ in scan._scan_text(s["proof"], [])}, (v["id"], s)


def test_leave_covers_a_villagers_own_line_and_nothing_else():
    line = next(s["proof"] for s in VOICES["tea"]["pull"]["speech"] if s["shape"] == "trailing and")
    assert scan.scan_text(line, []) == []
    assert scan.scan_text("You sit down, and then she pours the tea.", [])


def test_the_publish_gate_reads_the_same_leave():
    ts = (ROOT / "src/lib/live/copy-gate.ts").read_text(encoding="utf-8")
    assert "v.pull.speech" in ts
    labels = set(re.findall(r"label: '([^']+)'", ts)) | set(re.findall(r"/i, [\"']([^\"\n]+?)[\"']\]", ts))
    # A shape only the push check looks for (a fragment, a vague subject) needs no leave at publish.
    for v in VOICES.values():
        for s in v["pull"]["speech"]:
            assert s["shape"] in labels or s["shape"].startswith(("fragment", "no concrete")), s["shape"]
