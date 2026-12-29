"""Go turns: the one typed object a person's phone and an agent both send, and the record a finished game leaves.

`python -m app.contracts.schema` writes `GoTurn` to schemas/moves/go-turn.schema.json and `GoResult` to
schemas/moves/go-result.schema.json. src/lib/go/ checks every turn and every result against those files, so a field is
added here and nowhere else. These models hold the shape; whether a turn is legal on the board is src/lib/go/game.ts.
"""
from __future__ import annotations

from typing import Annotated, Literal, Union

from pydantic import BaseModel, ConfigDict, Field, RootModel, model_validator

STRICT = ConfigDict(extra="forbid", frozen=True, strict=True)
Color = Literal["black", "white"]


class Turn(BaseModel):
    model_config = STRICT
    color: Color
    # The number of this turn, from 1. A second press of the same button carries an old number and is refused.
    turn: int = Field(ge=1)


class Place(Turn):
    move: Literal["place"]
    # Go coordinates: the columns skip I, and row 1 is at the bottom.
    at: str = Field(pattern=r"^[A-HJ][1-9]$")


class Pass(Turn):
    move: Literal["pass"]


AnyTurn = Annotated[Union[Place, Pass], Field(discriminator="move")]


class GoTurn(RootModel[AnyTurn]):
    """One turn on a 9x9 board."""


class Score(BaseModel):
    """Area scoring: stones on the board plus the empty points only one color reaches. White's includes komi."""
    model_config = STRICT
    black: float = Field(ge=0)
    white: float = Field(ge=0)


class GoResult(BaseModel):
    """A finished game. `turns` replays to the same score, so an award that cites it can be checked."""
    model_config = STRICT
    game: str = Field(pattern=r"^go-[a-z0-9][a-z0-9-]{0,59}$")
    size: Literal[9]
    komi: float = Field(gt=0, le=20.5)
    black: str = Field(min_length=1, max_length=80)
    white: str = Field(min_length=1, max_length=80)
    winner: Color
    score: Score
    margin: float = Field(gt=0)
    # Turns taken by both sides, passes included.
    moves: int = Field(ge=2)
    turns: tuple[AnyTurn, ...] = Field(min_length=2)

    @model_validator(mode="after")
    def _adds_up(self) -> "GoResult":
        lead = self.score.black - self.score.white
        if self.komi % 1 != 0.5:
            raise ValueError("komi ends in a half, so no game is a draw")
        if self.winner != ("black" if lead > 0 else "white") or self.margin != abs(lead):
            raise ValueError("the winner and the margin come from the score")
        if self.moves != len(self.turns):
            raise ValueError("moves counts the turns")
        if any(t.turn != i + 1 or t.color != ("white" if i % 2 else "black") for i, t in enumerate(self.turns)):
            raise ValueError("the turns alternate from black and count up from 1")
        if any(t.move != "pass" for t in self.turns[-2:]):
            raise ValueError("a game ends on two passes")
        return self
