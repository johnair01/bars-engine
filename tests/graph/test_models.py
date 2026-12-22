import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import pytest
from pydantic import ValidationError

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "src" / "lib"))
from graph.models import (  # noqa: E402
    AddNodeInput, CrossGraphLink, Edge, Graph, GraphId, LinkState, MoveRefused, NodeReceipt, QuestNode, RecordNode,
    NODE_KINDS, add_node_move, contribute, node_sha256,
)

T = datetime(2026, 12, 18, tzinfo=timezone.utc)
FIX = Path(__file__).parent / "fixtures" / "campaign-003.json"


def test_fixture_validates_and_round_trips():
    g = Graph.model_validate(json.loads(FIX.read_text()))
    assert len(g.nodes) == 6 and g.nodes[0].kind == "campaign"
    again = Graph.model_validate_json(g.model_dump_json())
    assert again == g
    assert again.model_dump_json() == g.model_dump_json()


def test_every_kind_discriminates():
    assert len(NODE_KINDS) == 12
    for k in NODE_KINDS:
        extra = {"campaign": "x:campaign:c"} if k == "quest" else {"player_id": "p1"} if k == "player" else {}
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


# --- player graphs and contributions (Wendell, 2026-12-18) ------------------------------

def player_graph(**node_overrides):
    return Graph.model_validate({"id": "player-p1", "nodes": [
        {"kind": "player", "id": "player-p1:player:p1", "player_id": "p1", "title": "Player one"},
        {"kind": "bar", "id": "player-p1:bar:b1", "title": "My private words", "move_type": "wakeUp",
         **node_overrides},
        {"kind": "vibeulon", "id": "player-p1:vibeulon:v1"},
        {"kind": "person", "id": "player-p1:person:p1"},
    ], "edges": [
        {"src": "player-p1:vibeulon:v1", "dst": "player-p1:person:p1", "kind": "held_by", "source": "t",
         "created_at": T.isoformat()},
    ]})


def campaign_graph():
    return Graph.model_validate({"id": "camp-1", "nodes": [
        {"kind": "campaign", "id": "camp-1:campaign:c1", "owner": "wendell"},
        {"kind": "quest", "id": "camp-1:quest:q1", "campaign": "camp-1:campaign:c1"},
    ]})


def test_player_graph_validates_and_is_owned_by_its_player():
    g = player_graph()
    assert g.owner is not None and g.owner.kind == "player" and g.owner.owns_graph
    assert Graph.model_validate_json(g.model_dump_json()) == g
    assert campaign_graph().owner.kind == "campaign"


def test_player_graph_has_one_owner_and_no_campaign():
    base = player_graph().model_dump(mode="json")
    two = {**base, "nodes": base["nodes"] + [{"kind": "player", "id": "player-p1:player:p2", "player_id": "p2"}]}
    with pytest.raises(ValidationError, match="one owner"):
        Graph.model_validate(two)
    camp = {**base, "nodes": base["nodes"] + [{"kind": "campaign", "id": "player-p1:campaign:c"}]}
    with pytest.raises(ValidationError, match="no campaign"):
        Graph.model_validate(camp)


def test_held_by_runs_from_vibeulon_to_person():
    Edge(src="g:vibeulon:v", dst="g:person:agent:claude", kind="held_by", source="t", created_at=T)
    with pytest.raises(ValidationError, match="held_by"):
        Edge(src="g:vibeulon:v", dst="g:quest:q", kind="held_by", source="t", created_at=T)


def test_contribute_is_accepted_by_the_player_only_then_the_campaign_completes_it():
    c = contribute(player_graph(), campaign_graph(),
                   {"src": "player-p1:bar:b1", "dst": "camp-1:quest:q1", "by": "p1", "at": T})
    assert c.link.state is LinkState.proposed
    assert [a.graph for a in c.link.accepted] == ["player-p1"]
    done = c.link.accept("camp-1", "wendell", T)
    assert done.state is LinkState.accepted and {a.graph for a in done.accepted} == {"player-p1", "camp-1"}
    turned_down = c.link.reject("wendell", T)
    assert turned_down.state is LinkState.rejected


def test_a_private_node_leaves_only_as_a_redacted_receipt():
    g = player_graph()
    c = contribute(g, campaign_graph(), {"src": "player-p1:bar:b1", "dst": "camp-1:quest:q1", "by": "p1", "at": T})
    r = c.receipt
    assert r.redacted and r.node is None and r.kind == "bar"
    assert r.sha256 == node_sha256(g.node("player-p1:bar:b1"))
    assert "My private words" not in c.model_dump_json()
    with pytest.raises(ValidationError):
        NodeReceipt(id=r.id, kind=r.kind, sha256=r.sha256, redacted=True, node=g.node("player-p1:bar:b1"))


def test_a_shared_node_travels_whole_and_must_match_its_hash():
    g = player_graph()
    c = contribute(g, campaign_graph(),
                   {"src": "player-p1:bar:b1", "dst": "camp-1:quest:q1", "by": "p1", "at": T, "share": True})
    assert not c.receipt.redacted and c.receipt.node.title == "My private words"
    other = player_graph(title="Different words").node("player-p1:bar:b1")
    with pytest.raises(ValidationError, match="match"):
        NodeReceipt(id=c.receipt.id, kind="bar", sha256=c.receipt.sha256, redacted=False, node=other)


def test_contribute_refuses_wrong_graphs_and_missing_nodes():
    p, k = player_graph(), campaign_graph()
    ok = {"src": "player-p1:bar:b1", "dst": "camp-1:quest:q1", "by": "p1", "at": T}
    with pytest.raises(MoveRefused, match="not owned by a player"):
        contribute(k, k, ok)
    with pytest.raises(MoveRefused, match="one campaign"):
        contribute(p, p, ok)
    with pytest.raises(MoveRefused, match="is not a node"):
        contribute(p, k, {**ok, "src": "player-p1:bar:nope"})
    with pytest.raises(MoveRefused, match="is not a node"):
        contribute(p, k, {**ok, "dst": "camp-1:quest:nope"})
    with pytest.raises(MoveRefused, match="src must be"):
        contribute(p, k, {**ok, "src": "camp-1:quest:q1"})
