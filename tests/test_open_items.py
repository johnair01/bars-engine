"""council/tools/open_items.py: a report that ends in a list of undone work is held until every item names its end
state (Wendell, 2026-12-25: "This should trigger another loop")."""
import io
import json
import os
import shutil
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "council" / "tools"))
import open_items as oi  # noqa: E402

# The Commons report a session passed on to Wendell on 2026-12-25, as he quoted it back.
COMMONS_BULLETS = [
    "Two benches are not listed: the weapon handling bench and the living staff bench. Their pages would not run in "
    "any test. The worker could not tell whether the pages are broken or the site's bot check refused the test browser.",
    "No plain phone load was seen. The bot check blocked the test browser, so the worker fetched each file and handed "
    "it to the page. You opening it on your phone is the real test.",
    "The Props card is taller than a phone screen. It should scroll. Nobody pictured it scrolled or pressed each link "
    "from the card.",
    "The spear, staff and guandao are not on the tray. They are longer than it. That was the worker's choice.",
    "The exhibit still has no encounter and no guide voice.",
    "Another session changed the Commons at the same time. The worker put its edits on top of theirs. Their village "
    "desk and body picker are intact.",
]
TICKETS = ["cmy2780tz0rbt9o99zh4uzq8l", "cmy27a1b2c3d4e5f6g7h8i9j0k", "cmy27zzzzzzzzzzzzzzzzzzzz1",
           "cmy27yyyyyyyyyyyyyyyyyyyy2", "cmy27xxxxxxxxxxxxxxxxxxxx3", "cmy27wwwwwwwwwwwwwwwwwwww4"]


def commons(bullets):
    return ("The tray is live on the Commons page.\n\nBad news and limits:\n\n"
            + "\n".join("• " + b for b in bullets) + "\n\nNew board rows: none.\n")


class Parsing(unittest.TestCase):
    def test_a_commons_report_names_six_open_items(self):
        items = oi.open_items(commons(COMMONS_BULLETS))
        self.assertEqual(len(items), 6)
        self.assertEqual({title for title, _ in items}, {"Bad news and limits"})
        self.assertTrue(items[0][1].startswith("Two benches are not listed"))
        self.assertTrue(items[5][1].startswith("Another session changed the Commons"))

    def test_b_each_bullet_with_a_ticket_passes(self):
        text = commons(["%s Ticket %s." % (b, t) for b, t in zip(COMMONS_BULLETS, TICKETS)])
        self.assertEqual(len(oi.open_item_lists(text)[0][1]), 6)
        self.assertEqual(oi.open_items(text), [])

    def test_c_no_such_section_passes(self):
        text = "Done.\n\n- The tray shows five props.\n- All 14 tests pass.\n\nI did the limits check on the phone size."
        self.assertEqual(oi.open_item_lists(text), [])
        self.assertEqual(oi.open_items(text), [])

    def test_d_yours_to_judge_passes(self):
        self.assertEqual(oi.end_state("The staff at 1.19 m: yours to judge"), "his decision")
        self.assertEqual(oi.open_items("## Not done\n\n- The staff at 1.19 m: yours to judge\n"), [])

    def test_one_open_item_among_closed_ones_is_the_only_one_named(self):
        text = ("**Not tested**\n"
                "- Phone load: blocked by the site's bot check, ticket cmy2780tz0rbt9o99zh4uzq8l\n"
                "- The guide voice is out of the ask: the brief named the tray only\n"
                "- The scroll on the Props card\n"
                "- Link presses: done, picture looks/props-links.png\n")
        self.assertEqual(oi.open_items(text), [("Not tested", "The scroll on the Props card")])

    def test_end_states(self):
        for item, state in [
            ("Waits on Vercel's Blob store, pull request 412", "blocked"),
            ("Tracked in #272", "blocked"),
            ("Out of scope.", ""),  # no reason given
            ("Out of scope, because the ask was the staff only", "out of the ask"),
            ("Only you can say whether the grip reads right", "his decision"),
            ("The bot check blocked the test browser", ""),
            ("Fixed in commit 4f9a2c1e", "done"),
            ("Not done", ""),
        ]:
            self.assertEqual(oi.end_state(item), state, item)

    def test_lead_in_on_one_line_and_wrapped_bullets(self):
        self.assertEqual(oi.open_items("Not tested: the phone load."), [("Not tested", "the phone load.")])
        text = "Left out:\n- The spear, staff and guandao,\n  which are longer than the tray\n\nNext section.\n"
        self.assertEqual(oi.open_items(text),
                         [("Left out", "The spear, staff and guandao, which are longer than the tray")])

    def test_none_and_fenced_text_and_plain_sentences_pass(self):
        self.assertEqual(oi.open_items("Not done: nothing.\n\nLimits:\n- None\n"), [])
        self.assertEqual(oi.open_items("```\nNot done:\n- the phone load\n```\n"), [])
        self.assertEqual(oi.open_items("Did not see a plain phone load, so I asked the board.\n- one\n- two\n"), [])

    def test_a_sentence_with_a_listed_word_and_a_colon_passes(self):
        for sentence in ("To do this you open the page: then press Wave.",
                         "Gaps in the floorboards are fixed: the sheet was raised.",
                         "Skipped the build, because it is a docs change: see the log."):
            self.assertEqual(oi.open_item_lists(sentence), [], sentence)

    def test_a_not_tested_lead_in_with_an_unanswered_item_is_still_refused(self):
        for text in ("Not tested:\n\n- The phone load.\n", "Not tested on a real phone: the Wave button.",
                     "**Not tested, because it is late:**\n\n- The phone load.\n"):
            self.assertEqual(len(oi.open_items(text)), 1, text)

    def test_two_sections_and_a_quoted_list(self):
        text = "> ### What still fails\n> 1. The living staff bench\n\nSkipped:\n* the weapon bench\n"
        self.assertEqual(oi.open_items(text),
                         [("What still fails", "The living staff bench"), ("Skipped", "the weapon bench")])

    def test_rule_is_about_sixty_words(self):
        self.assertTrue(55 <= len(oi.RULE.split()) <= 80, len(oi.RULE.split()))


class Guard(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        os.environ["OPEN_ITEMS_STATE_DIR"] = self.tmp

    def tearDown(self):
        os.environ.pop("OPEN_ITEMS_STATE_DIR", None)
        shutil.rmtree(self.tmp)

    def run_hook(self, event):
        out = io.StringIO()
        with redirect_stdout(out):
            code = oi.hook(io.StringIO(json.dumps(event)))
        return code, json.loads(out.getvalue()) if out.getvalue().strip() else None

    def test_e_third_stop_goes_through(self):
        text = commons(COMMONS_BULLETS)
        first = oi.gate(text, "s1", "a1", "p1")
        second = oi.gate(text, "s1", "a1", "p1", continuing=True)
        third = oi.gate(text, "s1", "a1", "p1", continuing=True)
        self.assertEqual((first[0], second[0], third[0]), ("block", "block", "release"))
        self.assertIn("6 items", first[1])
        self.assertIn("refusal 2 of 2", second[1])
        self.assertIn("three tries were used", third[1])
        self.assertEqual(oi.gate(text, "s1", "a1", "p1", continuing=True)[0], "pass")  # released stays released

    def test_counts_are_per_agent_and_start_again_on_a_new_prompt_or_a_clean_report(self):
        text = commons(COMMONS_BULLETS)
        for _ in range(3):
            oi.gate(text, "s1", "a1", "p1")
        self.assertEqual(oi.gate(text, "s1", "a2", "p1")[0], "block")
        self.assertEqual(oi.gate(text, "s1", "a1", "p2")[0], "block")
        oi.gate(text, "s2", "", "p1")
        self.assertEqual(oi.gate("All done.", "s2", "", "p1")[0], "pass")
        self.assertIn("refusal 1 of 2", oi.gate(text, "s2", "", "p1")[1])

    def test_a_lost_count_in_a_continued_turn_starts_at_one(self):
        text = commons(COMMONS_BULLETS)
        self.assertIn("refusal 2 of 2", oi.gate(text, "s3", "", "p1", continuing=True)[1])
        self.assertEqual(oi.gate(text, "s3", "", "p1", continuing=True)[0], "release")

    def test_hook_shapes(self):
        text = commons(COMMONS_BULLETS)
        code, out = self.run_hook({"hook_event_name": "Stop", "session_id": "h1", "last_assistant_message": text})
        self.assertEqual((code, out["decision"]), (0, "block"))
        self.assertIn("6 items", out["reason"])
        code, out = self.run_hook({"hook_event_name": "PreToolUse", "tool_name": "SubagentHandback", "session_id": "h1",
                                   "agent_id": "w1", "tool_input": {"message": text}})
        self.assertEqual(out["hookSpecificOutput"]["permissionDecision"], "deny")
        code, out = self.run_hook({"hook_event_name": "PreToolUse", "tool_name": "Bash", "session_id": "h1",
                                   "tool_input": {"command": "echo 'Not done:\n- x'"}})
        self.assertIsNone(out)
        code, out = self.run_hook({"hook_event_name": "SubagentStart", "session_id": "h1", "agent_id": "w2",
                                   "agent_type": "general-purpose"})
        self.assertEqual(out["hookSpecificOutput"]["additionalContext"], oi.RULE)
        code, out = self.run_hook({"hook_event_name": "SubagentStop", "session_id": "h1", "agent_id": "w3",
                                   "last_assistant_message": "All six benches run. Pictures read."})
        self.assertEqual((code, out), (0, None))

    def test_bad_input_never_breaks_a_turn(self):
        out = io.StringIO()
        with redirect_stdout(out):
            self.assertEqual(oi.hook(io.StringIO("not json")), 0)
        self.assertEqual(out.getvalue(), "")


if __name__ == "__main__":
    unittest.main()
