# Implementation Plan: One BAR, one farm journey

**Branch**: `codex/bar-farm-loop` | **Date**: 2026-11-17 | **Spec**: [spec.md](spec.md)

## Summary

Join the BAR send-to-farm, parcel/satchel, five-move farm path, and optional crop work around one source BAR identity. First prove the data contract across current main and the remaining open PRs. Then integrate the smallest end-to-end path, followed by phone-width visual verification. Keep this integration in its own branch; do not rewrite the authors' open branches.

## Technical Context

**Language/Version**: TypeScript, Next.js app; plain JavaScript farm view  
**Primary Dependencies**: open BAR work in #732, mainline farm stack from merged #1046/#1091, the ruled `farm-seed-item` spec; review open cultivation #1103/#1104 and ownership/till #1174; crop work #802 closed unmerged
**Storage**: authority is unresolved pending the accepted Garden/Farm unification audit. Candidate stores are `CustomBar` Garden membership/maturity, the private farm/farm-world/pouch documents, and #732's work-seed document. A new normalized owner-item row is a hypothesis only.
**Testing**: Vitest for transition/race behavior; local-first server and browser walkthrough  
**Target Platform**: web, including phone width  
**Project Type**: web app integration  
**Constraints**: preserve the ruled five-move mapping and ownership; no false real-act record  
**Scale/Scope**: one BAR and one player path first, plus retries, concurrent take, legacy/plain seeds

## Research and integration order

1. Read current main, the head of #732, and the relevant open #1103/#1104/#1174 heads; record every seed shape/write owner in [research.md](research.md). #1046/#1091 are now on main and #802 closed unmerged. PR descriptions alone are insufficient proof.
2. Before assembling #732 into the farm, run an authority-and-lifecycle probe for one existing owned BAR. Trace Garden's `CustomBar.gardenId`, EA triad and `seedMetabolization`; Farm's plot/harvest and farm-world parcel/pouch; #732's work seed/ticket; and the shared cultivation session contract. Demonstrate the same BAR ID across Garden and spatial Farm, reload, return and refusal. Record which facts are shared, which are independent, and where writers conflict. Use an isolated account/database or pure fixture; Council admin farm tools do not substitute for an authenticated player flow.
3. Decide the canonical cultivation identity and state boundaries **after** that probe, with the accepted `first-spark-unified-cultivation-ruling` as authority. Keep work-ticket status distinct from cultivation phase and physical location. Compare adapting `CustomBar` plus existing stores, a normalized state row, and a minimal compatibility projection; show migration and existing-player-data effects. No new `FarmItem` model or migration is authorized by this draft alone. Re-convene Architect/Regent and Sage/Challenger on the revised authority before build.
   **Invariant to prove regardless of storage:** one owner/source BAR, exactly-once actionable grant and reward, expected-state/version transitions for send/take/compost/plant, and a stable work-ticket retry key. A read never mints inventory. Legacy sends and untyped agent parcels need a dry-run provenance report and explicit repair path rather than silent adoption.
4. Integrate in dependency order: send → parcel/take → ruled pickup/open/clear → plant/tend/harvest → crop metadata and source links. Keep each stage demonstrable.
   Make **take parcel** and **pick up seed** visibly distinct: taking moves the item into the satchel; picking begins the personal Wake Up beat with the seed in hand. If these read as two unexplained taps, bring a concrete look to the Board before adding another interaction.
5. Verify retries and two-tab races in local-first test data, then capture phone-width states. Ask the Board only for a genuinely unresolved product choice, with a concrete example and image.

## Migration and rollout

The authority audit decides whether a migration is needed. If it is, add a reviewed forward migration and prove `prisma migrate deploy` on an isolated local database before enabling routes that write it. Preserve existing Garden and farm player data; rollback stops new writes and does not delete cultivated BARs or reverse inventory automatically. A hosted deploy and real-account walkthrough follow migration verification, never precede it.

## Project Structure

```text
.specify/specs/bar-farm-journey/  spec, plan, research, tasks, walkthrough record
src/lib/bar-to-work/               BAR seed identity and lifecycle
src/lib/between/                   farm transitions and crop data
prisma/schema.prisma               only if the authority audit proves a new model necessary
prisma/migrations/                 reviewed forward migration if needed
src/app/api/bars/[id]/send-to-farm/ send entry point
src/app/api/between/farm/           farm reads and writes
public/between/farm/               player-facing farm
```

## Council contract (plan)

primitives: One player-authored thing persists across places; available farm actions express the ruled five-move path, while Grow Up remains unbuilt.
footing: `ffm-look-1` answered A; `ch1-first-harvest-look-1`, `ch1-first-harvest-look-2`, `farm-toolbox-play-look-1`, and `farm-parcel-on-post-look-2` answered A. `bar-farm-compost-look-2026-12-04` asks for the irreversible Compost explanation and confirmation; its answer is pending.
tier: Footed; an integration of already authorized parts; basis `ffm-look-1` and the open PRs. Escalate a new player-facing choice.
job: Join one BAR work seed to a farm parcel with safe cross-document transitions.
scout: 2, compare current `CustomBar` Garden writers, private Farm and farm-world/pouch writers, and the proposed normalized row against existing data and the accepted unification ruling before choosing authority.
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

The 2026-12-04 Architect/Regent plan signatures covered the earlier `FarmItem` proposal. The accepted Garden/Farm ruling changes the authority question; revised plan signatures are pending.
