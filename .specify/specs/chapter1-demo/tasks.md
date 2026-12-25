# Tasks: Chapter 1 demo, the route into the Heaven sect

> **Composted 2026-12-25** (see spec.md). None of these tasks should be claimed.

## Before the build

- [ ] T001 [claude] FR-002 Run the three handoff click tests and record the result here.

## Build

- [ ] T002 [claude] FR-005 Add the `heaven-sect` place and the route's last beat to `calrunia/world.yaml` (council pull request).
- [ ] T003 [claude] FR-006 Give the bare `/calrunia/arrive` one next step.
- [ ] T004 [claude] FR-001 FR-004 FR-007 FR-008 Run the whole route on one local stack and check each card and the figure.
- [ ] T005 [claude] FR-003 FR-009 Three cold timed runs on a 390 px phone; write the median.

proof: the phone-width pictures of stops 5 to 9 on the board look row "Pictures of the whole demo route"

## Steps only Wendell can take

None before his look. The look row asks him one thing: whether the route feels right.

## Verify and ship

- [ ] T006 [claude] FR-001 `python3 council/tools/contract_check.py` on this folder exits 0.
- [ ] T007 [claude] FR-003 `scripts/local/check.sh --build` is green; the bars-engine pull request is ready with `ship-next`.
