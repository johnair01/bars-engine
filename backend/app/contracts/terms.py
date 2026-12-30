"""The term registry as a typed document: council/terms.yaml, checked.

faces.yaml `term_pass` fixes the states and says only Wendell locks. This adds what a term needs before two
environments can share it: what its definition rests on, how each environment spells it, and where two sources disagree.
"""
from __future__ import annotations

from pathlib import Path
from typing import Literal

import yaml
from pydantic import BaseModel, Field, model_validator

from .provenance import STRICT

REGISTRY = Path(__file__).resolve().parents[3] / "council" / "terms.yaml"

State = Literal["harvested", "candidate", "proposed", "locked", "not_yet", "retired", "not_a_term"]
# ruled: his own words define it. recorded: a council file defines it and he has not ruled on that wording.
# code_only: only code gives it a meaning. undefined: it is in use and nothing defines it.
Basis = Literal["ruled", "recorded", "code_only", "undefined"]
Environment = Literal["ontology", "db", "typescript", "python", "mcp", "docs"]


class Conflict(BaseModel):
    """Two sources give one term different meanings."""

    model_config = STRICT
    where: str = Field(min_length=1)
    says: str = Field(min_length=1)


class Term(BaseModel):
    model_config = STRICT
    term: str = Field(min_length=1)
    state: State
    whose: str = Field(min_length=1)
    source: str = Field(min_length=1)
    plain: str = Field(min_length=1)
    register_: tuple[Literal["council", "product", "book"], ...] = Field(alias="register", min_length=1)
    council_recommends: str = ""
    why: str = ""
    eli5: str = ""
    usage: str = ""
    flag: str = ""
    ruling: str = ""
    glossary: str = ""
    # Typed core terms carry an id; the older council phrases do not need one.
    id: str | None = Field(default=None, pattern=r"^[a-z][a-z0-9_]*$")
    basis: Basis | None = None
    quote: str = ""
    keys: dict[Environment, tuple[str, ...]] = Field(default_factory=dict)
    conflicts: tuple[Conflict, ...] = ()
    needs: str = ""  # the one decision that would close the hole

    @model_validator(mode="after")
    def _evidence(self) -> "Term":
        if self.state == "locked" and not self.ruling:
            raise ValueError("only Wendell locks a term: 'locked' needs his ruling")
        if (self.id is None) != (self.basis is None):
            raise ValueError("a typed term carries both id and basis")
        if self.basis == "ruled" and not self.quote:
            raise ValueError("basis 'ruled' needs his exact words in quote")
        if self.basis != "ruled" and self.quote:
            raise ValueError("quote holds his words, so it belongs only on a ruled term")
        if self.is_hole and not self.needs:
            raise ValueError("an undefined or conflicting term must say what would settle it")
        return self

    @property
    def is_hole(self) -> bool:
        return self.id is not None and (self.basis == "undefined" or bool(self.conflicts))


class Registry(BaseModel):
    model_config = STRICT
    terms: tuple[Term, ...]

    @model_validator(mode="after")
    def _unique(self) -> "Registry":
        for names in ([t.term for t in self.terms], [t.id for t in self.terms if t.id]):
            twice = sorted({n for n in names if names.count(n) > 1})
            if twice:
                raise ValueError(f"defined twice: {', '.join(twice)}")
        return self

    @classmethod
    def load(cls, path: Path = REGISTRY) -> "Registry":
        return cls.model_validate(yaml.safe_load(path.read_text()))

    @property
    def by_id(self) -> dict[str, Term]:
        return {t.id: t for t in self.terms if t.id}

    @property
    def holes(self) -> tuple[Term, ...]:
        return tuple(t for t in self.terms if t.is_hole)
