# Spec: Shadow Alchemy Inheritance 001 — the Guardian's Adventure (synthetic proof)

Status: built as a headless proof after his answer A on `sa-inherit-001-review` (2026-12-03). Was: "Review audit/plan before
implementation").
Ticket: `cmx6z7a6v01pui0pd3gf3ib6a`. Audit: [`audit.md`](audit.md). Approved on `sa-inherit-001-review` (A).
Amendment 1 ([`amendment-living-dungeon.md`](amendment-living-dungeon.md)) keeps this spec unchanged as Stage 0 of the
Living Dungeon: the audience a subdued boss opens.
Inherits: `store:shadow-alchemy-foundational-playbook-001`, `store:shadow-alchemy-bar-registry-001` (research ids, not
runtime canon), `store:shared-bar-cultivation-contract-v0-1`, `store:shared-cultivation-promotion-implementation-001`.

## Purpose

Prove, with one fictional inhabitant and no player data, that the compassionate questcraft sequence in the playbook can
run as a deterministic, replayable, interruptible flow on parts that already exist, and that it ends without assigning
an altitude and without minting.

The proof answers one question: can the recipe run end to end on `Daemon`, the part quest, the unpacking questions, the
move table and the ontology-claim keep path, with no new runtime?

## The fixture

- **Inhabitant:** "the Gatekeeper", a fictional, overextended protective perspective, roster entry Protector
  (`council:council/daemons/daemons.yaml:7`). It is a synthetic `Daemon`-shaped object in a fixture file; no row is written.
- **Function:** keeps the gate shut so nobody is let down (player-voiced in the fixture).
- **Desire beyond function (registry 044):** to rest and see the garden it guards.
- **EA cell:** Metal, dissatisfied (anxiety) at encounter, from `src/lib/alchemy/alchemy-graph.ts:72-74`.
- **Reservation (q6):** "If I rest, someone gets hurt." Candidate referent: *capable* (`store:unpacking-resolution-006`),
  status `proposed` until the fixture player confirms it.
- **Credible evidence:** the player can name one moment this week when someone else held the gate and nothing broke.
- **Quest:** a bounded shared-responsibility adventure. The Gatekeeper hands the gate to one named ally for one hour,
  watches from the garden, and returns to report. This is a part quest (life → land → check-in,
  `src/lib/npc-from-321/part-quest.ts:2-5`).

All inhabitant lines are authored in the fixture or by the player. The system never generates the inhabitant's voice.

## The flow (states)

`encounter → permission → function → desire → ecology → compassion → reservation → evidence → quest_choice → enact →
return → harvest`

Each step carries `(move, operation, domain)` from `src/lib/allyship-deck/move-library.ts`; the default tags are:

| Step | Move | Operation (face) | Notes |
|---|---|---|---|
| encounter, permission | Wake Up | Notice (Shaman) | "May I speak to the Gatekeeper?" refusal path from `bigmind/DESIGN.md:102-114` |
| function, desire | Open Up | Notice | q1 for desire |
| ecology | Clean Up | Care (Diplomat) | one EA cell, player-picked |
| compassion | Clean Up | Care | two movements: receive (reflect back) or intervene (offer a condition); player picks |
| reservation, evidence | Clean Up | Challenge (Challenger) | q6; reservation is treated as a real constraint (registry 045) |
| quest_choice | Grow Up | Steward (Regent) | Grow Up here means a capacity, not a level (audit contradiction 1) |
| enact, return | Show Up | Steward | |
| harvest | Show Up | Integrate (Sage) | optional BAR |

Tags are a design choice, labelled as such; the fixture may override them.

## Requirements

- **FR1 Pure reducer.** `step(state, event) → state`, no I/O, versioned (`v: 1`). Shaped to the shared cultivation
  contract's session/event model so it can move into that core when PRs #1103/#1104 land. No database writes, no new
  Prisma model, no route.
- **FR2 Determinism and replay.** A run is `(seed, fixture, events[])`. Any randomness (only the order of offered
  compassion lines) uses the mulberry32 pattern of `src/lib/founder-demo/scripted-run.ts:123-135`. Replaying the same
  triple yields a byte-identical transcript.
- **FR3 Voluntary stop.** A `stop` event is accepted from every state and ends the run with `outcome: 'stopped'` and
  nothing harvested. A refusal at `permission` ends the run with `outcome: 'declined'`, treated as complete, not failed.
- **FR4 Mixed and no change.** At `return` the player reports one of the contract outcomes `shift_confirmed`, `partial`, `no_shift`, `declined`. All are valid
  endings and reach `harvest`.
- **FR5 No altitude.** No state field, event or output stores a developmental level for the player or the inhabitant.
  A face may appear only as the operation tag of a step. A test greps the transcript for any altitude field.
- **FR6 No automatic mint.** `harvest` produces a BAR *draft* only after an explicit `confirm_bar` event. Without it,
  nothing. Even with it, the proof writes no row; the draft names the keep path it would use
  (`src/actions/ontology-claim.ts` style: private, idempotent, no mint) and never `createCustomBar`.
- **FR7 Six separate outcome fields.** The transcript records `recognition`, `permission`, `enactment`, `outcome`,
  `capacity` and `developmentalChange` separately. `developmentalChange` is always `'not_assessed'` in this proof.
- **FR8 Privacy.** The fixture is fictional; no player text is persisted; the BAR draft has `visibility: 'private'`.
  A test asserts no field from the fixture leaves the reducer except through the transcript object.
- **FR9 Shared backend.** The reducer lives in shared TypeScript (`src/lib/shadow-alchemy/`), importable by a 2D page,
  a 3D scene and an MCP read tool alike. The proof ships no UI; one headless runner exercises it.
- **FR10 Provenance.** The BAR draft carries `strandMetadata: { strand: 'shadow-alchemy', registry: ['049','050','060'],
  fixture: 'gatekeeper-001', seed }`.

## Acceptance

1. Golden run: seed 1, full path, `shifted`, `confirm_bar` → transcript matches the stored golden file.
2. Replay: the golden triple run twice gives identical output.
3. Stop at each of the 12 states ends with `stopped`, no draft.
4. Refusal at permission ends with `declined`, no draft.
5. `mixed` and `none` at return both reach harvest; with no `confirm_bar` they end with no draft.
6. No altitude: transcript contains no key matching `/altitude|level|stage/`.
7. No mint: the module imports nothing from `src/lib/economy/` or `src/actions/create-bar.ts`.
8. Privacy: draft `visibility === 'private'`; the reducer has no import of `@/lib/db`.
9. `scripts/local/check.sh --build` green; the new test file is added to the vitest include list.

## Out of scope

Polarity integration, Relational Shadow Engine, any UI, any persistence, any change to the six existing 3-2-1 flows,
the four-move unpacking list, `Daemon` schema, minting rules, and the P0 privacy fixes named in audit contradictions 6–7.
