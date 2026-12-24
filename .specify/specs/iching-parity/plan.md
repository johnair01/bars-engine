# Plan: I Ching parity across consumers

primitives: n/a: integrity repair
footing: none
tier: Footed; deterministic repair with exhaustive tests; basis none
scout: held tool: the coin-table `castFromTosses` (public/between/iching/cast.js) as the independent oracle; no new tool needed
skills: scout
skipped: intake_check - not a game brief
skipped: better - the ask is explicit and bounded
skipped: brief-master - no worker brief written
skipped: art-direction - no art
skipped: concept - no concept
skipped: six-faces - the reach test found no question the record could not answer; the one open question is a board row
skipped: primitives - no primitive touched
skipped: asset_callsheet - no asset
skipped: assets_here - no asset
skipped: impeccable - no interface change
skipped: design-ontology - no design change

## Constitution check

| Article | Verdict | Why |
|---|---|---|
| 1 Questions go to the board | pass | the one open question (remap history) goes on the board as a row |
| 2 The player comes first | pass | the shown hexagram now matches the lines cast |
| 3 Primitives and footing | pass | n/a: no primitive touched |
| 4 Ontology invariants | pass | six line-to-face mapping and authored readings untouched |
| 5 Cheapest proof first | pass | reproduction script before any repair |
| 6 Tool before build | pass | the coin-table cast is the oracle, the reference JSON is reused |
| 7 Something to see | pass | n/a: no look; the evidence is the test output |
| 8 Reserved items | pass | none |
| 9 One session, one piece | pass | one repair |
| 10 Transcend and include | pass | the 2026-11-07 app table fix is kept and parity-tested |

## Approach

Keep the reference JSON as the only hand-authored table. `king-wen.ts` derives lookups from it for the app. The dependency-free shared core gets a generated file, with a test that fails on drift. The three binary-formula sites call the lookup. The alternative, a second hand-typed table in core, is how the 54 mismatches arose.

## Files touched

| File | Change |
|---|---|
| src/lib/iching/king-wen.ts | new authority |
| scripts/gen-iching-king-wen.ts, packages/bars-core/src/shared/iching-king-wen.generated.ts | generator and its output |
| packages/bars-core/src/shared/iching-struct.ts | table from the generated rows, fallback removed |
| src/actions/cast-iching.ts, src/app/api/daoe/cast-fortune/route.ts, src/lib/campaign-hub/draw-portal-spokes.ts | King Wen lookup |
| src/lib/__tests__/iching-parity.test.ts, src/actions/__tests__/cast-iching-parity.test.ts, vitest.config.ts | tests and registration |

## Order

1. Reproduce (done before repair).
2. Authority and generator, then consumers.
3. Exhaustive tests, then checks, then PR.

## What Wendell does, and when

Decides whether historical rows should ever be remapped (board row), after reading the impact assessment.
