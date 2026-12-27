# Foundry Bridge 003 — tasks

Wake Up — audit

- [x] Read the proven infrastructure: ticket `cmx6g1yhw01kci0pdvc61c5a8`, records `remote-box-autonomous-pickup-012`,
      `remote-box-connectivity-inheritance-003`, `remote-box-foundry-execution-002`,
      `remote-box-code-implementation-intake-001`, `foundry-instrument-library-v0-1`.
- [x] Establish that the installed runner is not in either repository, and record that as a limit rather than a guess.
- [x] Inventory what is reused: `scripts/local/dev.sh`, `src/lib/local-db-guard.ts`, `scripts/local/shot.mjs`,
      `scripts/local/look-check.mjs`, `scripts/check-look-frame.mjs`, `src/app/api/board/receipts/route.ts`,
      `council/tools/browser_gate.py`, the MCP picture and record doors, `council/tools/browser_safety.py`'s rules.
- [x] Find the font/WebGL screenshot timeout's cause in `scripts/local/shot.mjs` (`.specify/specs/foundry-bridge-003/research.md`).

Clean Up — prerequisites

- [x] Fix `scripts/local/shot.mjs`: SwiftShader flags, `domcontentloaded` then a bounded `load`, a bounded
      `document.fonts.ready`, a per-page failure that does not end the run.
- [x] `scripts/local/foundry-fixtures.ts`: `test-admin` and `foundry-partner`, idempotent, both with an `Account` and a
      password, refusing a non-local database.
- [ ] Run the fixture script on a machine with a shell and a local Postgres (`scripts/local/dev.sh run -- npx tsx
      scripts/local/foundry-fixtures.ts --json`). Not run here: no shell on the device this was written on.

Grow Up — register the capability

- [x] `tools/foundry/ops/registry.json`: `foundry/browser-verify@1`, with Bridge 002's `routing-001` receipt kept as
      provenance.
- [x] `tools/foundry/ops/lib/manifest.mjs`: the closed step set, the limits, and validation that names every problem.
- [x] `tools/foundry/ops/lib/receipt.mjs`: canonical JSON, `outputSha256`, counts, verdict, merge-gate summary.
- [x] `tools/foundry/ops/browser_verify.mjs`: refuse first, one browser, a context per account and viewport, named
      assertions, diagnostics, stills, receipt, exit codes 0/1/2/3/4.
- [x] `tools/foundry/ops/capabilities.mjs`: Node, Playwright, Chromium, WebGL, fonts, base URL, local database, fixture
      accounts, evidence token — one JSON answer.
- [x] `tools/foundry/ops/publish.mjs`: `/api/board/receipts`, MCP `put_picture`, MCP `post_board_docs`.
- [x] `src/app/api/board/receipts/route.ts`: the optional extended fields, validated, with the old shape untouched.
- [x] Suites `tools/foundry/ops/__tests__/{manifest,receipt}.test.mjs`, registered in `vitest.config.ts`, and a
      `frontend-check.yml` step so CI runs them.
- [ ] Run the capability probe on the box and post its JSON. Not run here: no shell, and the box is reached only by its
      operator.

Show Up — the first undertaking

- [x] `tools/foundry/ops/manifests/first-spark-1174.json`: ticket `cmx6czhv901j3i0pd3w5ikgn6`, commit
      `6ddb673487072eedf59ff92ef67141512b2249e3` (PR #1174's head as read from GitHub), two accounts, four journeys,
      both viewports, `fonts` and `webgl` asserted, stills per journey.
- [x] Name the three inherited research records in the manifest (`first-spark-follow-the-bar-004`,
      `first-spark-chapter-one-progression-001`, `first-spark-remote-native-verification-010`) so a run cannot drift off
      the undertaking it belongs to.
- [ ] Verify PR #1174's head at run time. The operation refuses unless HEAD is exactly the manifest's commit; that check
      has not run.
- [ ] Dispatch. Deliberately not done: the direction is capability first, and no capability answer exists yet.
- [ ] Close the First Spark ticket with the receipt. Waits on the run.

## Not claimed

Nothing in this kit says the box can run it, that a page was opened, or that PR #1174 passes. Those are the run's to
prove, and no run has happened.
