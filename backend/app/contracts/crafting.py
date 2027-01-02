"""V1 contract for qualified material offered to a Builder at a workbench.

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
    "not_planted", "harvest_missing", "fruit_not_accepted", "missing_material", "incompatible_material",
    "permission_missing", "builder_not_authorized", "station_unavailable",
    "stale_offer", "duplicate_conflict",
]
Origin = Literal["cultivated_fruit", "qualified_work"]


class CraftMaterial(BaseModel):
    model_config = STRICT
    ref: str = Field(min_length=1)
    kind: str = Field(min_length=1)
    source_ref: str = Field(min_length=1)
    origin: Origin
    planting_ref: str | None = None
    harvest_ref: str | None = None
    owner_id: str = Field(min_length=1)
    acceptance_ref: str = Field(min_length=1)
    permission_ref: str = Field(min_length=1)
    scope: str = Field(min_length=1)
    quantity: int = Field(ge=1)

    @model_validator(mode="after")
    def cultivation_lineage(self) -> "CraftMaterial":
        if self.origin == "cultivated_fruit" and (not self.planting_ref or not self.harvest_ref):
            raise ValueError("cultivated fruit requires planting and harvest receipts")
        return self


class SourceSnapshot(BaseModel):
    """Read from canonical farm, harvest, acceptance and permission authorities.

    A BAR or a PR alone has no acceptance or use grant. Cultivated fruit also
    needs planting and harvest; qualified existing work can have a distinct
    provenance path rather than fabricated retroactive Garden events.
    """

    model_config = STRICT
    ref: str = Field(min_length=1)
    kind: str = Field(min_length=1)
    source_ref: str = Field(min_length=1)
    origin: Origin
    owner_id: str = Field(min_length=1)
    planting_ref: str | None = None
    harvest_ref: str | None = None
    acceptance_ref: str | None = None
    permission_ref: str | None = None
    scope: str = Field(min_length=1)
    quantity: int = Field(ge=1)

    def admission(self) -> tuple[CraftMaterial | None, tuple[Reason, ...]]:
        blockers: list[Reason] = []
        if self.origin == "cultivated_fruit" and not self.planting_ref:
            blockers.append("not_planted")
        if self.origin == "cultivated_fruit" and not self.harvest_ref:
            blockers.append("harvest_missing")
        if not self.acceptance_ref:
            blockers.append("fruit_not_accepted")
        if not self.permission_ref:
            blockers.append("permission_missing")
        if blockers:
            return None, tuple(blockers)
        return CraftMaterial.model_validate(self.model_dump()), ()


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
    materials: tuple[CraftMaterial, ...] = ()
    blockers: tuple[Reason, ...]

    @model_validator(mode="after")
    def blockers_match_inputs(self) -> "CraftOffer":
        expected = set()
        if not self.builder_grant_ref:
            expected.add("builder_not_authorized")
        if not self.station_available:
            expected.add("station_unavailable")
        kinds: dict[str, int] = {}
        for material in self.materials:
            kinds[material.kind] = kinds.get(material.kind, 0) + material.quantity
        for item in self.recipe.ingredients:
            if kinds.get(item.kind, 0) < item.quantity:
                expected.add("missing_material")
        if set(kinds) - {item.kind for item in self.recipe.ingredients}:
            expected.add("incompatible_material")
        if len({material.ref for material in self.materials}) != len(self.materials):
            raise ValueError("material refs must be distinct")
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


def offer_from_snapshot(
    *, ticket_ref: str, frame_ref: str, state_digest: str, actor_id: str,
    builder_grant_ref: str | None, station_available: bool,
    recipe: Recipe, sources: tuple[SourceSnapshot, ...],
) -> CraftOffer:
    """Project a read-only station offer; only evidenced sources become fruit.

    The caller must read these snapshots from the authoritative stores and bind
    state_digest to their versions before offering an action. This pure function
    performs no writes and grants no authority of its own.
    """
    materials: list[CraftMaterial] = []
    blockers: set[Reason] = set()
    for source in sources:
        admitted, reasons = source.admission()
        if admitted is not None:
            materials.append(admitted)
        blockers.update(reasons)
    if not builder_grant_ref:
        blockers.add("builder_not_authorized")
    if not station_available:
        blockers.add("station_unavailable")
    kinds: dict[str, int] = {}
    for item in materials:
        kinds[item.kind] = kinds.get(item.kind, 0) + item.quantity
    if any(kinds.get(item.kind, 0) < item.quantity for item in recipe.ingredients):
        blockers.add("missing_material")
    if set(kinds) - {item.kind for item in recipe.ingredients}:
        blockers.add("incompatible_material")
    return CraftOffer(
        ticket_ref=ticket_ref, frame_ref=frame_ref, state_digest=state_digest,
        actor_id=actor_id, builder_grant_ref=builder_grant_ref,
        station_available=station_available, recipe=recipe, materials=tuple(materials),
        blockers=tuple(sorted(blockers)),
    )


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
    ticket_ref: str = Field(min_length=1)
    frame_ref: str = Field(min_length=1)
    state_digest: str = Field(min_length=1)
    actor_id: str = Field(min_length=1)
    builder_grant_ref: str = Field(min_length=1)
    station_ref: str = Field(min_length=1)
    recipe_ref: str = Field(min_length=1)
    recipe_version: str = Field(min_length=1)
    inputs: tuple[CraftMaterial, ...] = Field(min_length=1)
    input_uses: tuple[Use, ...] = Field(min_length=1)
    candidate_ref: str = Field(min_length=1)
    checks_to_run: tuple[str, ...] = Field(min_length=1)
    status: Literal["candidate"] = "candidate"

    @property
    def material_refs(self) -> tuple[str, ...]:
        return tuple(f.ref for f in self.inputs)


def candidate_receipt(attempt: CraftAttempt, existing: CraftReceipt | None = None) -> CraftReceipt:
    """Pure idempotency check; caller must transact against its existing store."""
    ingredients = {item.kind: item for item in attempt.offer.recipe.ingredients}
    candidate = CraftReceipt(
        attempt_key=attempt.idempotency_key,
        ticket_ref=attempt.offer.ticket_ref,
        frame_ref=attempt.offer.frame_ref,
        state_digest=attempt.offer.state_digest,
        actor_id=attempt.actor_id,
        builder_grant_ref=attempt.offer.builder_grant_ref or "",
        station_ref=attempt.offer.recipe.station_ref,
        recipe_ref=attempt.offer.recipe.ref,
        recipe_version=attempt.offer.recipe.version,
        inputs=attempt.offer.materials,
        input_uses=tuple(ingredients[f.kind].use for f in attempt.offer.materials),
        candidate_ref=attempt.candidate_ref,
        checks_to_run=attempt.offer.recipe.checks,
    )
    if existing is not None:
        if existing.attempt_key != attempt.idempotency_key:
            raise ValueError("existing receipt belongs to another attempt")
        if existing != candidate:
            raise ValueError("duplicate key with different evidence or output")
        return existing
    return candidate
