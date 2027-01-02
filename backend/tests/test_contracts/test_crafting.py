import unittest

from pydantic import ValidationError

from app.contracts.crafting import (
    CraftAttempt, CraftOffer, CraftMaterial, Ingredient, Recipe, SourceSnapshot,
    candidate_receipt, offer_from_snapshot,
)


def recipe():
    return Recipe(
        ref="uaf:recipe-behaviour-binding-001@sha", version="1",
        station_ref="station:commons-builder", output_kind="interface",
        ingredients=(Ingredient(kind="surveyor-map", quantity=1, use="reference"),),
        checks=("receiver play",), refusals=("no unapproved assets",),
    )


def fruit():
    return CraftMaterial(
        ref="fruit:accepted-1", kind="surveyor-map", source_ref="record:map-1",
        origin="cultivated_fruit",
        owner_id="owner-1", planting_ref="garden:plant-1", harvest_ref="garden:harvest-1",
        acceptance_ref="record:accept-1",
        permission_ref="grant:use-1", scope="Surveyor on phone", quantity=1,
    )


def offer(**overrides):
    data = dict(ticket_ref="ticket:surveyor", frame_ref="bar:workbench",
                state_digest="digest-1", actor_id="builder-1", builder_grant_ref="grant:builder-1",
                station_available=True, recipe=recipe(), materials=(fruit(),), blockers=())
    data.update(overrides)
    return CraftOffer(**data)


class CraftingContractTests(unittest.TestCase):
    def test_live_surveyor_candidate_is_blocked_without_harvest_or_acceptance(self):
        source = SourceSnapshot(
            ref="candidate:pr-1646", kind="surveyor-map", source_ref="github:pr-1646@2b76a998",
            origin="qualified_work",
            owner_id="test-admin", scope="Surveyor on phone", quantity=1,
        )
        projected = offer_from_snapshot(
            ticket_ref="ticket:surveyor", frame_ref="bar:workbench", state_digest="source-sha-1",
            actor_id="builder-1", builder_grant_ref=None, station_available=False,
            recipe=recipe(), sources=(source,),
        )
        self.assertEqual(projected.materials, ())
        self.assertTrue({"fruit_not_accepted",
                         "permission_missing", "missing_material", "builder_not_authorized",
                         "station_unavailable"}.issubset(projected.blockers))
        self.assertNotIn("not_planted", projected.blockers)
        with self.assertRaises(ValidationError):
            CraftAttempt(idempotency_key="no", offer=projected, submitted_digest="source-sha-1",
                         actor_id="builder-1", candidate_ref="candidate:pretend")

    def test_source_with_receipts_projects_ready_offer(self):
        source = SourceSnapshot.model_validate(fruit().model_dump())
        projected = offer_from_snapshot(
            ticket_ref="ticket:surveyor", frame_ref="bar:workbench", state_digest="source-sha-1",
            actor_id="builder-1", builder_grant_ref="grant:builder-1", station_available=True,
            recipe=recipe(), sources=(source,),
        )
        self.assertTrue(projected.ready)
        self.assertEqual(projected.materials[0].harvest_ref, "garden:harvest-1")

    def test_qualified_work_can_be_material_without_fake_planting(self):
        source = SourceSnapshot(
            ref="material:approved-map", kind="surveyor-map", source_ref="github:pr-1646@sha",
            origin="qualified_work", owner_id="test-admin", scope="Surveyor on phone", quantity=1,
            acceptance_ref="review:exact-head", permission_ref="grant:reuse",
        )
        material, blockers = source.admission()
        self.assertEqual(blockers, ())
        self.assertEqual(material.origin, "qualified_work")
        self.assertIsNone(material.planting_ref)

    def test_cultivated_source_still_requires_actual_farm_events(self):
        source = SourceSnapshot(
            ref="fruit:unharvested", kind="surveyor-map", source_ref="bar:native:seed",
            origin="cultivated_fruit", owner_id="owner", scope="map", quantity=1,
            acceptance_ref="review:one", permission_ref="grant:use",
        )
        material, blockers = source.admission()
        self.assertIsNone(material)
        self.assertEqual(blockers, ("not_planted", "harvest_missing"))

    def test_ready_offer_yields_candidate_only(self):
        attempt = CraftAttempt(idempotency_key="once", offer=offer(), submitted_digest="digest-1",
                               actor_id="builder-1", candidate_ref="candidate:surveyor")
        result = candidate_receipt(attempt)
        self.assertEqual(result.status, "candidate")
        self.assertEqual(result.material_refs, ("fruit:accepted-1",))
        self.assertEqual(result.recipe_ref, recipe().ref)
        self.assertEqual(result.inputs[0].acceptance_ref, "record:accept-1")
        self.assertEqual(result.input_uses, ("reference",))
        self.assertEqual(result.checks_to_run, ("receiver play",))
        self.assertEqual(candidate_receipt(attempt, result), result)

    def test_absent_fruit_cannot_be_ready_or_crafted(self):
        with self.assertRaises(ValidationError):
            offer(materials=())
        blocked = offer(materials=(), blockers=("fruit_not_accepted", "missing_material"))
        with self.assertRaises(ValidationError):
            CraftAttempt(idempotency_key="x", offer=blocked, submitted_digest="digest-1",
                         actor_id="builder-1", candidate_ref="candidate:x")

    def test_missing_grant_and_station_are_explicit(self):
        with self.assertRaises(ValidationError):
            offer(builder_grant_ref=None, station_available=False)
        blocked = offer(builder_grant_ref=None, station_available=False,
                        blockers=("builder_not_authorized", "station_unavailable"))
        self.assertFalse(blocked.ready)

    def test_stale_offer_and_other_actor_refused(self):
        with self.assertRaises(ValidationError):
            CraftAttempt(idempotency_key="x", offer=offer(), submitted_digest="old",
                         actor_id="builder-1", candidate_ref="candidate:x")
        with self.assertRaises(ValidationError):
            CraftAttempt(idempotency_key="x", offer=offer(), submitted_digest="digest-1",
                         actor_id="other", candidate_ref="candidate:x")

    def test_duplicate_key_with_new_output_refused(self):
        first = CraftAttempt(idempotency_key="once", offer=offer(), submitted_digest="digest-1",
                             actor_id="builder-1", candidate_ref="candidate:one")
        second = first.model_copy(update={"candidate_ref": "candidate:two"})
        with self.assertRaises(ValueError):
            candidate_receipt(second, candidate_receipt(first))
        changed_input = first.model_copy(update={"offer": offer(materials=(fruit().model_copy(update={"ref": "fruit:other"}),))})
        with self.assertRaises(ValueError):
            candidate_receipt(changed_input, candidate_receipt(first))
        changed_evidence = first.model_copy(update={"offer": offer(materials=(fruit().model_copy(update={"acceptance_ref": "record:other"}),))})
        with self.assertRaises(ValueError):
            candidate_receipt(changed_evidence, candidate_receipt(first))

    def test_unlisted_fruit_is_incompatible(self):
        extra = fruit().model_copy(update={"ref": "fruit:extra", "kind": "unlisted"})
        with self.assertRaises(ValidationError):
            offer(materials=(fruit(), extra))
        blocked = offer(materials=(fruit(), extra), blockers=("incompatible_material",))
        self.assertFalse(blocked.ready)

    def test_unsupported_input_and_unverified_fruit_refused(self):
        with self.assertRaises(ValidationError):
            CraftMaterial(ref="fruit:x", kind="surveyor-map", source_ref="record:map", owner_id="owner",
                  permission_ref="grant:use", scope="scope", quantity=1)
        with self.assertRaises(ValidationError):
            Ingredient(kind="surveyor-map", quantity=0, use="consume")
        with self.assertRaises(ValidationError):
            Recipe.model_validate(recipe().model_dump() | {"unexpected": "extra"})


if __name__ == "__main__":
    unittest.main()
