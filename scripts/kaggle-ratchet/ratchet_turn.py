"""Asset Ratchet turn rules, checked before a Kaggle concept sweep spends GPU time.

Wendell, 2026-12-19, board row asset-ratchet-rules-q-1, answer B: "Notebook now". The board copy follows NPG-15
(src/lib/board/move-rules.ts) and runs the same fixtures in fixtures/*.json.

The five rules (Grow Up proposal BAR cmxu1hq8m00xd9o996jb6r589):
1. Builds on the floor: a turn names its parent turn and carries the floor recipe, checked by sha.
2. One change per variant: a variant changes exactly one recipe field, never a reference weight alone, with
   distinct seeds.
3. Pictures, not words: references are BAR images by sha; a variant that changes prompt words cites the BARs
   whose wording it uses.
4. Comparison included: a shown turn carries the sheet of reference crops, floor best and each variant's best.
5. His read moves the floor: the floor moves only on a recorded author reading, never on the scorer.

Pure: no network, no GPU. `check_turn(ledger, turn)` returns a list of refusal reasons (empty means accepted);
`floor_of(ledger)` returns the current floor turn id and recipe.
"""
from __future__ import annotations

import hashlib
import json
from typing import Literal, Optional

from pydantic import BaseModel, Field

Sha = Field(pattern=r'^[0-9a-f]{64}$')
Stage = Literal['planned', 'shown', 'read']
RECIPE_FIELDS = ('prompt', 'prompt_2', 'negative', 'cfg', 'steps', 'size', 'refs')
WORD_FIELDS = ('prompt', 'prompt_2', 'negative')
MIN_SEEDS = 8


class BarRef(BaseModel):
    bar: str
    role: Literal['style', 'structure']
    sha: str = Sha
    urls: list[str] = Field(min_length=1)
    crop: Optional[tuple[float, float, float, float]] = None
    weight: float = Field(ge=0, le=1)


class Recipe(BaseModel):
    prompt: str
    prompt_2: str = ''
    negative: str = ''
    cfg: float
    steps: int = Field(ge=10, le=60)
    size: tuple[int, int]
    refs: list[BarRef] = Field(min_length=1)


class Variant(BaseModel):
    name: str
    changes: dict[str, object]          # recipe field -> new value; exactly one field
    seeds: list[int]
    wording_from: list[str] = []        # BAR ids whose words a prompt change uses


class Parent(BaseModel):
    turn: str
    recipe_sha: str = Sha


class Sheet(BaseModel):
    sha: str = Sha
    reference_shas: list[str] = Field(min_length=1)
    floor_best_shas: list[str] = Field(min_length=1)
    variant_best_shas: dict[str, list[str]]


class Reading(BaseModel):
    source: Literal['author', 'scorer', 'agent']
    fidelity_pct: Optional[float] = Field(default=None, ge=0, le=100)
    feelings: list[str] = []            # his words, e.g. "Triumph +2"
    words: str = ''                     # his message, quoted
    message_id: str = ''


class Turn(BaseModel):
    turn: str
    strand: str
    intent: str
    stage: Stage = 'planned'
    parent: Optional[Parent] = None
    recipe: Recipe                      # the floor recipe this turn starts from
    variants: list[Variant] = Field(min_length=1)
    sheet: Optional[Sheet] = None
    reading: Optional[Reading] = None
    floor_to: Optional[str] = None      # variant name that becomes the new floor


def recipe_sha(recipe: Recipe | dict) -> str:
    data = recipe.model_dump(mode='json') if isinstance(recipe, Recipe) else Recipe.model_validate(recipe).model_dump(mode='json')
    return hashlib.sha256(json.dumps(data, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


def apply_change(recipe: Recipe, changes: dict[str, object]) -> Recipe:
    data = recipe.model_dump(mode='json')
    data.update(changes)
    return Recipe.model_validate(data)


def floor_of(ledger: list[Turn]) -> tuple[str, Recipe] | None:
    """The newest turn whose recipe is the floor: a read turn moves it to the chosen variant, others keep it."""
    floor: tuple[str, Recipe] | None = None
    for t in ledger:
        if floor is None:
            floor = (t.turn, t.recipe)
        if t.stage == 'read' and t.floor_to:
            v = next(v for v in t.variants if v.name == t.floor_to)
            floor = (t.turn, apply_change(t.recipe, v.changes))
    return floor


def _weight_only(base: Recipe, v: Variant) -> bool:
    if set(v.changes) != {'refs'}:
        return False
    new = apply_change(base, v.changes).refs
    strip = lambda refs: [r.model_dump(mode='json', exclude={'weight'}) for r in refs]
    return strip(new) == strip(base.refs)


def check_turn(ledger: list[Turn], turn: Turn) -> list[str]:
    why: list[str] = []
    # 1. Builds on the floor.
    floor = floor_of(ledger)
    if floor is None:
        if turn.parent is not None:
            why.append('floor: the ledger is empty, so a first turn names no parent')
    else:
        fid, frecipe = floor
        if turn.parent is None:
            why.append(f'floor: the turn names no parent; the floor is {fid}')
        else:
            if turn.parent.turn != fid:
                why.append(f'floor: parent {turn.parent.turn} is not the floor {fid}')
            if turn.parent.recipe_sha != recipe_sha(frecipe):
                why.append('floor: parent.recipe_sha does not match the floor recipe')
            if recipe_sha(turn.recipe) != recipe_sha(frecipe):
                why.append('floor: the turn recipe is not the floor recipe; changes go in variants')
    # 2. One change per variant; 3. pictures, not words.
    names = [v.name for v in turn.variants]
    if len(set(names)) != len(names):
        why.append('variants: names repeat')
    for v in turn.variants:
        unknown = set(v.changes) - set(RECIPE_FIELDS)
        if unknown:
            why.append(f'variant {v.name}: changes unknown fields {sorted(unknown)}')
        if len(v.changes) != 1:
            why.append(f'variant {v.name}: changes {len(v.changes)} fields; exactly one is allowed')
        if len(set(v.seeds)) != len(v.seeds) or len(v.seeds) < MIN_SEEDS:
            why.append(f'variant {v.name}: needs at least {MIN_SEEDS} distinct seeds')
        if len(v.changes) == 1 and not unknown:
            try:
                changed = apply_change(turn.recipe, v.changes)
            except Exception as e:  # noqa: BLE001 - the reason is the refusal
                why.append(f'variant {v.name}: change does not make a valid recipe ({str(e).splitlines()[0]})')
                continue
            if _weight_only(turn.recipe, v):
                why.append(f'variant {v.name}: changes only a reference weight; vary seeds or references instead')
            if set(v.changes) & set(WORD_FIELDS) and not v.wording_from:
                why.append(f'variant {v.name}: changes prompt words without naming the BARs they come from')
            if {r.bar for r in turn.recipe.refs} - {r.bar for r in changed.refs}:
                why.append(f'variant {v.name}: drops a reference the floor passed with')
    # 4. Comparison included.
    if turn.stage in ('shown', 'read'):
        if turn.sheet is None:
            why.append('sheet: a shown turn carries the side-by-side of reference, floor best and variant best')
        else:
            missing = set(names) - set(turn.sheet.variant_best_shas)
            if missing:
                why.append(f'sheet: no best images for variants {sorted(missing)}')
    # 5. His read moves the floor.
    if turn.floor_to is not None:
        if turn.floor_to not in names:
            why.append(f'floor_to: {turn.floor_to} is not a variant of this turn')
        if turn.stage != 'read' or turn.reading is None:
            why.append('floor_to: the floor moves only on a recorded reading')
        elif turn.reading.source != 'author':
            why.append(f'floor_to: a {turn.reading.source} reading cannot move the floor; only his can')
        elif turn.reading.fidelity_pct is None and not turn.reading.words:
            why.append('floor_to: his reading carries no fidelity or words')
    if turn.stage == 'read' and (turn.reading is None or turn.reading.source != 'author'):
        why.append('reading: a read turn carries his own reading')
    return why


def load_fixture(path: str) -> tuple[list[Turn], Turn, bool]:
    data = json.load(open(path))
    return [Turn.model_validate(t) for t in data['ledger']], Turn.model_validate(data['turn']), data['expect'] == 'accept'
