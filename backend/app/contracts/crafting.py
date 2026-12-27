"""V1 contract for a cultivated fruit offered to a Builder at a workbench.

This is a pure admission contract. Persistence, grants, and source qualification
must be read from their existing authorities before constructing these values.
No model here plants a BAR, spends material, mints currency, or installs an asset.
"""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


STRICT = ConfigDict(extra="forbid", frozen=True, str_strip_whitespace=True)
Use = Literal["reference", "consume"]
Reason = Literal[
    "fruit_not_accepted", "missing_material", "incompatible_material",
    "permission_missing", "builder_not_authorized", "station_unavailable",
    "stale_offer", "duplicate_conflict",
]


class Fruit(BaseModel):
    model_config = STRICT
    ref: str = Field(min_length=1)
    kind: str = Field(min_length=1)
    source_ref: str = Field(min_length=1)
    owner_id: str = Field(min_length=1)
    acceptance_ref: str = Field(min_length=1)
    permission_ref: str = Field(min_length=1)
    scope: str = Field(min_length=1)
    quantity: int = Field(ge=1)


class Ingredient(BaseModel):
    model_config = STRICT
    kind: str = Field(min_length=1)
    quantity: int = Field(ge=1)
    use: Use


class Recipe(BaseModel):
    model_config = STRICT
    ref: str = Field(min_length=1)
    version: str = Field(min_length=1)
    station_ref: str = Field(min_length=1)
    output_kind: str = Field(min_length=1)
    ingredients: tuple[Ingredient, ...] = Field(min_length=1)
    checks: tuple[str, ...] = Field(min_length=1)
    refusals: tuple[str, ...] = Field(min_length=1)

    @model_validator(mode="after")
    def distinct_kinds(self) -> "Recipe":
        if len({item.kind for item in self.ingredients}) != len(self.ingredients):
            raise ValueError("ingredient kinds must be distinct")
        return self


class CraftOffer(BaseModel):
    model_config = STRICT
    ticket_ref: str = Field(min_length=1)
    frame_ref: str = Field(min_length=1)
    state_digest: str = Field(min_length=1)
    actor_id: str = Field(min_length=1)
    builder_grant_ref: str | None = None
    station_available: bool
    recipe: Recipe
    fruit: tuple[Fruit, ...] = ()
    blockers: tuple[Reason, ...]

    @model_validator(mode="after")
    def blockers_match_inputs(self) -> "CraftOffer":
        expected = set()
        if not self.builder_grant_ref:
            expected.add("builder_not_authorized")
        if not self.station_available:
            expected.add("station_unavailable")
        kinds: dict[str, int] = {}
        for fruit in self.fruit:
            kinds[fruit.kind] = kinds.get(fruit.kind, 0) + fruit.quantity
        for item in self.recipe.ingredients:
            if kinds.get(item.kind, 0) < item.quantity:
                expected.add("missing_material")
        if set(kinds) - {item.kind for item in self.recipe.ingredients}:
            expected.add("incompatible_material")
        if len({fruit.ref for fruit in self.fruit}) != len(self.fruit):
            raise ValueError("fruit refs must be distinct")
        # A missing material or authority may have a more specific source
        # refusal attached by the canonical reader, but may not be omitted.
        if not expected.issubset(set(self.blockers)):
            raise ValueError("offer omits required blockers")
        if not expected and self.blockers:
            raise ValueError("ready offer cannot carry blockers")
        return self

    @property
    def ready(self) -> bool:
        return not self.blockers


class CraftAttempt(BaseModel):
    model_config = STRICT
    idempotency_key: str = Field(min_length=1)
    offer: CraftOffer
    submitted_digest: str = Field(min_length=1)
    actor_id: str = Field(min_length=1)
    candidate_ref: str = Field(min_length=1)

    @model_validator(mode="after")
    def admitted(self) -> "CraftAttempt":
        if not self.offer.ready:
            raise ValueError("blocked offer cannot craft")
        if self.submitted_digest != self.offer.state_digest:
            raise ValueError("stale offer")
        if self.actor_id != self.offer.actor_id:
            raise ValueError("actor does not hold offer")
        return self


class CraftReceipt(BaseModel):
    """Candidate only; qualification and installation are separate receipts."""

    model_config = STRICT
    attempt_key: str = Field(min_length=1)
    actor_id: str = Field(min_length=1)
    station_ref: str = Field(min_length=1)
    recipe_ref: str = Field(min_length=1)
    recipe_version: str = Field(min_length=1)
    fruit_refs: tuple[str, ...] = Field(min_length=1)
    candidate_ref: str = Field(min_length=1)
    checks: tuple[str, ...] = ()
    status: Literal["candidate"] = "candidate"


def candidate_receipt(attempt: CraftAttempt, existing: CraftReceipt | None = None) -> CraftReceipt:
    """Pure idempotency check; caller must transact against its existing store."""
    if existing is not None:
        if existing.attempt_key != attempt.idempotency_key:
            raise ValueError("existing receipt belongs to another attempt")
        if (existing.actor_id, existing.candidate_ref, existing.recipe_ref,
            existing.recipe_version, existing.station_ref, existing.fruit_refs) != (
            attempt.actor_id, attempt.candidate_ref, attempt.offer.recipe.ref,
            attempt.offer.recipe.version, attempt.offer.recipe.station_ref,
            tuple(f.ref for f in attempt.offer.fruit)
        ):
            raise ValueError("duplicate key with different output")
        return existing
    return CraftReceipt(
        attempt_key=attempt.idempotency_key,
        actor_id=attempt.actor_id,
        station_ref=attempt.offer.recipe.station_ref,
        recipe_ref=attempt.offer.recipe.ref,
        recipe_version=attempt.offer.recipe.version,
        fruit_refs=tuple(f.ref for f in attempt.offer.fruit),
        candidate_ref=attempt.candidate_ref,
    )
