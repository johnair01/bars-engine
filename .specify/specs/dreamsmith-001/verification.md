# Verification: Dreamsmith 001 (tickets cmx6t3j5, cmx6t5kx, cmx6tezx)

Run on 2026-12-03 in a cloud container, bars-engine at `b66e6db8` (Ontology Game files identical to `366da5a`).
No production code, database, network model call or private data was touched.

## Commands and results

| Command | Result |
|---|---|
| `npx tsx .specify/specs/dreamsmith-001/reference-trace.ts` | 12 of 12 demonstrations passed; wrote `reference-trace.out.json` |
| Same file with `confirmed()` broken to count proposed priors | fails at demonstration 2 ("a proposed prior changes nothing"), so the check can fail |
| `npx vitest run src/lib/ontology-game` | 1 file, 3 tests passed (`claim-code.test.ts`: decode, each refusal, fixed measures) |
| `npx tsx src/lib/coaching/__tests__/unpacking-walk.test.ts` | `unpacking-walk: ok` |
| `npx tsx src/lib/alchemy/__tests__/wuxing-cycles.test.ts` | `Wuxing cycle tests passed` |
| `npx vitest run` with a one-off config including only `src/lib/between/__tests__/crops.test.ts` | 6 tests passed (the repo's vitest config does not include it, and `tsx` cannot run its vitest imports) |
| `npm run build:ontology-game` | built `public/ontology-game` (377 KB); output unchanged in git |

## What each demonstration shows

1. Deterministic replay: the same priors and inputs give equal states and equal rankings (trace hash `ff1b1f16d226`).
2. Branching on confirmed priors: a proposed Joy note changes nothing; confirmed, it opens "return" and moves
   "temper with Joy" to the top (`flow-forward:4, tempering:3, ...` becomes `tempering:5, flow-forward:4, revisit:4, ...`).
3. Alternate branch (fear flows forward to sadness) and recursive revisit (into Joy at depth 1, back to the Fear
   crossroads at depth 0).
4. Pause and resume: a paused state refuses other input, survives a JSON round trip, and resumes on the same path.
5. No-AI baseline; an injector that throws, or answers 500 characters, falls back; only the wording slot differs.
6. Captured-response replay never calls the injector; promotion needs an accepting review and makes recipe v2 while
   v1 and its traces stay unchanged.
7. Synthetic Metal cases: Wonder and Excitement, Excitement alone, neither; intended feeling stays Wonder.
8. Ticket 3: recognized belief with no satisfaction has no feeling; partial recognition with satisfaction; mixed
   feelings (wonder and grief) kept as reported; a named claim records no feeling; capacity always empty.
9. Ambiguous Joy language: the lexicon maps both words to Joy; the Dreamsmith channel stays Fear and free words only
   propose an expression.
10. Historical claim compatibility: a real `OAG2.` code decodes through `decodeClaimCode` and stands as a confirmed
    claim prior with its legacy title and no reported feeling.
11. Privacy: no grant, no admin view; with a grant, no words and no ids.
12. Altitude lenses and GM operations are disjoint lists.

## Findings

- `src/app/admin/ontology-claims/page.tsx` shows every player's claim measures by player id with no player grant.
  No words are shown. It does not meet the privacy ruling on ticket `cmx6svkw`; the fix belongs to that build.
- The claim spec's "refuses polarity other than satisfied" has nothing to refuse: `k` rows carry no polarity.
- `ontology-game-bar-claim/tasks.md` shows T1 to T6 open though commit `75f5f564` built them; T4's database test
  does not exist.
- Metal satisfied naming disagrees across the repo (table in `spec.md`). Nothing was renamed.

## Missing coverage and not checked

- `content/ontology-game/browser-test.mjs` was not run. It needs React 18.2.0 UMD builds; the repo has React 19.2.3,
  which ships none, and the container could not fetch them in this session.
- No test covers `keepOntologyClaims` (idempotent write) or the admin page; no local database was started.
- `scripts/local/check.sh --build` was not run: no source file changed.
- The store records `records/emotional-state-engine` and `records/build-order-emotional-engine` were not read.
- The parent ticket `cmx6t0ghq01oli0pdgbqdqh86` could not be read (the work API answers 404).
- The ranking rule is a council draft; no player has walked it.
