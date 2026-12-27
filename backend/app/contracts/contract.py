"""DesignContract, SurfaceBinding and the deterministic resolver. No model calls anywhere."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from .findings import Finding
from .provenance import ContractRef, SourceRef, sha256_of
from .rules import Rule, loosening

STRICT = ConfigDict(extra="forbid", frozen=True)
Surface = Literal["web-3d", "sprite-2d", "ui-card", "workadventure", "patreon-phone"]
EntityKind = Literal["character", "environment", "ui-surface", "object"]


class DesignContract(BaseModel):
    model_config = STRICT
    contract_id: str = Field(min_length=1)
    version: int = Field(ge=1)
    entity_kind: EntityKind
    inherits: tuple[ContractRef, ...] = ()
    surfaces: tuple[Surface, ...] = Field(min_length=1)
    sources: tuple[SourceRef, ...] = ()
    rules: tuple[Rule, ...] = Field(min_length=1)

    @model_validator(mode="after")
    def _unique_rules(self) -> "DesignContract":
        ids = [r.ident() for r in self.rules]
        if len(set(ids)) != len(ids):
            raise ValueError("two rules share the same (kind, key)")
        if any(p.contract_id == self.contract_id for p in self.inherits):
            raise ValueError("a contract cannot inherit itself")
        return self

    @property
    def sha256(self) -> str:
        return sha256_of(self)

    def ref(self) -> ContractRef:
        return ContractRef(contract_id=self.contract_id, version=self.version, sha256=self.sha256)


class SurfaceBinding(BaseModel):
    """Entity x surface -> the contract that governs it there, optionally derived from another surface's binding."""

    model_config = STRICT
    entity: str = Field(min_length=1)
    surface: Surface
    contract_ref: ContractRef
    derived_from: ContractRef | None = None

    @model_validator(mode="after")
    def _not_self(self) -> "SurfaceBinding":
        if self.derived_from and self.derived_from.contract_id == self.contract_ref.contract_id:
            raise ValueError("a binding cannot derive from its own contract")
        return self


class Conflict(BaseModel):
    """A loosening a child tried. It is an author-gate item and is never silently resolved: the parent rule stays in force."""

    model_config = STRICT
    contract_id: str
    parent_id: str
    rule: str  # "kind:key"
    reasons: tuple[str, ...]


class EffectiveContract(BaseModel):
    model_config = STRICT
    contract_id: str
    version: int
    sha256: str
    chain: tuple[str, ...]  # root-first ids that fed this result
    rules: tuple[Rule, ...]
    conflicts: tuple[Conflict, ...]
    findings: tuple[Finding, ...] = ()

    @property
    def ok(self) -> bool:
        return not self.conflicts and not self.findings


def resolve(contract: DesignContract, registry: dict[str, DesignContract]) -> EffectiveContract:
    """Merge a contract over its ancestors. Output order is fixed (sorted), so two runs give identical bytes."""
    conflicts: list[Conflict] = []
    findings: list[Finding] = []
    chain: list[str] = []

    def walk(c: DesignContract, seen: tuple[str, ...]) -> dict[tuple[str, str], Rule]:
        if c.contract_id in seen:
            findings.append(Finding(requirement=c.contract_id, tier="binding", reason="inheritance cycle: " + " > ".join(seen + (c.contract_id,)), fix="Remove the inherits edge that closes the loop."))
            return {}
        merged: dict[tuple[str, str], Rule] = {}
        for ref in sorted(c.inherits, key=lambda r: r.contract_id):
            parent = registry.get(ref.contract_id)
            if parent is None:
                findings.append(Finding(requirement=ref.contract_id, tier="source", reason=f"{c.contract_id} inherits {ref.contract_id}, which is not in the registry", fix="File the parent contract or remove the edge."))
                continue
            if ref.sha256 and ref.sha256 != parent.sha256:
                findings.append(Finding(requirement=ref.contract_id, tier="source", reason=f"stale pin: {c.contract_id} pins {ref.sha256[:12]}, parent is {parent.sha256[:12]}", fix="Re-pin the parent sha or revert the parent."))
            for ident, rule in walk(parent, seen + (c.contract_id,)).items():
                prior = merged.get(ident)
                if prior is not None and prior != rule:
                    # two parents disagree: keep the tighter by trying both directions; if neither tightens, conflict
                    if not loosening(prior, rule):
                        merged[ident] = rule
                    elif loosening(rule, prior):
                        conflicts.append(Conflict(contract_id=c.contract_id, parent_id=parent.contract_id, rule=":".join(ident), reasons=tuple(sorted(loosening(prior, rule)))))
                else:
                    merged[ident] = rule
        for rule in sorted(c.rules, key=lambda r: r.ident()):
            ident = rule.ident()
            base = merged.get(ident)
            if base is None:
                merged[ident] = rule
                continue
            reasons = loosening(base, rule)
            if reasons:
                conflicts.append(Conflict(contract_id=c.contract_id, parent_id=",".join(sorted(p.contract_id for p in c.inherits)), rule=":".join(ident), reasons=tuple(sorted(reasons))))
            else:
                merged[ident] = rule
        if c.contract_id not in chain:
            chain.append(c.contract_id)
        return merged

    merged = walk(contract, ())
    seen_c: set[tuple[str, str, tuple[str, ...]]] = set()
    uniq: list[Conflict] = []
    for cf in sorted(conflicts, key=lambda x: (x.contract_id, x.rule, x.parent_id, x.reasons)):
        k = (cf.contract_id, cf.rule, cf.reasons)
        if k not in seen_c:
            seen_c.add(k)
            uniq.append(cf)
    return EffectiveContract(
        contract_id=contract.contract_id,
        version=contract.version,
        sha256=contract.sha256,
        chain=tuple(chain),
        rules=tuple(merged[i] for i in sorted(merged)),
        conflicts=tuple(uniq),
        findings=tuple(sorted(findings, key=lambda f: (f.requirement, f.reason))),
    )
