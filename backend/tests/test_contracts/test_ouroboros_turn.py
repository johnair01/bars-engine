"""A question cannot enter play without a score bound to the retained state."""
import unittest
from pydantic import ValidationError

from app.contracts.ouroboros_turn import InterviewRefusal, QuestionResult, ScoredQuestion, issue_question


STATE = dict(session_id="interview-1", ticket_id="ticket-1", seed_id="seed-1",
             phase="openUp", state_revision=0, state_sha256="a" * 64,
             round_number=1, question_id="q1", question="What would completion look like?",
             completion_threshold=0.20, completion_candidate_streak=0,
             unresolved_tracks=("path completion",))
SCORE = dict(value=0.72, method="ouroboros-ambiguity", method_version="0.65.11",
             state_revision=0, state_sha256="a" * 64)


class ScoredTurnContractTest(unittest.TestCase):
    def test_first_question_needs_scored_baseline(self):
        result = issue_question(state=STATE, score=SCORE).root
        self.assertIsInstance(result, ScoredQuestion)
        self.assertEqual(result.ambiguity.value, 0.72)
        self.assertEqual(result.round_number, 1)


    def test_missing_score_refuses_without_question(self):
        result = issue_question(state=STATE, score=None).root
        self.assertEqual(result, InterviewRefusal(kind="refusal", session_id="interview-1",
                                                  reason="missing_retained_score"))
        self.assertNotIn("question", result.model_dump())


    def test_invalid_or_stale_score_refuses(self):
        for score in ({**SCORE, "state_revision": 1},
                      {**SCORE, "state_sha256": "b" * 64},
                      {**SCORE, "value": None},
                      {**SCORE, "value": float("nan")},
                      {**SCORE, "value": 1.1}):
            with self.subTest(score=score):
                self.assertEqual(issue_question(state=STATE, score=score).root.reason,
                                 "score_state_mismatch")


    def test_transport_cannot_parse_an_unscored_question(self):
        with self.assertRaises(ValidationError):
            QuestionResult.model_validate({"kind": "question", **STATE, "ambiguity": None})
        with self.assertRaises(ValidationError):
            QuestionResult.model_validate({"kind": "refusal", "session_id": "interview-1",
                                           "reason": "runner_unavailable", "question": "Guess?"})


if __name__ == "__main__":
    unittest.main()
