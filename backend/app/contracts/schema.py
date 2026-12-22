"""JSON Schema export. `python -m app.contracts.schema` rewrites the committed files; `--check` fails on drift."""
from __future__ import annotations

import json
import sys
from pathlib import Path

from pydantic import BaseModel

from .campaign import Campaign
from .contract import DesignContract, EffectiveContract, SurfaceBinding
from .findings import Finding
from .look import Answer, Look
from .raise_awareness import Quest
from .stages import StageLog
from .terms import Registry

DIR = Path(__file__).parent / "schema"
MODELS: dict[str, type[BaseModel]] = {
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
}


def render(model: type[BaseModel]) -> str:
    return json.dumps(model.model_json_schema(), indent=2, sort_keys=True) + "\n"


def main(argv: list[str]) -> int:
    check = "--check" in argv
    bad = 0
    for name, model in MODELS.items():
        path, text = DIR / f"{name}.schema.json", render(model)
        if check:
            if not path.exists() or path.read_text() != text:
                print(f"drift: {path.name}")
                bad += 1
        else:
            DIR.mkdir(exist_ok=True)
            path.write_text(text)
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
