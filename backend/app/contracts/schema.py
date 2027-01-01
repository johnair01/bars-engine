"""JSON Schema export. `python -m app.contracts.schema` rewrites the committed files; `--check` fails on drift."""
from __future__ import annotations

import json
import sys
from pathlib import Path

from pydantic import BaseModel

from .campaign import Campaign
from .card_moves import CardPlay
from .contract import DesignContract, EffectiveContract, SurfaceBinding
from .findings import Finding
from .go_turns import GoResult, GoTurn
from .look import Answer, Look
from .ouroboros_turn import QuestionResult
from .raise_awareness import Quest
from .stages import StageLog
from .terms import Registry

DIR = Path(__file__).parent / "schema"
MODELS: dict[str, type[BaseModel]] = {
    "go-turn": GoTurn,
    "go-result": GoResult,
    "design-contract": DesignContract,
    "surface-binding": SurfaceBinding,
    "effective-contract": EffectiveContract,
    "stage-log": StageLog,
    "finding": Finding,
    "look": Look,
    "look-answer": Answer,
    "term-registry": Registry,
    "campaign": Campaign,
    "raise-awareness-quest": Quest,
    "card-play": CardPlay,
    "ouroboros-question-result": QuestionResult,
}
# The card's shape sits with the other move shapes the board reads, at the repo root.
MOVES_DIR = Path(__file__).resolve().parents[3] / "schemas" / "moves"
HOME: dict[str, Path] = {"card-play": MOVES_DIR}


def path_of(name: str) -> Path:
    return HOME.get(name, DIR) / f"{name}.schema.json"


def render(model: type[BaseModel]) -> str:
    return json.dumps(model.model_json_schema(), indent=2, sort_keys=True) + "\n"


HOME.update({"go-turn": MOVES_DIR, "go-result": MOVES_DIR})


def main(argv: list[str]) -> int:
    check = "--check" in argv
    bad = 0
    for name, model in MODELS.items():
        path, text = path_of(name), render(model)
        if check:
            if not path.exists() or path.read_text() != text:
                print(f"drift: {path.name}")
                bad += 1
        else:
            path.parent.mkdir(exist_ok=True)
            path.write_text(text)
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
