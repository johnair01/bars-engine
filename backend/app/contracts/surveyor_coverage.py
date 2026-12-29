"""Versioned, read-only Surveyor receipt for a single Council board-edge snapshot.

This contract deliberately does not assert coverage of moves, awards, tickets, or the world.
"""
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class EdgeCoverageReceipt(BaseModel):
    model_config = ConfigDict(extra="forbid")
    version: Literal["surveyor-board-edges-v1"]
    scope: Literal["board_edges"]
    status: Literal["complete", "partial"]
    worldCoverage: Literal["partial"]
    snapshotAt: str | None
    pages: int = Field(ge=0)
    rawEdges: int = Field(ge=0)
    typedEdges: int = Field(ge=0)
    omitted: int = Field(ge=0)
    redacted: int = Field(ge=0)
    distinctTypedNodes: int = Field(ge=0)
    digest: str = Field(pattern=r"^[a-f0-9]{64}$")
    nextCursor: str | None
    unknowns: list[str]

    @model_validator(mode="after")
    def consistent_coverage(self) -> "EdgeCoverageReceipt":
        if self.typedEdges > self.rawEdges:
            raise ValueError("typedEdges cannot exceed rawEdges")
        if self.status == "complete" and (self.pages == 0 or self.nextCursor is not None or self.unknowns):
            raise ValueError("complete board-edge coverage needs a terminal chain without unknowns")
        if self.status == "partial" and not self.unknowns:
            raise ValueError("partial coverage names why")
        return self


class ProvenanceEntry(BaseModel):
    model_config = ConfigDict(extra="forbid")
    awardId: str
    vibeulonIds: list[str]
    target: str | None
    moveId: str | None
    ticketId: str | None
    questId: str | None
    workerId: str | None
    workerClass: str | None


class ProvenanceReceipt(BaseModel):
    model_config = ConfigDict(extra="forbid")
    version: Literal["surveyor-move-award-v1"]
    status: Literal["complete", "partial"]
    source: Literal["board_saves"]
    window: dict[str, str]
    readSaves: int = Field(ge=0)
    distinctMoves: int = Field(ge=0)
    distinctAwards: int = Field(ge=0)
    humanReports: int = Field(ge=0)
    mintedVibeulons: int = Field(ge=0)
    entries: list[ProvenanceEntry]
    unknown: dict[str, int]
    nextSeq: str | None
    errors: list[str]

    @model_validator(mode="after")
    def complete_source(self) -> "ProvenanceReceipt":
        if self.status == "complete" and (self.nextSeq is not None or self.errors):
            raise ValueError("complete provenance needs terminal source traversal")
        return self


class SurveyorRunReceipt(BaseModel):
    model_config = ConfigDict(extra="forbid")
    version: Literal["surveyor-run-v1"]
    ticket: str
    at: str
    status: Literal["bounded_complete", "partial"]
    worldCoverage: Literal["partial"]
    graph: EdgeCoverageReceipt
    provenance: ProvenanceReceipt
    nativeNext: dict[str, object] | None
    queue: dict[str, object] | None
    unknowns: list[str]

    @model_validator(mode="after")
    def bounded_only(self) -> "SurveyorRunReceipt":
        if self.status == "bounded_complete" and (self.graph.status != "complete" or self.provenance.status != "complete"
                                                  or self.nativeNext is None or self.queue is None or self.unknowns):
            raise ValueError("bounded complete needs all named sources, not a world-census claim")
        return self
