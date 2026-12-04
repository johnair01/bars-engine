# Spec: Stage 1 — the Gatekeeper's Dungeon (headless run)

Status: draft, design only. Nothing is built until the review row on the Council Board is answered.
Parent: [`amendment-living-dungeon.md`](amendment-living-dungeon.md) section 6. Depends on Stage 0 ([`spec.md`](spec.md)).
Inherits: LD-001, 002, 003, 004, 005, 007, 013, 014, 016, 021, 022, 023; MC-001, 010, 013; SC-007.

## Purpose

Prove that one dungeon run, owned by one fictional inhabitant, can be completed three ways (combat only, fiction only,
with cultivation) on existing shapes, that it yields candidate BAR drafts, enrollment, a summon and one change to the
next run, and that it ends without assigning altitude, minting or persisting anything.

This stage tests the loop. It does not test how combat feels; that is Stage 2.

## The fixture

- **Owner:** the Gatekeeper from `gatekeeper-001` (Stage 0). The dungeon is its authored data, not generated.
- **Chambers:** `gate` (monster), `wall` (monster), `keep` (boss). One path, after sprout's lesson-chamber shape.
- **Monsters:** `latch-hound` (pattern: the Protector roster aim "keeps the gate shut"; Metal affinity; telegraph
  `lunge`) and `bell-moth` (pattern: "rings at every sound"; Water affinity; telegraph `swoop`). Patterns are authored
  fiction, never read from the player.
- **Boss:** the Gatekeeper itself, at `keep`.
- **Loot table:** each monster drops one candidate BAR draft with an authored title, e.g. *"Not every knock is a
  threat."* Drop order is seeded (mulberry32, as in `src/lib/founder-demo/scripted-run.ts:123-135`).
- **Layout:** `layout(runInputs) → chambers[]`, a pure function in the manner of First Hearth's `layout()`
  (`public/foundry/first-hearth/hearth.js:124`). One input, `gateOpen: boolean`, changes the `gate` chamber.

## Events and states

`enter(chamber) → encounter → resolve → loot → next` for monster chambers;
`enter(keep) → encounter → resolve → audience? → enroll? → exit` for the boss.

| Event | Meaning |
|---|---|
| `resolve: 'subdued' \| 'fled'` | Abstract combat outcome. Subdued never means killed (sprout's rule). |
| `use: 'strike' \| 'guard' \| 'evade'` | Optional, recorded only; three operations from the MC list. |
| `take_drop` / `leave_drop` | Take the candidate draft into the run's satchel, or leave it. |
| `audience: 'open' \| 'skip'` | After a subdued boss. `open` runs the Stage 0 reducer (`start`, `apply`, `replay` in `src/lib/shadow-alchemy/session.ts`, built in #1192) to its end. |
| `enroll: 'ask' \| 'not_now'` | Only after an audience. The fixture's Gatekeeper answers yes or no from authored data. |
| `summon` | In a later run's first chamber, if enrolled. Mirrors `DaemonSummon` fields (`daemonId`, `expiresAt` as a chamber count). |
| `metabolize(draft, verb)` | `keep`, `work`, `plant`, `equip`, `compose_quest`, `install`; returns the named existing path and writes nothing. |
| `stop` | From any state; ends the run with what was taken, nothing confirmed. |

## Requirements

- **FR1 Pure reducer**, versioned `v: 1`, in `src/lib/living-dungeon/`, importing the Stage 0 reducer and nothing from
  `@/lib/db`, `src/lib/economy/` or `src/actions/`.
- **FR2 Three complete routes.** Combat only (subdue, skip audience), fiction only (flee every chamber, still reaches exit),
  and cultivating (audience opened) all end with `outcome: 'complete'`.
- **FR3 Victory is not integration.** A subdued boss sets `audienceAvailable: true` and nothing else. No field records
  insight, integration or change in the player.
- **FR4 Candidate loot.** A draft is `{ status: 'seed', visibility: 'private', minted: false, strandMetadata: { strand:
  'living-dungeon', registry: ['LD-005'], fixture, seed, chamber, monster } }`. It is never confirmed in this stage.
- **FR5 Metabolize names, never writes.** Each verb returns the existing function it would call
  (`plant` → `src/lib/between/farm.ts:98`, `equip` → `src/actions/hand.ts:94`, `keep` → the `keepOntologyClaims`
  pattern, `work` → `src/actions/dojo-practice.ts:92`, `compose_quest` → `src/actions/bars.ts:792`, `install` →
  `src/actions/bars.ts:906`). `transmit` is refused in this stage.
- **FR6 Voluntary enrollment.** Enrollment needs an opened audience and an `ask`. `not_now` is a complete ending.
- **FR7 Summon.** A summoned ally adds `guard` and `interrupt` to the next chamber's operations for its chamber count, then
  expires. It belongs to its owner only.
- **FR8 One observable change.** The run's end returns `nextLayoutInputs`. If the Gatekeeper was enrolled, `gateOpen`
  is `true` and the next `layout()` differs in the `gate` chamber. Nothing else changes.
- **FR9 No altitude, no mint, no persistence, no player data** (as Stage 0 FR5, FR6, FR8).
- **FR10 Determinism.** `(seed, fixture, events[])` replays to a byte-identical transcript.
- **FR11 Words on screen.** Player-facing strings say "monster" or "creature", never "Psychofauna".

## Acceptance

1. Golden cultivating run (seed 1): subdue, subdue, subdue boss, open audience, return `shift_confirmed`, enroll → matches golden file.
2. Combat-only and fiction-only runs both end `complete` with no audience.
3. Replay of each golden triple is byte-identical.
4. `stop` from every state ends with no confirmed BAR.
5. A second run after enrollment shows a different `gate` chamber and allows `summon`; without enrollment it does not.
6. No transcript key matches `/altitude|level|stage|integrat/`.
7. Every draft is `private`, `seed`, `minted: false`; the module imports nothing from economy, actions or db.
8. `metabolize` returns a path string for six verbs and refuses `transmit`.
9. `scripts/local/check.sh --build` green; the test file is on the vitest include list.

## Out of scope

Any UI or real-time play (Stage 2), persistence, the Living Ward spell, combination abilities beyond Guard + Interrupt,
approved transmit, inhabitant identity unification, and any change to WAVE Room or Ontology Game routes.
