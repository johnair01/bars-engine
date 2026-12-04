# Plan: Shadow Alchemy Inheritance 001

Gate: Wendell's review of `audit.md` and `spec.md`. No step below starts before it.

1. **Wait for or rebase on the shared contract.** Read bars PRs #1103 and #1104. If they have merged, import their
   session and event types. If not, mirror the field names in a local `types.ts` with a comment naming the contract
   record, so the later move is a rename.
2. **Fixture.** `src/lib/shadow-alchemy/fixtures/gatekeeper-001.ts`: the fictional inhabitant, its authored lines and
   the default step tags. Cite registry ids per line.
3. **Reducer.** `src/lib/shadow-alchemy/session.ts`: states, events, `step`, `stop`, the six outcome fields, the BAR
   draft builder. No imports from `@/lib/db`, `src/lib/economy/` or `src/actions/`.
4. **Runner.** `src/lib/shadow-alchemy/run.ts`: `run(seed, fixture, events)` with mulberry32, returning the transcript.
5. **Tests.** `src/lib/shadow-alchemy/__tests__/session.test.ts` covering acceptance 1–8, plus a golden transcript;
   add the file to the vitest include list.
6. **Check and report.** `scripts/local/check.sh --build`; pull request with the four report sections; mark ready and
   label `ship-next` only after review.

Cost estimate: one Sonnet session; about 400 lines including tests. No paid calls.

Decision recorded here, not asked: the proof ships headless. The spec's FR9 makes it importable by 2D, 3D and MCP, and
a surface adapter is the next ticket once the shared contract has merged.

## Amendment 1 (Living Dungeon)

7. Stage 0 is built in #1192 (`src/lib/shadow-alchemy/`). The Stage 1 reducer imports it.
8. After board row `ld-stage-review`: Stage 1 in `src/lib/living-dungeon/` (fixture, `layout()`, reducer, golden runs).
   About 500 lines with tests; one Sonnet session; no paid calls.
9. Stage 2 is a separate brief: copy the strike contract into `src/lib/` with a test, one bare-mountain map, one monster,
   the cultivation figure; ends in a look. Opus or Sonnet per the look rule.
