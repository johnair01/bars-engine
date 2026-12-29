"""Run a first scored Ouroboros turn with a model supplied by the host.

The model callback is a host capability, never an interview answer or score
submitted by a player. The receiver must bind it to its authenticated model
service and keep this directory private to the player's seed.
"""
from __future__ import annotations

import hashlib
import json
import os
import uuid
from importlib.metadata import version
from pathlib import Path
from typing import Awaitable, Callable

from ouroboros.bigbang.ambiguity import AmbiguityScorer
from ouroboros.bigbang.interview import InterviewEngine
from ouroboros.core.errors import ProviderError
from ouroboros.core.types import Result
from ouroboros.providers.base import CompletionConfig, CompletionResponse, Message, UsageInfo

from app.contracts.ouroboros_turn import InterviewRefusal, QuestionResult, issue_question


ModelCompletion = Callable[[list[Message], CompletionConfig], Awaitable[str]]


class HostModelAdapter:
    def __init__(self, complete_text: ModelCompletion):
        self.complete_text = complete_text

    async def complete(self, messages: list[Message], config: CompletionConfig):
        try:
            content = await self.complete_text(messages, config)
            if not isinstance(content, str) or not content.strip():
                raise ValueError("empty model completion")
        except Exception as exc:
            return Result.err(ProviderError(f"host model unavailable: {type(exc).__name__}"))
        return Result.ok(CompletionResponse(
            content=content, model=config.model,
            usage=UsageInfo(prompt_tokens=0, completion_tokens=0, total_tokens=0),
        ))


def _refuse(session_id: str, reason: str = "runner_unavailable") -> QuestionResult:
    return QuestionResult(root=InterviewRefusal(kind="refusal", session_id=session_id, reason=reason))


def _save_score(path: Path, score: dict) -> None:
    """A torn state/score write fails closed at readback; it cannot show a question."""
    temporary = path.with_name(f".{path.name}.{uuid.uuid4().hex}.tmp")
    try:
        with temporary.open("x", encoding="utf-8") as handle:
            json.dump(score, handle, separators=(",", ":"))
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)


async def first_question(
    *, ticket_id: str, seed_id: str, initial_context: str,
    state_dir: Path, complete_text: ModelCompletion,
) -> QuestionResult:
    """Ask with the real engine only after baseline scoring and retained readback."""
    session_id = f"interview_{uuid.uuid4().hex}"
    adapter = HostModelAdapter(complete_text)
    engine = InterviewEngine(llm_adapter=adapter, state_dir=state_dir, model="host")
    started = await engine.start_interview(initial_context, interview_id=session_id)
    if started.is_err:
        return _refuse(session_id, "invalid_retained_state")
    state = started.value
    baseline = await AmbiguityScorer(llm_adapter=adapter, model="host", max_retries=1).score(state)
    if baseline.is_err:
        return _refuse(session_id, "missing_retained_score")
    state.ambiguity_score = baseline.value.overall_score
    question = await engine.ask_next_question(state)
    if question.is_err:
        return _refuse(session_id)
    saved = await engine.save_state(state)
    if saved.is_err:
        return _refuse(session_id, "missing_retained_state")

    state_bytes = saved.value.read_bytes()
    state_sha = hashlib.sha256(state_bytes).hexdigest()
    revision = state.requirement_input_revision
    score = {
        "value": baseline.value.overall_score,
        "method": "ouroboros.AmbiguityScorer",
        "method_version": version("ouroboros-ai"),
        "state_revision": revision,
        "state_sha256": state_sha,
    }
    score_path = saved.value.with_suffix(".score.json")
    try:
        _save_score(score_path, score)
        retained = json.loads(score_path.read_text(encoding="utf-8"))
        if hashlib.sha256(saved.value.read_bytes()).hexdigest() != state_sha:
            return _refuse(session_id, "score_state_mismatch")
    except (OSError, ValueError):
        return _refuse(session_id, "missing_retained_score")
    return issue_question(state={
        "session_id": session_id, "ticket_id": ticket_id, "seed_id": seed_id,
        "phase": "openUp", "state_revision": revision, "state_sha256": state_sha,
        "round_number": len(state.rounds) + 1,
        "question_id": hashlib.sha256(question.value.encode()).hexdigest(),
        "question": question.value, "completion_threshold": 0.20,
        "completion_candidate_streak": state.completion_candidate_streak,
        "unresolved_tracks": (),
    }, score=retained)
