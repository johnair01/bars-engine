# Spec: Vibeulon part-spend and consolidation

Status: stub, spec only. No code, no mint, no split, no wallet row, no spend.
Ticket: cmxtp8a8s00679o99p5scxfoi (goal cmwnwho0800kzubo5r5ias89t).

## Source rulings (council store records)

- `vibeulon-divisible-model-001-milivibe-ruling` (2026-12-17): 1 whole vibeulon = 1,000 milivibes, fixed denominator, exact integers, the whole vibeulon stays the main count. Spelling "milivibe" vs "millivibe" is open.
- `vibeulon-economics-open-questions-ruling-001` (2026-12-17): treasurer role (B), vesting trigger (C), part-spend gates (A).
- `vibeulon-consolidation-ruling-001` (2026-12-17): no merge (A). Wendell: "No merge".
- Inherited: `vibeulon-divisible-model-001`, `vibeulon-treasury-scope-ruling-001`, `vibeulon-divisible-three-strikes-rulings-001`, `ontology-in-game-economics-004`.

## Ruled rules

R1. A whole vibeulon is 1,000 milivibes. Integers only, no floats, no rounding.
R2. A split is an append-only split event with a parent ID, child lot IDs (never vibeulon IDs), deterministic IDs, a sum check to 1,000, a live duplicate and replay check, and readback. The remainder stays with the source holder.
R3. The treasury divides only units it holds. A treasurer role exists, held by the graph holder (Wendell for the Council graph, the campaign owner for a campaign graph). The owner's own sign-in is the only live write gate. Each treasury split names the treasury holder, signer, purpose and an authorization reference.
R4. A root vests automatically when the award or charge that holds it is marked done or paid. Vesting follows the root; a split or gift never vests or unvests anything. Split data feeds no scoring.
R5. Consolidation: no merge. Once a root is split, its parts stay parts. No rule, event or code path turns 1,000 milivibes of one root back into a whole entry in `provenance.vibeulons`. Returning all value to one holder needs a new owner ruling and a new design.
R6. A refused part spend writes no wallet row.

## The four gates before part spending opens (in order)

G1. Root vesting path exists: the award completion event vests the root (R4) and is proven live.
G2. Split guard passes live proof: store-enforced guard, sum-to-1,000, duplicate and replay refusal, readback.
G3. Split-aware wallet reads part lots and checks sum, replay and duplicate.
G4. Owner rules to open spending, and the first live part spend carries a receipt with readback.

No gate may be skipped or reordered. Gates G1 to G3 are build and proof gates; G4 is Wendell's explicit ruling.

## Non-goals

No code, schema change, mint, signer action, gifting UI, staking, or player-facing milivibe display in this kit.

## Open questions as positions (reach test: record answers or a default is safe; none go to Wendell now)

P1. Spelling: recommend "milivibe" as he wrote it until he changes it; keep one constant so a rename is one edit. Stands unless he flips it.
P2. Players see milivibes before part spending opens? Recommend no: whole vibeulons plus a receipt only, until G4.
P3. Treasury gifts of unvested parts: recommend custody-only records are deferred until G1 and G3 pass.
P4. Gifted milivibe vesting early or on its own: recommend no; R4 says vesting follows the root.
P5. Spend order across lots of one root: recommend oldest lot first, deterministic tie-break by lot ID.

## Tests list

T1. split-sum-1000: children plus remainder sum to exactly 1,000.
T2. split-integers-only: a float or fractional milivibe is refused.
T3. split-duplicate-refused: the same deterministic split ID twice writes once.
T4. split-replay-refused: a replayed split event writes no new lot.
T5. split-remainder-stays-with-source: the source holder keeps the remainder.
T6. child-lots-not-vibeulon-ids: child lots never appear in `provenance.vibeulons`.
T7. issued-count-unchanged: splitting leaves the issued count at 5 of 5 or 0 of 5 as before.
T8. no-merge-path: no event type or function turns 1,000 milivibes of one root into a whole entry.
T9. consolidation-attempt-refused: an explicit merge request is refused and writes nothing.
T10. treasury-divides-only-held: a treasury split of a unit it does not hold is refused.
T11. split-names-holder-signer-purpose-auth: a split missing any of the four fields is refused.
T12. owner-signin-only-write: a non-owner session cannot write a split.
T13. vesting-on-done-or-paid: marking the award or charge done or paid vests the root automatically.
T14. split-never-vests: a split or gift changes no vesting state.
T15. split-feeds-no-scoring: score inputs are identical before and after a split.
T16. gate-order: part spending refuses while any of G1 to G3 is unproven, and while G4 is unruled.
T17. refused-spend-writes-no-wallet-row: any refused spend leaves wallet rows unchanged.
T18. wallet-part-lot-sum-check: the wallet refuses lots whose sum differs from the parent's 1,000.
T19. first-spend-receipt-readback: the first live part spend writes a receipt that reads back identically.
T20. whole-count-first: displays and APIs list whole vibeulons first, milivibes beside them.

## Not checked

Nothing here is built or run. Existing code paths in bars-engine were not read; gates G1 to G3 may already be partly present.
