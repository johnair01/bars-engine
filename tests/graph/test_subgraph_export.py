"""Typed graph 2/4: the subgraph export validates through the slice 1/4 models.

src/lib/graph/subgraph.ts builds the export in TypeScript (Vercel runs no Python). Its vitest checks that the code still
produces tests/graph/fixtures/subgraph-campaign-003-depth2.json byte for byte; this test validates that same file through
Graph, so a change on either side fails one of the two.
"""
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2] / "src" / "lib"))

from graph.models import Graph  # noqa: E402

GOLDEN = pathlib.Path(__file__).parent / "fixtures" / "subgraph-campaign-003-depth2.json"


def test_depth_two_export_validates_against_graph():
    answer = json.loads(GOLDEN.read_text())
    g = Graph.model_validate(answer["graph"])
    ids = {str(n.id) for n in g.nodes}
    assert "council:record:art-of-abundant-living-raise-awareness-campaign-003" in ids
    assert answer["root"] == "record:art-of-abundant-living-raise-awareness-campaign-003" and answer["depth"] == 2
    kinds = {e.kind.value for e in g.edges}
    assert {"cites", "serves", "minted_by"} <= kinds


def test_private_node_is_only_a_structural_receipt():
    answer = json.loads(GOLDEN.read_text())
    g = Graph.model_validate(answer["graph"])
    private = [n for n in g.nodes if n.attrs.get("redacted")]
    assert [str(n.id) for n in private] == ["council:record:private-seed-bar-001"]
    assert private[0].title == "" and str(private[0].attrs["receipt"]).startswith("sha256:")
    assert "My private seed" not in GOLDEN.read_text()


def test_quest_keeps_its_campaign():
    g = Graph.model_validate(json.loads(GOLDEN.read_text())["graph"])
    quest = next(n for n in g.nodes if n.kind == "quest")
    assert str(quest.campaign) == "council:campaign:art-of-abundant-living-raise-awareness-campaign-003"
