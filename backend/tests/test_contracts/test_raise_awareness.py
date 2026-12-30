"""The Raise Awareness contract and the term registry, checked on one real campaign and on quests that must fail."""
import re
from pathlib import Path

import pytest
import yaml
from pydantic import ValidationError

from app.contracts import campaign as camp
from app.contracts import raise_awareness as ra
from app.contracts.terms import REGISTRY, Registry

REPO = Path(__file__).resolve().parents[3]
LIBRARY = (REPO / "src/lib/allyship-deck/move-library.ts").read_text()
MCP = (REPO / "src/lib/mcp/custom-bars.ts").read_text()
WENDELL = {"kind": "player", "id": "wendell"}
CLAUDE = {"kind": "agent", "id": "claude"}
SHA = "a" * 64

# records/art-of-abundant-living-raise-awareness-campaign-003. The record names no single creation and no adventure.
CAMPAIGN = {
    "campaign_id": "art-of-abundant-living-raise-awareness-campaign-003", "title": "30 Days of Visibility",
    "owner": WENDELL, "domain": "RAISE_AWARENESS", "start": "2026-12-15", "end": "2027-01-13",
    "parent": "art-of-abundant-living-personal-campaign-001",
    "milestones": [{"milestone_id": "usd", "done_when": "900 USD received", "metric": "USD received", "target": 900,
                    "deadline": "2027-01-01"},
                   {"milestone_id": "sessions", "done_when": "100 coaching sessions completed",
                    "metric": "coaching sessions completed", "target": 100, "deadline": "2027-03-15"}],
}
# Example values, to exercise the contract. Wendell has not written this creation.
WHOLE = CAMPAIGN | {
    "kind": "finite", "custody": "personal",
    "creation": {"what": "an example creation", "finish_line": "something anyone could see"},
    "adventures": [{"adventure_id": "week-1", "title": "Week one", "quests": ["open-the-instagram-portal"]}],
}
# Its nextQuest, as the record holds it: no milestone, no audience, no awareness shift.
RECORDED = {
    "quest_id": "open-the-instagram-portal", "campaign_id": CAMPAIGN["campaign_id"], "title": "Open the Instagram Portal",
    "card": "SHOW-RA-SHAMAN", "aspect": "outer", "target": "collective",
    "practice": "Record one informal video about an actual discovery from today's adventures",
    "invitation": "Book a session", "channel": {"kind": "public_post", "name": "instagram"},
}
# Example values, to exercise the contract. Wendell has not chosen this audience.
FULL = RECORDED | {
    "milestone_id": "sessions",
    "source": {"kind": "event", "ref": "example", "what": "an actual discovery", "sharing_agreed_by": "wendell"},
    "audience": {"who": "past coaching clients who follow him on Instagram", "basis": "hypothesis"},
    "change": {"before": "does not know sessions are open", "after": "knows sessions are open and how to book"},
}
PUBLISHED = {"text_sha256": SHA, "approved_sha256": SHA, "approved_by": WENDELL, "published_by": WENDELL,
             "channel": FULL["channel"], "at": "2026-12-22T18:00:00Z", "proof": "author report"}
DONE = FULL | {"publication": PUBLISHED, "capture": {"ref": "bar:example", "by": WENDELL}, "disposition": "completed"}


def quest(**change):
    return ra.Quest.model_validate(DONE | change)


def campaign(**change):
    return camp.Campaign.model_validate(WHOLE | change)


def test_the_recorded_campaign_still_owes_its_creation_and_adventures():
    recorded = camp.Campaign.model_validate(CAMPAIGN)
    assert recorded.missing() == ("kind", "custody", "creation", "adventures")
    assert recorded.late_milestones() == ("sessions",)
    assert campaign().missing() == ()


def test_a_finite_campaign_needs_a_finish_line_and_an_infinite_one_does_not():
    open_ended = {"what": "the living Commons"}
    assert campaign(creation=open_ended).missing() == ("finish_line",)
    assert campaign(kind="infinite", creation=open_ended).missing() == ()
    assert campaign(kind="infinite", creation=open_ended, ending="released", ending_evidence="x").ending == "released"


def test_dates_and_domain_are_optional():
    assert campaign(start=None, end=None, domain=None).missing() == ()


@pytest.mark.parametrize("change, says", [
    ({"owner": CLAUDE}, "owner is a player"),
    ({"end": "2026-01-01"}, "ends after it starts"),
    ({"parent": WHOLE["campaign_id"]}, "own parent"),
    ({"milestones": WHOLE["milestones"][:1] * 2}, "milestone twice"),
    ({"milestones": [{"milestone_id": "m", "done_when": "x", "target": 3}]}, "come together"),
    ({"adventures": [{"adventure_id": "a", "title": "A", "quests": []}]}, "at least 1 item"),
    ({"adventures": [{"adventure_id": "a", "title": "A", "quests": ["q", "q"]}]}, "quest twice"),
    ({"kind": "infinite"}, "no finish line"),
    ({"kind": "infinite", "creation": {"what": "x"}, "ending": "claimed", "ending_evidence": "x"}, "never claimed"),
    ({"ending": "claimed"}, "evidence come together"),
    ({"ending": "claimed", "ending_evidence": "x", "creation": None}, "missing: creation"),
    ({"ending": "finished", "ending_evidence": "x"}, "Input should be"),
])
def test_a_campaign_is_refused(change, says):
    with pytest.raises(ValidationError, match=says):
        campaign(**change)


def test_the_recorded_quest_goes_back_to_intake_for_what_the_record_lacks():
    assert ra.Quest.model_validate(RECORDED).missing() == ("milestone_id", "source", "audience", "change")


def test_a_full_quest_completes():
    assert quest().missing() == ()


def test_a_solo_quest_completes_with_a_practice_and_a_capture():
    q = ra.Quest(quest_id="q", campaign_id="c", milestone_id="m", title="t", card="WAKE-RA-SHAMAN", aspect="inner",
                 practice="Name one thing present that no one is naming", capture={"ref": "bar:x", "by": WENDELL},
                 disposition="completed")
    assert q.missing() == ()


def test_likes_do_not_complete_or_undo_a_quest():
    assert quest(outcomes={"likes": 0}).disposition == "completed"
    with pytest.raises(ValidationError, match="completes with a capture"):
        quest(outcomes={"likes": 500}, capture=None)


@pytest.mark.parametrize("change, says", [
    ({"card": "SHOW-RA-WIZARD"}, "pattern"),
    ({"vibe_level": 9}, "Extra inputs"),
    ({"target": None}, "names its target"),
    ({"publication": None, "milestone_id": None}, "attempts a milestone"),
    ({"audience": None}, "missing: audience"),
    ({"audience": {"who": "Everyone", "basis": "hypothesis"}}, "names no audience"),
    ({"audience": {"who": "past clients", "basis": "evidence"}}, "cites its evidence"),
    ({"change": {"before": "knows", "after": "Knows"}}, "nothing changes"),
    ({"publication": None}, "after its publication"),
    ({"publication": PUBLISHED | {"published_by": CLAUDE}}, "agent may not publish"),
    ({"publication": PUBLISHED | {"approved_by": CLAUDE}}, "player approves"),
    ({"publication": PUBLISHED | {"approved_sha256": "b" * 64}}, "not the approved text"),
    ({"publication": PUBLISHED | {"channel": {"kind": "public_post", "name": "facebook"}}}, "did not name"),
    ({"people": [{"ref": "a client", "uses": ["named", "quoted"], "agreed": ["named"], "agreement_ref": "x"}]},
     "not agreed to be quoted"),
    ({"disposition": "done"}, "Input should be"),
])
def test_refused(change, says):
    with pytest.raises(ValidationError, match=says):
        quest(**change)


def test_an_agent_may_update_a_page_we_own_and_never_message_a_person():
    own = {"kind": "own_page", "name": "abundant-living"}
    quest(channel=own, publication=PUBLISHED | {"channel": own, "published_by": CLAUDE})
    dm = {"kind": "direct_message", "name": "email"}
    with pytest.raises(ValidationError, match="agent may not publish"):
        quest(channel=dm, publication=PUBLISHED | {"channel": dm, "published_by": CLAUDE})


def test_card_ids_match_the_deck():
    found = set(re.findall(r"^\s*'([A-Z]+-RA-[A-Z]+)':", LIBRARY, re.M))
    assert len(found) == 30 and all(re.match(ra.CARD, c) for c in found)


def test_a_quest_reports_which_forbidden_moves_nobody_checked():
    forbidden = ("Broadcasting everywhere", 'Vague "spreading the word"')
    q = quest(checks=[{"forbidden_move": forbidden[0], "avoided": True, "note": "one audience, one channel"}])
    assert q.card_gaps(forbidden) == (forbidden[1],)


def test_domains_match_the_mcp():
    block = MCP.split("AllyshipDomainSchema = z.enum([")[1].split("]")[0]
    assert set(re.findall(r"'([A-Z_]+)'", block)) == set(camp.Domain.__args__)


MODELS = {"Campaign": camp.Campaign, "Quest": ra.Quest}


def test_every_term_in_the_contract_is_registered():
    known = Registry.load().by_id
    assert {t for t in ra.TERMS.values() if t not in known} == set()
    for field in ra.TERMS:
        model, _, name = field.partition(".")
        if model in ("Campaign", "Quest") and name:
            assert name in MODELS[model].model_fields, field


def test_every_game_field_names_a_term():
    plain = {"Campaign": {"campaign_id", "title", "owner", "start", "end", "parent", "ending_evidence"},
             "Quest": {"quest_id", "campaign_id", "title", "people", "checks", "outcomes"}}
    for model, skip in plain.items():
        unnamed = {f for f in MODELS[model].model_fields if f not in skip and f"{model}.{f}" not in ra.TERMS}
        assert unnamed == set(), f"{model}: give these a registry entry"


def test_dispositions_match_the_registry():
    assert Registry.load().by_id["quest_disposition"].keys["ontology"] == ra.Disposition.__args__
    assert Registry.load().by_id["campaign_ending"].keys["ontology"] == camp.CampaignEnding.__args__
    assert Registry.load().by_id["campaign_kind"].keys["python"] == camp.CampaignKind.__args__


@pytest.mark.parametrize("change, says", [
    ({"state": "locked"}, "only Wendell locks"),
    ({"basis": "ruled", "quote": ""}, "exact words"),
    ({"basis": "undefined", "quote": "", "needs": ""}, "what would settle it"),
    ({"state": "official"}, "Input should be"),
])
def test_registry_refuses(change, says):
    raw = yaml.safe_load(REGISTRY.read_text())
    entry = next(t for t in raw["terms"] if t.get("id") == "campaign")
    entry.update(change)
    with pytest.raises(ValidationError, match=says):
        Registry.model_validate(raw)


def test_registry_refuses_a_term_defined_twice():
    raw = yaml.safe_load(REGISTRY.read_text())
    raw["terms"].append(raw["terms"][-1])
    with pytest.raises(ValidationError, match="defined twice"):
        Registry.model_validate(raw)
