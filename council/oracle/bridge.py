"""Pydantic v2 twins of src/lib/oracle-bridge/schema.ts (BAR cmy0bbaz80o8y9o99slnq4gb7).

The 6x4 matrix and the fixtures are the TypeScript suite's own files, so the two sides read one source.
Run the checks:  python3 -m pytest council/oracle
"""
import json
from pathlib import Path
from typing import Annotated, List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

SHARED = Path(__file__).resolve().parents[2] / "src" / "lib" / "oracle-bridge"
MATRIX = json.loads((SHARED / "matrix.json").read_text())
VERDICTS = ("definitive_no", "basically_no", "basically_yes", "definitive_yes")

GmFace = Literal["shaman", "challenger", "regent", "architect", "diplomat", "sage"]
Quadrant = Literal["UL", "UR", "LL", "LR"]
Id = Annotated[str, Field(min_length=1, max_length=200)]
Text = Annotated[str, Field(min_length=1)]
Count = Annotated[int, Field(ge=0)]
HexagramId = Annotated[int, Field(ge=1, le=64)]
Line = Annotated[int, Field(ge=1, le=6)]


class Shape(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, str_strip_whitespace=True)

    @model_validator(mode="before")
    @classmethod
    def no_explicit_null(cls, data):
        # An optional field is left out, never sent as null, as Zod's .optional() reads it.
        if isinstance(data, dict) and any(v is None for v in data.values()):
            raise ValueError("leave an optional field out rather than sending null")
        return data


class StuckSignal(Shape):
    gmFace: GmFace
    quadrant: Quadrant
    trigger: str

    @model_validator(mode="after")
    def trigger_of_the_cell(self):
        expected = MATRIX[self.gmFace][self.quadrant]
        if self.trigger != expected:
            raise ValueError(f"the {self.gmFace} {self.quadrant} cell's trigger is {expected}")
        return self


class Frontier(Shape):
    served: Count
    edgesStored: Count
    edgesDeclared: Count


class OracleInput(Shape):
    targetGoalId: Id
    frontier: Frontier
    openDecisionIds: Annotated[List[Id], Field(max_length=200)]
    activeStuckSignal: StuckSignal
    deltaNote: Optional[Annotated[str, Field(min_length=1, max_length=1000)]] = None


class HexagramBarRef(Shape):
    hexagramId: HexagramId
    barId: Id
    title: Text
    transition: Text
    seed: Optional[Id] = None
    changingLines: Optional[Annotated[List[Line], Field(max_length=6)]] = None
    relatingHexagramId: Optional[HexagramId] = None

    @field_validator("changingLines")
    @classmethod
    def named_once(cls, lines):
        if lines is not None and len(set(lines)) != len(lines):
            raise ValueError("a changing line is named once")
        return lines


class RtcmReceipt(Shape):
    # extra="allow": the loop's full receipt (practice, hypothesis, campaign) is kept whole.
    model_config = ConfigDict(extra="allow", strict=True, str_strip_whitespace=True)

    seed: Id
    coins: Annotated[List[Literal["heads", "tails"]], Field(min_length=3, max_length=3)]
    heads: Annotated[int, Field(ge=0, le=3)]
    verdict: Literal["definitive_no", "basically_no", "basically_yes", "definitive_yes"]
    confirmed: bool

    @model_validator(mode="after")
    def agrees_with_its_coins(self):
        heads = self.coins.count("heads")
        if self.heads != heads:
            raise ValueError(f"the coins show {heads} heads")
        if self.verdict != VERDICTS[heads]:
            raise ValueError(f"{heads} heads is {VERDICTS[heads]}")
        if self.confirmed != (heads >= 2):
            raise ValueError("confirmed is heads >= 2")
        return self


class OracleRouteOutput(Shape):
    gmFace: GmFace
    quadrant: Quadrant
    nextAtomId: Id
    targetTicketId: Optional[Id] = None
    hexagram: HexagramBarRef
    rtcm: RtcmReceipt

    @model_validator(mode="after")
    def past_the_gate(self):
        if not self.rtcm.confirmed:
            raise ValueError("an unconfirmed reading is not routed")
        return self
