import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import pytest
from pydantic import ValidationError

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "src" / "lib"))
from graph.models import (  # noqa: E402
    AddNodeInput, CrossGraphLink, Edge, Graph, GraphId, LinkState, MoveRefused, QuestNode, RecordNode,
    NODE_KINDS, add_node_move,
)

T = datetime(2026, 12, 18, tzinfo=timezone.utc)
FIX = Path(__file__).parent / "fixtures" / "campaign-003.json"


def test_fixture_validates_and_round_trips():
    g = Graph.model_validate(json.loads(FIX.read_text()))
    assert len(g.nodes) == 6 and g.nodes[0].kind == "campaign"
    again = Graph.model_validate_json(g.model_dump_json())
    assert again == g
    assert again.model_dump_json() == g.model_dump_json()


def test_nine_kinds_discriminate():
    assert len(NODE_KINDS) == 9
    for k in NODE_KINDS:
        extra = {"campaign": "x:campaign:c"} if k == "quest" else {}
        g = Graph.model_validate({"id": "x", "nodes": [{"kind": k, "id": f"x:{k}:n1", **extra}]})
        assert g.nodes[0].kind == k


def test_graph_id_parts_and_rejects():
    i = GraphId("council:record:abc-1")
    assert (i.graph, i.kind, i.local_id) == ("council", "record", "abc-1")
    for bad in ("record:abc", "council:nope:x", "a b:record:x"):
        with pytest.raises(ValidationError):
            GraphId(bad)


def test_kind_must_match_id():
    with pytest.raises(ValidationError):
        RecordNode(id="council:row:x")


def test_quests_have_no_graph_campaigns_do():
    q = QuestNode(id="c:quest:q", campaign="c:campaign:k")
    assert q.owns_graph is False
    with pytest.raises(ValidationError):
        QuestNode(id="c:quest:q", campaign="c:record:k")


def test_vibeulon_edges_attach_to_quests():
    Edge(src="c:vibeulon:v", dst="c:quest:q", kind="bought", source="t", created_at=T)
    with pytest.raises(ValidationError):
        Edge(src="c:vibeulon:v", dst="c:campaign:k", kind="minted_by", source="t", created_at=T)


def test_cross_graph_link_needs_both_owners():
    l = CrossGraphLink(src="a:record:x", dst="b:record:y", kind="cites", proposed_by="claude", proposed_at=T)
    assert l.state is LinkState.proposed
    l1 = l.accept("a", "alice", T)
    assert l1.state is LinkState.proposed
    l2 = l1.accept("b", "bob", T)
    assert l2.state is LinkState.accepted and {a.by for a in l2.accepted} == {"alice", "bob"}
    with pytest.raises(ValueError):
        l1.accept("a", "alice", T)
    with pytest.raises(ValueError):
        l2.reject("bob", T)
    r = l.reject("bob", T)
    assert r.state is LinkState.rejected and r.rejected_by == "bob"
    with pytest.raises(ValidationError):
        CrossGraphLink(src="a:record:x", dst="a:record:y", kind="cites", proposed_by="c", proposed_at=T)
    with pytest.raises(ValidationError):
        l.model_copy(update={"state": LinkState.accepted}).model_validate(
            {**l.model_dump(), "state": "accepted"})


def test_move_is_deterministic_and_checked():
    g = Graph(id="c")
    m = add_node_move()
    inp = {"node": {"kind": "goal", "id": "c:goal:g1", "title": "Be seen"}}
    a, b = m.apply(g, inp), m.apply(g, inp)
    assert a == b and a.model_dump_json() == b.model_dump_json()
    assert len(g.nodes) == 0  # input graph untouched
    with pytest.raises(MoveRefused):
        m.apply(a, inp)  # precondition: no duplicates
    with pytest.raises(ValidationError):
        m.apply(g, {"node": {"kind": "goal", "id": "c:row:g1"}})
