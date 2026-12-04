# Implementation Plan: One BAR, one farm journey

**Branch**: `codex/bar-farm-loop` | **Date**: 2026-11-17 | **Spec**: [spec.md](spec.md)

## Summary

Join the BAR send-to-farm, parcel/satchel, five-move farm path, and optional crop work around one source BAR identity. First prove the data contract across current main and the remaining open PRs. Then integrate the smallest end-to-end path, followed by phone-width visual verification. Keep this integration in its own branch; do not rewrite the authors' open branches.

## Technical Context

**Language/Version**: TypeScript, Next.js app; plain JavaScript farm view  
**Primary Dependencies**: open BAR work in #732, mainline farm stack from merged #1046/#1091, the ruled `farm-seed-item` spec; review open cultivation #1103/#1104 and ownership/till #1174; crop work #802 closed unmerged
**Storage**: a new normalized owner-item row is the uniqueness and location authority for BAR-sent farm items; existing `BetweenPrivate` seeds, farm-world, pouch and farm documents remain projections and legacy stores
**Testing**: Vitest for transition/race behavior; local-first server and browser walkthrough  
**Target Platform**: web, including phone width  
**Project Type**: web app integration  
**Constraints**: preserve the ruled five-move mapping and ownership; no false real-act record  
**Scale/Scope**: one BAR and one player path first, plus retries, concurrent take, legacy/plain seeds

## Research and integration order

1. Read current main, the head of #732, and the relevant open #1103/#1104/#1174 heads; record every seed shape/write owner in [research.md](research.md). #1046/#1091 are now on main and #802 closed unmerged. PR descriptions alone are insufficient proof.
2. Run the cheapest local walkthrough against a temporary integration stack. Record the first failing transition before changing code.
3. Decide one canonical seed identity and state projection. Preserve #732's spec/PR lifecycle status separately from farm location/path. Treat parcel, satchel and plot as locations of one item.
   **Chosen write boundary:** add a `FarmItem` row with a unique `(ownerId, sourceType, sourceId)` key and a version/expected state. A single serializable transaction creates the BAR item, its work-seed projection and the sealed parcel, then commits. The work ticket is enqueued with its stable `bar/<barId>` key; a failed enqueue is repaired by retry without creating an item. For take/compost and plant, lock the `FarmItem` row or update it with a matching version/location predicate inside the same transaction that updates the parcel, pouch or plot JSON. A losing concurrent request rereads the winning state. The existing untyped agent parcels retain their current path until a separately scoped migration.
   Retry a serialization failure or unique-key race in a bounded loop; on exhaustion return a clear conflict response with the latest state, never an uncaught server error or a second grant. Apply the same rule to version mismatches on take, compost and plant.
   **Legacy BAR sends:** a read never changes inventory. An explicit idempotent resend or bounded reconciliation action first produces a dry-run report of old work seeds and physical matches. If a work-seed entry has no `FarmItem` row and no matching physical parcel, satchel seed or plant, the authorized action creates one item and one parcel. If any untyped physical object shares its `captureId`, hold that BAR for explicit provenance repair; never silently attach or mint a duplicate. A repeated send sees the unique row and returns it.
4. Integrate in dependency order: send → parcel/take → ruled pickup/open/clear → plant/tend/harvest → crop metadata and source links. Keep each stage demonstrable.
   Make **take parcel** and **pick up seed** visibly distinct: taking moves the item into the satchel; picking begins the personal Wake Up beat with the seed in hand. If these read as two unexplained taps, bring a concrete look to the Board before adding another interaction.
5. Verify retries and two-tab races in local-first test data, then capture phone-width states. Ask the Board only for a genuinely unresolved product choice, with a concrete example and image.

## Migration and rollout

Add `FarmItem` and its owner/source uniqueness constraint to `prisma/schema.prisma`, with a reviewed migration in `prisma/migrations/<timestamp>_farm_item/`. Apply that migration to the isolated local database with `prisma migrate deploy` and test the duplicate-key race before enabling any route that writes the table. The integration PR must include both schema and migration; release applies the migration before the code serving BAR send or parcel transitions. If migration or reconciliation fails, do not enable the new path; retain the existing farm route and work-seed records. Rollback stops new writes first, preserves `FarmItem` rows for recovery, and does not drop the table or reverse player inventory automatically. A hosted deploy and one real-account walkthrough follow migration verification, never precede it.

## Project Structure

```text
.specify/specs/bar-farm-journey/  spec, plan, research, tasks, walkthrough record
src/lib/bar-to-work/               BAR seed identity and lifecycle
src/lib/between/                   farm transitions and crop data
prisma/schema.prisma               FarmItem model and unique owner/source key
prisma/migrations/                 reviewed forward migration for FarmItem
src/app/api/bars/[id]/send-to-farm/ send entry point
src/app/api/between/farm/           farm reads and writes
public/between/farm/               player-facing farm
```

## Council contract (plan)

primitives: One player-authored thing persists across places; available farm actions express the ruled five-move path, while Grow Up remains unbuilt.
footing: `ffm-look-1` answered A; `ch1-first-harvest-look-1`, `ch1-first-harvest-look-2`, `farm-toolbox-play-look-1`, and `farm-parcel-on-post-look-2` answered A. `bar-farm-compost-look-2026-12-04` asks for the irreversible Compost explanation and confirmation; its answer is pending.
tier: Footed; an integration of already authorized parts; basis `ffm-look-1` and the open PRs. Escalate a new player-facing choice.
job: Join one BAR work seed to a farm parcel with safe cross-document transitions.
scout: 2, existing Prisma transaction and farm store patterns in bars-engine; adapt them with one normalized ownership row because current JSON read/modify/write has no uniqueness or conflict check.
skills: design-ontology, intake_check, six-faces, primitives, scout
skipped: better - no comparative copy alternatives were built in this spec review.
skipped: brief-master - this is the integration contract, with player copy reserved for the look.

## Constitution check

| Article | Verdict | Why |
|---|---|
| 1 Questions go to the board | pass | `bar-farm-compost-look-2026-12-04` is pending; no Compost UI change or recovery rule is authorized by this draft. |
| 2 The player comes first | pass | One understandable seed journey and next action are acceptance criteria. |
| 3 Primitives and footing | pass | Reuses BAR, seed, parcel and farm; preserves `ffm-look-1`. |
| 4 Ontology invariants | pass | Typed source identity, one physical item, separate work status, and no false act are specified; implementation proof remains owed. |
| 5 Cheapest proof first | pass | Source trace and local walkthrough precede new implementation. |
| 6 Tool before build | pass | Existing APIs and routes are reused. |
| 7 Something to see | pass | Phone-width look is an explicit release gate, with first-minute acceptance; image proof is still owed. |
| 8 Reserved items | pass | No manuscript copy or reserved assets are changed in the spec. |
| 9 One session, one piece | pass | This branch owns the joins; source PRs retain their own changes. |
| 10 Transcend and include | pass | Existing seed states and plain seeds must continue working. |

## Signed

- plan: architect, regent (2026-12-04; reviewed normalized item authority, legacy reconciliation, migration, rollback and open #1174 overlap; implementation proof remains owed)
