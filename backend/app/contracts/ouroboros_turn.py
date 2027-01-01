"""Admission grammar for a scored Ouroboros question.

The runner computes a baseline before question one and a new score after each
answer. The host reads the retained state and score from its own store; a client
cannot submit either as evidence. A failed runner returns a refusal, never a
question with a missing score.
"""
from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, RootModel, model_validator

from .provenance import Sha256


STRICT = ConfigDict(extra="forbid", frozen=True, strict=True)
Score = Annotated[float, Field(ge=0, le=1, allow_inf_nan=False)]


class RetainedScore(BaseModel):
    model_config = STRICT

    value: Score
    method: str = Field(min_length=1)
    method_version: str = Field(min_length=1)
    state_revision: int = Field(ge=0)
    state_sha256: Sha256


class ScoredQuestion(BaseModel):
    """The only payload that may render an Ouroboros answer control."""

    model_config = STRICT
    kind: Literal["question"]
    session_id: str = Field(min_length=1)
    ticket_id: str = Field(min_length=1)
    seed_id: str = Field(min_length=1)
    phase: Literal["openUp"]
    state_revision: int = Field(ge=0)
    state_sha256: Sha256
    round_number: int = Field(ge=1)
    question_id: str = Field(min_length=1)
    question: str = Field(min_length=1)
    ambiguity: RetainedScore
    completion_threshold: Score
    completion_candidate_streak: int = Field(ge=0)
    unresolved_tracks: tuple[str, ...]

    @model_validator(mode="after")
    def score_belongs_to_this_turn(self) -> "ScoredQuestion":
        if (self.ambiguity.state_revision, self.ambiguity.state_sha256) != (
            self.state_revision, self.state_sha256
        ):
            raise ValueError("score does not belong to this retained state revision")
        if not self.question.strip():
            raise ValueError("question cannot be blank")
        return self


class InterviewRefusal(BaseModel):
    """A blocked interview has no question and cannot be answered."""

    model_config = STRICT
    kind: Literal["refusal"]
    session_id: str = Field(min_length=1)
    reason: Literal[
        "missing_retained_state", "invalid_retained_state", "missing_retained_score", "score_state_mismatch",
        "runner_unavailable", "wrong_scope",
    ]


class QuestionResult(RootModel[Annotated[ScoredQuestion | InterviewRefusal, Field(discriminator="kind")]]):
    """Transport union: no `unscored question` variant exists."""


def issue_question(*, state: dict | None, score: dict | None) -> QuestionResult:
    """Validate server-owned runner reads before offering a question.

    The caller must fetch `state` and `score` under the same retained revision.
    Authorization, transaction isolation and answer idempotency belong to the
    receiving route; Pydantic cannot prove where a dict came from.
    """
    session_id = state.get("session_id", "unknown") if state else "unknown"
    if state is None:
        return QuestionResult(root=InterviewRefusal(
            kind="refusal", session_id=session_id, reason="missing_retained_state"))
    if score is None:
        return QuestionResult(root=InterviewRefusal(
            kind="refusal", session_id=session_id, reason="missing_retained_score"))
    try:
        measured = RetainedScore.model_validate(score)
    except ValueError:
        return QuestionResult(root=InterviewRefusal(
            kind="refusal", session_id=session_id, reason="score_state_mismatch"))
    if (measured.state_revision, measured.state_sha256) != (
        state.get("state_revision"), state.get("state_sha256")
    ):
        return QuestionResult(root=InterviewRefusal(
            kind="refusal", session_id=session_id, reason="score_state_mismatch"))
    try:
        return QuestionResult(root=ScoredQuestion.model_validate({**state, "kind": "question", "ambiguity": score}))
    except ValueError:
        return QuestionResult(root=InterviewRefusal(
            kind="refusal", session_id=session_id, reason="invalid_retained_state"))
