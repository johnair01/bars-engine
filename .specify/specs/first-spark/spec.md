# Spec: First Spark (follow the BAR into one cultivation mechanic)

game: yes, a player's own BAR becomes a plant they tend
intake: published from store records `first-spark-follow-the-bar-001` to `-004` and `first-spark-unified-cultivation-ruling` (accepted) on 2026-12-01 because no copy existed on any branch. Wendell's ruling is quoted; the technical plan below is a draft, not signed.

## The ask

> "They should be merged. These are two attempts at the same idea with differing technological and ontological maturity levels" (Wendell, 2026-12-01, Garden and Farm)

One cultivation mechanic, not two engines. Inherit Garden's BAR identity, EA triad, seedMetabolization, membership and quest lineage; inherit Farm's embodied verbs, crop look, tending, harvest and reward rules.

## Findings that bound the first slice (record -004, local run, 2026-12-01)

1. `farm.plant` (src/lib/between/farm.ts:86) accepts any non-empty `barId`: a nonexistent id and another player's id were both accepted.
2. `takeQuestBar` never puts the BAR in a hand slot, though src/lib/bar-home.ts says a captured BAR belongs to Hand or Vault.
3. `till` costs mana even when the following `plant` is refused.
4. The farm carries the same BAR id and a copy of the line, so same BAR versus derived child cannot yet be told apart.

## Requirements

- **FR-001** Planting checks that the BAR exists, is active, and belongs to the signed-in player. Otherwise it is refused with no mana spent (closes seams 1 and 3).
- **FR-002** A taken quest BAR appears in the hand or Vault per `bar-home.ts` (seam 2).
- **FR-003** One BAR id for the BAR; any derived BAR (harvest, quest) gets its own id and a recorded parent. No duplicate effects: planting the same id twice is refused, as today.
- **FR-004** Spatial (farm) and legacy (garden) views agree on shared facts after reload and return. No lost legacy plants; no destructive migration; privacy and the existing economy stay as they are.
- **FR-005** A ripe crop is not read as emotional maturity; phase meaning is reconciled with `bar-home.ts` maturity, not assumed.

## Falsifiable tests (Challenger)

Acceptance: one existing BAR planted by walking up to a bed shows in the authoritative cultivation state; close and reopen shows the same plant; harvest keeps provenance; a second player's id cannot plant it; a refused plant leaves mana unchanged. The first slice fails if any of those can be broken with the audit's own probes (the script is in record -004).

## Not done yet (carry forward)

Browser run on desktop and mobile with screenshots; quest return (`report`) and the hand deck path; a second real player for the cross-player test.

## Faces (from the ruling)

Shaman: felt meaning and pleasure. Challenger: competing writes, duplicate rewards. Regent: preserve rulings and data. Architect: one lifecycle contract. Diplomat: legible, accessible interaction. Sage: the smallest coherent slice, which is FR-001 to FR-003.
