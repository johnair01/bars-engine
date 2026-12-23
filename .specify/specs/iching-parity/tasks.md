# Tasks: I Ching parity across consumers

## Before the build

- [x] T001 [claude] FR-005 Reproduce: shared core 54/64 mismatches, cast ids 63/64, H31 cast as 29.

## Build

- [x] T002 [claude] FR-001 king-wen.ts authority and three consumers.
- [x] T003 [claude] FR-002 generator and shared-core table.
- [x] T004 [claude] FR-003 six line-to-face mapping kept and tested; FR-004 input rejection.
- [x] T005 [claude] FR-005 exhaustive and integration tests.
- [x] T006 [claude] FR-006 historical impact assessment filed to the store.
- [ ] T007 [claude] The repo's checks pass; `scripts/local/check.sh --build` named in the PR.

proof: test output in the PR

## Verify and ship

- [ ] T008 [claude] `python3 council/tools/contract_check.py` on this folder exits 0.
- [ ] T009 [claude] PR ready, ship-next added.
- [ ] T010 [claude] Ticket closed with the PR link.
