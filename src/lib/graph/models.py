"""Typed graph layer, slice 1/4: Pydantic v2 models only.

No tools, exports or model calls. Every transition is a pure function of its input.
Author rules (Wendell, 2026-12-16): campaigns have graphs, quests do not (a quest is a
node inside its campaign graph); vibeulons attach to quests via minted_by / bought and
roll up to the campaign graph; a cross-graph link is a proposal until each graph's
owner accepts.
"""
from __future__ import annotations

import re
from datetime import datetime
from enum import Enum
from typing import Annotated, Callable, Generic, Literal, Optional, TypeVar, Union

from pydantic import BaseModel, ConfigDict, Field, RootModel, field_validator, model_validator

NODE_KINDS = ("record", "row", "ticket", "goal", "vibeulon", "pr", "live", "campaign", "quest")
_SEG = r"[A-Za-z0-9][A-Za-z0-9._\-]*"
_GRAPH_RE = re.compile(rf"^({_SEG}):({'|'.join(NODE_KINDS)}):({_SEG}(?::{_SEG})*)$")


class _Frozen(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


class GraphId(RootModel[str]):
    """Namespaced id: <graph>:<kind>:<id>, e.g. council:record:<id>."""
    model_config = ConfigDict(frozen=True)

    @field_validator("root")
    @classmethod
    def _check(cls, v: str) -> str:
        if not _GRAPH_RE.match(v):
            raise ValueError(f"GraphId must look like <graph>:<kind>:<id> with kind in {NODE_KINDS}, got {v!r}")
        return v

    @property
    def graph(self) -> str:
        return self.root.split(":", 2)[0]

    @property
    def kind(self) -> str:
        return self.root.split(":", 2)[1]

    @property
    def local_id(self) -> str:
        return self.root.split(":", 2)[2]

    def __hash__(self) -> int:
        return hash(self.root)

    def __str__(self) -> str:
        return self.root


class _NodeBase(_Frozen):
    id: GraphId
    title: str = ""
    attrs: dict[str, object] = Field(default_factory=dict)

    @model_validator(mode="after")
    def _kind_matches_id(self):
        if self.id.kind != self.kind:  # type: ignore[attr-defined]
            raise ValueError(f"id kind {self.id.kind!r} does not match node kind {self.kind!r}")  # type: ignore[attr-defined]
        return self


class RecordNode(_NodeBase):
    kind: Literal["record"] = "record"
    record_kind: str = ""
    status: str = ""
    path: str = ""


class RowNode(_NodeBase):
    kind: Literal["row"] = "row"
    row_kind: str = ""


class TicketNode(_NodeBase):
    kind: Literal["ticket"] = "ticket"
    lane: str = ""
    state: str = ""


class GoalNode(_NodeBase):
    kind: Literal["goal"] = "goal"


class VibeulonNode(_NodeBase):
    kind: Literal["vibeulon"] = "vibeulon"
    amount: int = Field(default=1, ge=1)


class PrNode(_NodeBase):
    kind: Literal["pr"] = "pr"
    repo: str = ""
    number: Optional[int] = None


class LiveNode(_NodeBase):
    kind: Literal["live"] = "live"
    path: str = ""


class CampaignNode(_NodeBase):
    """A campaign owns a graph; graph_id names it."""
    kind: Literal["campaign"] = "campaign"
    owner: str = ""

    @property
    def owns_graph(self) -> bool:
        return True


class QuestNode(_NodeBase):
    """A quest has no graph of its own: it lives inside its campaign's graph."""
    kind: Literal["quest"] = "quest"
    campaign: GraphId

    @field_validator("campaign")
    @classmethod
    def _campaign_kind(cls, v: GraphId) -> GraphId:
        if v.kind != "campaign":
            raise ValueError("a quest's campaign must be a campaign node id")
        return v

    @property
    def owns_graph(self) -> bool:
        return False


Node = Annotated[
    Union[RecordNode, RowNode, TicketNode, GoalNode, VibeulonNode, PrNode, LiveNode, CampaignNode, QuestNode],
    Field(discriminator="kind"),
]


class EdgeKind(str, Enum):
    blocks = "blocks"
    serves = "serves"
    supersedes = "supersedes"
    answers = "answers"
    built_by = "built_by"
    parent = "parent"
    posted_in = "posted_in"
    cites = "cites"
    inherits = "inherits"
    minted_by = "minted_by"
    bought = "bought"


class Edge(_Frozen):
    src: GraphId
    dst: GraphId
    kind: EdgeKind
    source: str = Field(min_length=1, description="who or what asserted this edge")
    created_at: datetime

    @model_validator(mode="after")
    def _vibeulon_edges(self):
        # vibeulons attach to quests via minted_by / bought (vibeulon -> quest)
        if self.kind in (EdgeKind.minted_by, EdgeKind.bought):
            if self.src.kind != "vibeulon" or self.dst.kind != "quest":
                raise ValueError(f"{self.kind.value} runs from a vibeulon to a quest")
        return self


class LinkState(str, Enum):
    proposed = "proposed"
    accepted = "accepted"
    rejected = "rejected"


class Acceptance(_Frozen):
    graph: str
    by: str
    at: datetime


class CrossGraphLink(_Frozen):
    """A link between nodes of different graphs. A proposal until each graph's owner accepts."""
    src: GraphId
    dst: GraphId
    kind: EdgeKind
    proposed_by: str
    proposed_at: datetime
    state: LinkState = LinkState.proposed
    accepted: tuple[Acceptance, ...] = ()
    rejected_by: Optional[str] = None
    rejected_at: Optional[datetime] = None

    @model_validator(mode="after")
    def _check(self):
        if self.src.graph == self.dst.graph:
            raise ValueError("a cross-graph link joins two different graphs")
        graphs = {a.graph for a in self.accepted}
        if not graphs <= {self.src.graph, self.dst.graph}:
            raise ValueError("acceptances must come from the two linked graphs")
        if len(graphs) != len(self.accepted):
            raise ValueError("each graph's owner accepts once")
        if self.state is LinkState.accepted and graphs != {self.src.graph, self.dst.graph}:
            raise ValueError("accepted needs both graph owners")
        if self.state is LinkState.proposed and len(graphs) == 2:
            raise ValueError("both owners accepted: state must be accepted")
        if self.state is LinkState.rejected and not (self.rejected_by and self.rejected_at):
            raise ValueError("rejected records who and when")
        return self

    def accept(self, graph: str, by: str, at: datetime) -> "CrossGraphLink":
        if self.state is not LinkState.proposed:
            raise ValueError(f"cannot accept a {self.state.value} link")
        if graph not in (self.src.graph, self.dst.graph):
            raise ValueError(f"{graph!r} owns neither end")
        if any(a.graph == graph for a in self.accepted):
            raise ValueError(f"{graph!r} already accepted")
        acc = (*self.accepted, Acceptance(graph=graph, by=by, at=at))
        state = LinkState.accepted if len(acc) == 2 else LinkState.proposed
        return self.model_copy(update={"accepted": acc, "state": state})

    def reject(self, by: str, at: datetime) -> "CrossGraphLink":
        if self.state is not LinkState.proposed:
            raise ValueError(f"cannot reject a {self.state.value} link")
        return self.model_copy(update={"state": LinkState.rejected, "rejected_by": by, "rejected_at": at})


class Graph(_Frozen):
    """One campaign's (or other owner's) graph: a pure value."""
    id: str
    nodes: tuple[Node, ...] = ()
    edges: tuple[Edge, ...] = ()

    @model_validator(mode="after")
    def _check(self):
        ids = [str(n.id) for n in self.nodes]
        if len(set(ids)) != len(ids):
            raise ValueError("duplicate node id")
        for n in self.nodes:
            if n.id.graph != self.id:
                raise ValueError(f"node {n.id} belongs to graph {n.id.graph!r}, not {self.id!r}")
        known = set(ids)
        for e in self.edges:
            for end in (e.src, e.dst):
                if end.graph == self.id and str(end) not in known:
                    raise ValueError(f"edge end {end} is not a node of {self.id!r}")
        return self


I = TypeVar("I", bound=BaseModel)


class Move(_Frozen, Generic[I]):
    """A typed move: input, precondition, postcondition. Deterministic; no model calls.

    apply(graph, input) -> new Graph (graph is immutable). Precondition is checked on
    the old graph, postcondition on the new one.
    """
    name: str
    input_type: type
    precondition: Callable[[Graph, BaseModel], bool]
    transition: Callable[[Graph, BaseModel], Graph]
    postcondition: Callable[[Graph, Graph, BaseModel], bool]

    def apply(self, graph: Graph, raw: Union[BaseModel, dict]) -> Graph:
        inp = raw if isinstance(raw, self.input_type) else self.input_type.model_validate(raw)
        if not self.precondition(graph, inp):
            raise MoveRefused(f"{self.name}: precondition failed")
        out = self.transition(graph, inp)
        out = Graph.model_validate(out.model_dump())  # a move cannot return an invalid graph
        if not self.postcondition(graph, out, inp):
            raise MoveRefused(f"{self.name}: postcondition failed")
        return out


class MoveRefused(Exception):
    pass


class AddNodeInput(_Frozen):
    node: Node


def add_node_move() -> Move:
    """Reference move: add one node to a graph."""
    def pre(g: Graph, i: AddNodeInput) -> bool:  # type: ignore[override]
        return str(i.node.id) not in {str(n.id) for n in g.nodes}

    def run(g: Graph, i: AddNodeInput) -> Graph:  # type: ignore[override]
        return g.model_copy(update={"nodes": (*g.nodes, i.node)})

    def post(old: Graph, new: Graph, i: AddNodeInput) -> bool:  # type: ignore[override]
        return len(new.nodes) == len(old.nodes) + 1

    return Move(name="add_node", input_type=AddNodeInput, precondition=pre, transition=run, postcondition=post)
