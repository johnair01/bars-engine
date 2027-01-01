"""Focused proof that the actual engine cannot offer an unscored first turn."""
import asyncio
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from council.tools.seedcraft_ouroboros_runner import first_question


class FirstQuestionTest(unittest.TestCase):
    def test_real_engine_scores_and_retains_before_question(self):
        calls = []

        async def model(messages, config):
            calls.append(config.role)
            if config.role == "ambiguity":
                return json.dumps({
                    "goal_clarity_score": .4, "goal_clarity_justification": "Broad goal",
                    "constraint_clarity_score": .3, "constraint_clarity_justification": "Partial constraints",
                    "success_criteria_clarity_score": .2,
                    "success_criteria_clarity_justification": "Criteria remain open",
                })
            return "What would the player see when watering this seed?"

        with tempfile.TemporaryDirectory() as root:
            result = asyncio.run(first_question(
                ticket_id="ticket_test", seed_id="seed_test",
                initial_context="Watering a planted BAR opens its questions.",
                state_dir=Path(root), complete_text=model,
            ))
            self.assertEqual(result.root.kind, "question")
            self.assertEqual(calls, ["ambiguity", "clarification"])
            self.assertEqual(result.root.ambiguity.value, .69)
            self.assertEqual(result.root.ambiguity.state_sha256, result.root.state_sha256)
            self.assertEqual(len(list(Path(root).glob("*.score.json"))), 1)

    def test_failed_baseline_refuses_without_question(self):
        async def unavailable(messages, config):
            raise RuntimeError("model unavailable")

        with tempfile.TemporaryDirectory() as root:
            result = asyncio.run(first_question(
                ticket_id="ticket_test", seed_id="seed_test",
                initial_context="Watering a planted BAR opens its questions.",
                state_dir=Path(root), complete_text=unavailable,
            ))
            self.assertEqual(result.root.kind, "refusal")
            self.assertEqual(result.root.reason, "missing_retained_score")
            self.assertFalse(list(Path(root).glob("*.score.json")))

    def test_stale_score_refuses_after_real_engine_question(self):
        async def model(messages, config):
            if config.role == "ambiguity":
                return json.dumps({
                    "goal_clarity_score": .4, "goal_clarity_justification": "Broad",
                    "constraint_clarity_score": .3, "constraint_clarity_justification": "Partial",
                    "success_criteria_clarity_score": .2,
                    "success_criteria_clarity_justification": "Open",
                })
            return "Which tested path would satisfy the player?"

        def stale_score(path, score):
            path.write_text(json.dumps({**score, "state_sha256": "0" * 64}))

        with tempfile.TemporaryDirectory() as root, patch(
            "council.tools.seedcraft_ouroboros_runner._save_score", stale_score
        ):
            result = asyncio.run(first_question(
                ticket_id="ticket_test", seed_id="seed_test",
                initial_context="Watering a planted BAR opens its questions.",
                state_dir=Path(root), complete_text=model,
            ))
            self.assertEqual(result.root.kind, "refusal")
            self.assertEqual(result.root.reason, "score_state_mismatch")


if __name__ == "__main__":
    unittest.main()
