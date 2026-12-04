# Feature Specification: One BAR, one farm journey

**Feature Branch**: `codex/bar-farm-loop`  
**Created**: 2026-11-17  
**Status**: Draft; build authority under renewed review after Garden/Farm unification ruling
**Input**: Wendell's request to own getting BAR sending, farm parcels, planting, and crops working together.

game: yes
intake: .specify/specs/bar-farm-journey/intake.md

## User Scenarios & Testing

### User Story 1 — My BAR reaches a plot (Priority: P1)

The owner sends an eligible authored BAR to the farm. The farm shows one parcel for that BAR. The owner takes it into the satchel, picks up and opens the seed, charges it, clears ground (including any stone), then plants it. They can return to the BAR and see where it went. Sending eligibility follows the BAR flow in #732; this integration does not silently expand it.

**First minute, from the player's eyes:** I arrive at my farm and see a sealed parcel beside the gate, marked with the line from my BAR. I can leave it there, take it, or compost it. **Proposed, pending `bar-farm-compost-look-2026-12-04`:** before Compost commits, the farm tells me that this ends this seed's farm path and cannot be undone; my BAR itself remains, and I confirm deliberately. Taking puts one seed in my satchel. I pick it up, open it to see its line, and give it a breath to charge it. I choose a plot and clear the ground; if I find a stone, I can name it or pass it. Then I plant. The planted label still names my BAR. The farm shows the next care action, and the eventual harvest can lead me back to the BAR and any work made from it. Nothing says I have failed if I pause or pass a stone.

**Independent Test**: In a local account, send one BAR and complete the parcel-to-plot path. The BAR ID must remain traceable at every step.

**Acceptance Scenarios**:

1. Given a shared BAR not previously sent, when its owner sends it, then exactly one farm parcel appears without occupying a plot.
2. Given that parcel, when its owner takes it, then exactly one satchel seed appears and the parcel cannot be taken again.
3. Given a picked, opened, charged seed and cleared soil, when its owner plants the seed, then the satchel loses it and the plot identifies the source BAR.
4. Given untilled soil or a different owner's parcel, when planting or taking is attempted, then neither seed nor plot changes.

### User Story 2 — The five moves are legible in the farm (Priority: P2)

The seed's pickup, opening, clearing, planting, tending, and harvest follow the already ruled [farm-seed-item](../farm-seed-item/spec.md) mapping. Grow Up/Fertilize remains a visible future slot with no playable behavior. A player can tell what they have done and what they can do next without reading a development status panel.

**Independent Test**: A player completes the available farm journey with one seed, including the optional block/stone case, sees the unbuilt Grow Up slot as future work, and can describe the next available action at each step.

**Acceptance Scenarios**:

1. Given a seed at each stage, the farm offers the next valid action and refuses an out-of-order action without consuming the seed.
2. Given a harvested seed, the player can follow its BAR; optional spec and PR provenance stays available where those links exist, without being required to understand the farm.
3. Given a picked seed, opening and charging it make its BAR line visible before planting; an unopened seed cannot be planted.
4. Given a block stone, the player can name it in one line or step past it; either choice allows the path to continue without a failure label.
5. **Pending Board ruling:** Given a sealed BAR parcel, the Compost interaction follows the answer to `bar-farm-compost-look-2026-12-04`. The proposed acceptance is an explanation of the permanent farm effect followed by a separate confirmation; after composting, no satchel seed appears.

### User Story 3 — A crop has a consequence (Priority: P3)

Where a seed has a crop family and form, the live farm preserves them through planting and harvest. The harvest makes visible the real act or relationship it represents; it does not claim the act was done merely because a crop ripened.

**Independent Test**: Plant a crop-bearing seed and a plain seed. Each grows correctly; only the crop-bearing seed renders its family, and neither creates a false act record.

## Edge Cases

- Retry, double click, or two tabs taking the same parcel must leave one satchel seed.
- Two concurrent sends must create one work record and one parcel. A ticket-write failure after the item commit must be recoverable without another parcel. Two takes, take-versus-compost, and a repeated plant must each have exactly one winner and no duplicate item.
- Composting must not be mistaken for planting or harvesting. This integration keeps the current parcel behavior: composted is irreversible, no satchel item is granted, and the BAR work record remains for provenance with no physically actionable seed. Any change to recovery goes to the Board.
- Existing non-BAR parcels and plain seeds continue to work.
- A crop-less BAR remains plantable. A BAR with no spec or PR link must not show a dead link.
- A seed sent before the integration must be reconciled or clearly marked; no silent duplicate inventory.

## Requirements

### Functional Requirements

- **FR-001**: One stable source BAR ID and owner MUST connect Garden cultivation, send, parcel, satchel, plot, optional crop, and harvest. Derived physical IDs must retain typed BAR provenance; non-BAR parcels keep their own source type. The authoritative storage shape is decided by an evidence-backed unification audit before implementation.
- **FR-002**: Sending a BAR MUST be idempotent and create at most one actionable farm seed for that owner.
- **FR-003**: The Seeds panel and parcel/satchel MUST show consistent states of the same seed, not independent inventories.
- **FR-004**: Sending, parcel take/compost, and planting MUST preserve ownership and be atomic under retries and concurrent requests. Each transition must use a database transaction with a locked owner-item row or an equivalent compare-and-swap/version check; reading then rewriting JSON without a conflict check is insufficient.
- **FR-005**: The farm MUST enforce the ruled five-move order from `farm-seed-item`; any change to that order requires a new Board steer.
- **FR-006**: Crop family/form, when present, MUST survive the live farm planting and harvest path. Missing crop metadata MUST remain valid.
- **FR-007**: The farm MUST distinguish an in-game tend/harvest from a verified real-world act; it MUST NOT record the latter without its own event.
- **FR-008**: A repeatable local walkthrough MUST exercise the entire path and capture the persisted IDs, player-visible states, and refusals.
- **FR-009**: A phone-width look MUST show the parcel, satchel, plot, and next action before the integrated journey is marked ready.
- **FR-010**: The first minute MUST make the player's BAR recognizable at arrival, opening, planting, and harvest, while leaving pause and stone-passing as valid choices. Compost UI changes MUST wait for the answer to `bar-farm-compost-look-2026-12-04`; explanation plus a separate confirmation is the proposed design, not yet an authorized requirement.
- **FR-011**: A failed work-ticket write after seed/parcel commit MUST be retryable through a stable ticket key without granting another parcel.

### Key Entities

- **BAR**: The originating player-owned object; its ID remains the provenance key.
- **Farm seed**: One logical cultivation thread with source BAR ID, owner, physical location/path, optional crop, and optional spec/PR links. Any derived item ID preserves that BAR ID. Work status, emotional maturity, and physical location are distinct facts; the audit chooses their write authorities.
- **Parcel / satchel entry / plot plant**: Successive locations of that item, not separate grants.
- **Act record**: A separately evidenced real-world action; never inferred from tending or harvest.

### Transition contract

For a BAR-sent item, physical locations are `parcel → satchel → plot → harvested` or `parcel → composted`. Pickup, open/charge, and clear are ordered farm-path steps while the item is in the player's care; they do not mint another item. The same source BAR ID and any derived item ID travel with it. Garden and Farm must agree on shared cultivation facts; crop ripeness alone does not assert emotional maturity or a real act. Each write checks its expected current state and changes it once. A losing retry returns the current state or a clear refusal. The ticket uses `bar/<barId>` as its stable idempotency key and can be repaired after a failed write without repeating the physical grant.

Optional crop data comes only from a player-chosen crop family/form recorded by the relevant gate/seed packet or another explicitly authorized source. The BAR work-type sort is not a crop family. A missing crop remains a plain plant. Harvest stores item ID, typed source, optional crop and links, but is an in-game result only; an external act needs its own evidence and event.

## Success Criteria

### Measurable Outcomes

- **SC-001**: One local player can complete BAR → parcel → satchel → plot → harvest and follow the same BAR ID throughout.
- **SC-002**: Repeating each write and racing two parcel takes produces one seed, one plant, and no lost item.
- **SC-003**: A player looking at each phone-width state can identify the next action without developer guidance.
- **SC-005**: After the Board rules on `bar-farm-compost-look-2026-12-04`, the phone-width parcel look verifies the chosen Compost behavior and a player's understanding of its consequence.
- **SC-004**: Plain and crop-bearing seeds both complete the loop; no unverified real-world act is written.

## Existing work and boundary

- [#732](https://github.com/johnair01/bars-engine/pull/732) supplies send-to-farm and a Seeds panel; its seed list is in `BetweenPrivate` key `seeds`.
- [#1046](https://github.com/johnair01/bars-engine/pull/1046) has merged. Its parcel, server-owned satchel, and planting path are now the mainline farm baseline; signed-in hosted and physical-phone behavior remain unverified here.
- [#802](https://github.com/johnair01/bars-engine/pull/802) closed without merging. Its crop design is evidence for an optional future handoff, not code this integration can assume is on main.
- [farm-seed-item](../farm-seed-item/spec.md) already rules the five-move mapping. This spec joins the pieces; it does not replace that rule or decide the mana-watering dissent.
- As of 2026-12-04, #732 and this PR remain open. [#1091](https://github.com/johnair01/bars-engine/pull/1091) has merged its watered card and Ripen affordance. [#1103](https://github.com/johnair01/bars-engine/pull/1103), its stacked [#1104](https://github.com/johnair01/bars-engine/pull/1104), and [#1174](https://github.com/johnair01/bars-engine/pull/1174) remain open: the cultivation contract, adapters, and ownership/till fixes must be checked as inputs, not assumed shipped. The BAR inventory join is still unproved.

## Design decisions

| Decision | Owner and source | Gate |
|---|---|---|
| Keep the five-move farm order, with Grow Up as an unbuilt slot | Wendell's `ffm-look-1` A, recorded in `farm-seed-item` | No implementation may reorder it without a Board steer. |
| Preserve typed source identity and one cultivation lifecycle across Garden/Farm | Accepted `first-spark-unified-cultivation-ruling`; earlier Architect/Regent `FarmItem` proposal is under review | Audit existing writers/data before choosing a new table or migration. |
| Bridge send to a sealed parcel | Integration proposal; #732 creates no parcel | Implement after source stack reconciliation; prove in combined walkthrough. |
| Carry crop data only from an explicit crop selection | #802 crop model and this spec's no-inference rule | Test crop-bearing and plain seeds. |
| Keep compost's current irreversible disposition | Farm parcel source; player look still applies | A recovery change goes to the Board first. |

## Release order and gates

The integration depends on open #732 and mainline farm behavior from merged #1046 and #1091. #802 closed without shipping; any crop work must be re-evaluated against the open shared cultivation contract #1103 and stacked adapters #1104. Reconcile ownership and till behavior with open #1174 without taking its unverified fixes as shipped. The accepted Garden/Farm unification ruling requires a source/data authority probe before selecting storage or assembling a combined branch. The pickup/open/stone actions remain **specified but unbuilt** in `farm-seed-item`; this integration owns building or bringing them in. The live signed-in journey and physical-phone look remain release gates. This integration remains draft until the renewed Council contract and combined build checks pass.

## Reserved items

This integration may arrange existing farm objects and carry authored BAR text, but may not rewrite reserved manuscript prose or infer a player's external act. New art and the player's reading of parcel/opening/stone need their own look. Mana watering remains as currently ruled until a separate decision.

## The ask

> “yes this makes sense let's create a spec for this and own getting all of these working together” — Wendell, chat, 2026-11-17.

**Who it is for:** A player who made a BAR and wants to work with it in the farm; also the agents building BAR, farm, and crop lanes.
**What they feel now, and what should change:** A seed appears in several promising but disconnected places. The player should feel that one thing they made has entered a world they can tend and change.

## Ontology

- `design_intent`: Carry one player-authored BAR into an embodied, understandable farm journey without multiplying it.
- `intrinsic_pleasure`: Notice the arrival, open a parcel, choose a plot, see growth, and recognize a trace of one's own work.
- `ontology_objects`: BAR, logical seed, parcel, satchel entry, plot plant, optional crop, harvest, separately evidenced act.
- `mechanical_claims`: One BAR grants at most one actionable seed; location changes are atomic; farm verbs follow the existing five-move order.
- `aqal_attention`: Interior meaning comes from the player's BAR; visible actions happen on the farm; shared meaning is not implied by a private harvest.
- `agency_and_consent`: Owner chooses when to send, take, plant, or compost; no real-world action is asserted on their behalf.
- `evidence_and_unknowns`: PR descriptions establish separate features, not compatibility. The cross-PR data contract, old seed migration, and exact crop handoff require source and local verification.
- `provenance_effects`: Keep source BAR ID and optional spec/PR links on the item through harvest; do not turn development links into player obligations.
- `risks_and_tests`: Duplicate grants, divergent inventories, out-of-order moves, and false act records; test retries, races, legacy seeds, and plain/crop-bearing paths.
- `implementation_translation`: Define one canonical seed identity and transition contract, adapt the existing writes/views to it, then run a local end-to-end walkthrough and phone look.
- `decision_or_open_authority`: Existing five-move ruling stands. Compost reversibility and any change to mana watering or real-act verification go to the Board with a concrete example if the implementation cannot retain current behavior.

## How we will know it failed

- **The cheap test, run before building:** Trace current main (including merged #1046/#1091), open #732/#1174 and #1103/#1104/#1169/#1172, plus the accepted Garden/Farm unification ruling. With one isolated owned BAR, compare Garden `CustomBar` state and spatial Farm state before/after plant, reload and return; exercise unauthorized direct plant and a plain seed. Record write authorities, identity/provenance, and the first divergence. Only then assemble the BAR → parcel → take → plant stack and race concurrent sends/takes and take versus compost.
- **The result that stops the work:** Stop build on an unauthorized direct plant, a duplicate/orphan/lost item, dropped crop or BAR provenance, an inferred real-world act, or a change to the ruled pickup/open/stone order. Take any product choice needed to resolve the stop to the Board.

## Signed

- intake: shaman, diplomat (2026-11-30; reviewed first-minute agency and the proposed irreversible Compost confirmation)
- spec: architect, regent (2026-11-30; reviewed typed item, source authority and release gates)
- clarify: sage (2026-11-30; reviewed current PR states and evidence ledger)
- falsify: challenger (2026-11-30; signed the test design and hard stops, not the unrun result)
- superseded review: architect, regent, sage, challenger signed the 2026-12-04 `FarmItem` plan and its evidence gates before the accepted Garden/Farm unification ruling was reconciled here. Revised plan/analyze signatures are pending; the old signatures do not authorize the next build task.
