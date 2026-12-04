# Tasks: One BAR, one farm journey

**Input:** [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md). Each task is an independently reviewable piece; no open PR is assumed shipped.

## Proof before build

- [ ] T001 [claude] FR-001 FR-003 Refresh source trace for current main (merged #1046/#1091), open #732/#1174 and cultivation #1103/#1104, including optional crop and the direct plant route; record exact heads and overlapping files in `research.md`.
- [ ] T002 [claude] FR-008 Resolve temporary-stack conflicts without publishing a build; run BAR → farm walkthrough and record first failing transition, persisted objects, and direct-plant bypass attempt.
- [ ] T003 [claude] FR-001 FR-004 Add `FarmItem` to `prisma/schema.prisma` and a reviewed Prisma migration; test `migrate deploy` on an isolated local database before wiring routes.

## P1 — BAR reaches a plot

- [ ] T004 [claude] FR-001 FR-002 Join `sendToFarm` to exactly one sealed parcel with typed source `bar` and source ID `barId`, atomically with its work seed; preserve agent parcels and reconcile already-sent BARs.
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
