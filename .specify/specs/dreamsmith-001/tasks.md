# Tasks: Dreamsmith 001

## Before the build

- [x] Audit the Ontology Game at 366da5a: code versus draft intent (spec.md).
- [x] Reference trace with twelve demonstrations (`npx tsx .specify/specs/dreamsmith-001/reference-trace.ts`).
- [x] Verification report (verification.md).
- [x] Look row with the branching-graph picture.

## Steps only Wendell can take

- [ ] Answer look row `dreamsmith-graph-look-1` (the graph and its draft ranking rule).
- [ ] Later round: whether Metal gets Excitement-directed sentences beside the Wonder ones.

## Build (after his answer; owned by the parent Dreamsmith ticket)

- [ ] Port the model into the parent kernel; keep it pure; vitest over the same twelve cases.
- [ ] Add the `harvest` step to the game (keep a note, outcome may be unresolved), player-confirmed.
- [ ] Add the satisfied-expression question for Metal (Wonder, Excitement, both, neither, own words).
- [ ] Gate `src/app/admin/ontology-claims/page.tsx` behind the privacy ticket's player grant.
- [ ] Add the missing T4 test for `keepOntologyClaims` (carrying twice writes once) on the local database.
- [ ] Tick `ontology-game-bar-claim/tasks.md` T1 to T6, which commit `75f5f564` built.

## Verify and ship

- [ ] `scripts/local/check.sh --build`, then ready for review with `ship-next`.
