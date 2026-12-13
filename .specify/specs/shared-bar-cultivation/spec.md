# Spec: Shared BAR Cultivation Engine

Source: Wendell's Spec Kit inception brief, 2026-11-30, and the store record `shared-bar-cultivation-contract-v0-1`
(his confirmed Workshop playtest direction). Audit: store record `shared-bar-cultivation-audit-2026-11-30`.

## Goal

A new game surface inherits planting, tending through the six unpacking questions, Emotional Alchemy move resolution
and the player-confirmed refinement outcome from one module, and does not reinvent any of them.

## Requirements

- FR-001 One versioned, machine-readable contract (`src/lib/cultivation/contract/bar-cultivation.json`) holds the six
  questions, the five elements with their satisfied and dissatisfied names and aliases, the five emotional logics, the six
  reservations, the operations, the four outcomes, the mint policy and the privacy split.
- FR-002 Moves, cycles and families come from `src/lib/quest-grammar/move-table.json`; energy comes from `move-engine.ts`.
  The contract copies neither.
- FR-003 Planting needs no answers. Each answered question is one tending step, in any order, editable.
- FR-004 Offered moves start in a feeling the player named in q4 and land in one they want in q2. The order is
  deterministic. A `learned` list narrows them.
- FR-005 Only the player's own confirm sets the outcome: `shift_confirmed`, `partial`, `no_shift` or `declined`. Energy
  applies only on `shift_confirmed`. Nothing is inferred and nothing is forced positive.
- FR-006 v0.1 mints nothing (`mint.policy: none`); `mintEligible` is always false until the bar_mint and ember_catch
  reconcile is ruled.
- FR-007 Every event carries an id; a retried id changes nothing.
- FR-008 Player-authored text stays in `authored`; `publicView` returns derived metadata only.
- FR-009 Words the record does not give are marked `agent-draft` in the JSON and are not presented as Wendell's.
- FR-010 The contract is readable through the Council Gateway (read only, no player data).
- FR-011 The Workshop golden fixture plays end to end, including the outcomes without a shift.
- FR-012 Two surfaces (Garden, Lantern Harbor) run the same fixture through this module and reach the same state.

## Out of scope

Minting, balance migration, persistence schema, the access model for player writes, the full card art library and any
production gameplay change not listed above.
