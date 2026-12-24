# Tasks: One BAR, one farm journey

**Input:** [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md). Each task is an independently reviewable piece; no open PR is assumed shipped.

## Proof before build

- [x] T001 [claude] FR-001 FR-003 Audit current main's `CustomBar` Garden membership, EA triad and maturity writers against Farm plot/harvest, parcel/pouch and #732 work seeds; compare exact open #1103/#1104/#1169/#1172/#1174 heads and the accepted Garden/Farm ruling. Source SHA, data paths, ownership/reward authority and first semantic divergence are in [authority-audit-2026-12-04.md](authority-audit-2026-12-04.md). Recheck moving heads before implementation.
- [ ] T002 [claude] FR-008 In an isolated fixture/account, prove one existing owned BAR ID through Garden and spatial Farm plant, reload and return; try nonexistent/foreign BAR, duplicate plant, and direct plant bypass. Record which facts diverge before assembling #732.
- [ ] T003 [claude] FR-001 FR-004 Decide authority from the T001/T002 evidence with renewed Architect/Regent and Sage/Challenger signoff. Compare adapting existing `CustomBar`/private stores with a normalized row and a compatibility projection; only then write any schema migration, prove `migrate deploy` and test races.

## P1 — BAR reaches a plot

- [ ] T004 [claude] FR-001 FR-002 After T003, join `sendToFarm` to exactly one sealed parcel with typed source `bar` and source ID `barId`, atomically with its work seed; preserve agent parcels and reconcile already-sent BARs.
- [ ] T005 [claude] FR-002 Produce a dry-run legacy seed reconciliation report, then support explicit idempotent resend or bounded adoption; ordinary farm reads must never create a parcel.
- [ ] T006 [claude] FR-003 Reconcile Seeds panel and parcel/satchel states in `src/app/api/between/farm/route.ts` and `public/between/farm/farm.js`.
- [ ] T007 [claude] FR-004 Close any direct `plant` ownership/path bypass found by T002, preserve authorized legacy planting and non-BAR parcels, and verify idempotency and concurrent take/plant with route and transition tests.
- [ ] T008 [claude] FR-008 Complete the local end-to-end walkthrough and record BAR ID, visible states, and refusals in `walkthrough.md`.

## P2 — Five moves

- [ ] T009 [claude] FR-005 Build or bring in the still-unbuilt `farm-seed-item` pickup/open/stone actions without altering their ruled order.
- [ ] T010 [claude] FR-005 Verify invalid order and optional block cases; capture what the player sees at each stage.

## P3 — Crop and consequence

- [ ] T011 [claude] FR-006 Carry optional crop family/form from the seed into live farm planting and harvest; keep plain seeds valid.
- [ ] T012 [claude] FR-007 Keep real-act records separate; verify harvest does not write one without a distinct evidenced action.
- [ ] T013 [claude] FR-009 Capture and review parcel, satchel, plot, and next-action states at phone width; record the answer to Board row `bar-farm-compost-look-2026-12-04` before implementing any Compost UI change.
- [ ] T014 [claude] FR-010 Verify the first minute's BAR label, opening/charge beat, pause, and both stone choices in a player-eye walkthrough; after the Board answer, verify comprehension of its chosen Compost behavior.
- [ ] T015 [claude] FR-011 Test ticket-write failure after item commit and idempotent repair without another parcel.

## Release gate

- [ ] T016 [claude] FR-001 FR-009 Run `scripts/local/check.sh --build`, local-first browser walkthrough, and phone look against the final integration stack. Link the proof in the PR before marking it ready.
- [ ] T017 [claude] FR-001 Verify rollout order: migrate before new writes, hold new path on failure, preserve item rows during rollback, then run a hosted walkthrough with a real account.

proof: `walkthrough.md` will contain the local states and IDs; Board stills or a preview link will carry the visual proof.

## Signed

Stage signatures are recorded in [spec.md](spec.md) after each face's review.
