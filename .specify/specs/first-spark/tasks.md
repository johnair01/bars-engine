# Tasks: First Spark

- [ ] T001 [claude] FR-001 Refuse plant for a missing, inactive or foreign BAR; no mana spent. Tests: nonexistent id, other player's id, refused plant leaves mana unchanged.
- [ ] T002 [claude] FR-003 Test that replanting an id is refused and a derived harvest BAR has a parent.
- [ ] T003 [claude] FR-002 Taken quest BAR lands in hand or Vault; reload test.
- [ ] T004 [claude] Browser shots, desktop and mobile, close and reopen a tab (not done in audit 004).
- [ ] T005 [claude] Slice 3 audit of Garden and Farm storage; reconciliation spec; no migration before it is reviewed.

Gate: `scripts/local/check.sh --build` green; mark ready and add `ship-next`. Questions go to the board after the reach test.
