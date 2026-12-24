# Foundry Bridge 003 — Autonomous playtester

Status: implemented in the repository, not yet dispatched on the box. Nothing has claimed a ticket, written production
data, called a paid model or opened a pull request.

Ticket: none on the board (`browser-verify` is registered here before any dispatch).
Predecessor: **Bridge 002**, `remote-box-autonomous-pickup-012`, ticket `cmx6g1yhw01kci0pdvc61c5a8`, operation
`routing-001`, commit `5b4e79861dc31e6483ea5b5abab519ae023cf61b`, receipt
`{"exitCode":0,"passed":21,"expected":21,"outputSha256":"393383fb60b0...","verdict":"pass","modelTokens":0}`.
Accepted direction: `remote-box-foundry-execution-002` — "add execution capability as an explicitly separate worker
mode, not a general shell… fail closed for arbitrary command, unapproved repo/ref, remote DB, expired lease or missing
artifacts… check before any claim that runner is capable; evidence first, then close."

## Why

Bridge 002 proved one fixed, deterministic operation could be picked up and completed unattended. Its own record names
what it did not have: no independent verifier, no scoped credentials, no provider discovery, no arbitrary task support,
and only one named operation. The next thing the queue needs is a second named operation whose subject is a *playable*
page rather than an HTTP route: someone has to look at the screen, at two viewports, for two accounts, and leave proof.

`browser-verify` is that operation. It is the first operation that opens a browser, so it is also the first whose
evidence is a picture, and the first whose failure the merge gate can read without a human.

## Requirements

- **FR-001 Registration.** An operation is registered by a reviewed record in `tools/foundry/ops/registry.json`, with an
  identifier (`foundry/browser-verify@1`), an entry script, a manifest directory, fixed viewports, allowlisted hosts and
  numeric limits. A runner may only execute an operation the registry names; there is no path from a ticket's text to a
  command.
- **FR-002 Explicit target.** A run names the commit it verifies (40 hex) and a test manifest. The operation refuses,
  before a browser opens, when the checkout's HEAD is not that commit, when the tree is dirty, when the manifest does not
  validate, when `DATABASE_URL` is not a local database, or when the base URL is not loopback. A refusal leaves a receipt
  saying which rule stopped it.
- **FR-003 Isolation.** Every run gets its own browser, its own context per account and viewport, and its own cookie jar;
  no context is reused between the two fixture accounts. The database is the workspace's disposable local Postgres from
  `scripts/local/dev.sh`, whose outbound keys are blanked. The operation opens the network to nothing else: loopback, and
  `bars-engine.vercel.app` only when the manifest names it and the caller passes `--hosted`.
- **FR-004 Two viewports.** Desktop (1280×800, dsf 2) and mobile (390×844, dsf 2, touch) are registry values, not
  manifest choices. Evidence is one still per journey at its own viewport.
- **FR-005 Named assertions.** Each step carries a name; a default name is built from the journey, position and kind, so
  every assertion in a receipt can be pointed at. Failure diagnostics name the assertion, the kind, the selector
  involved, the elapsed time and the first line of the browser's error.
- **FR-006 Structured receipt.** One JSON object per run: operation and version, ticket, commit, branch, manifest path
  and sha256, isolation facts, start and finish, exit code, expected/passed/failed counts, every assertion with its
  status, every still with its byte count and sha256, diagnostics, verdict and `outputSha256`. The verdict is `pass`,
  `fail`, `refused` or `error`; `pass` requires zero failures and at least one assertion.
- **FR-007 The screenshots are evidence, not decoration.** A still is written for every journey and for every `shot`
  step, fingerprinted, and published into the board store under one round id. The receipt's fingerprint covers the
  stills' hashes, so a receipt whose pictures changed is a different receipt.
- **FR-008 Canonical retrieval.** The same board doors the Council already reads: `list_pictures {round}` for the stills,
  `read_picture {sha}` for one, `find_records`/`read_rows collection=records` for the run's record, and
  `GET /api/board/receipts?sha=` for the merge gate's summary. No new store, board, database or queue.
- **FR-009 The merge gate keeps working.** The extended receipt is stored on the existing `browser-receipts` board and
  keeps `{sha, passed, failed, skipped, seconds}` exactly where `council/tools/browser_gate.py` reads them. Extended
  fields are optional; a malformed one is refused 400 rather than stored.
- **FR-010 No model tokens.** The operation is deterministic. `modelTokens` is 0 and recorded.
- **FR-011 Bounded.** At most 8 journeys, 40 steps each, 120 assertions, 3 accounts, 5 s of declared waiting per step,
  30 s per declared step timeout, and a 900 s wall clock that aborts with exit 3. Beyond a limit the manifest does not
  validate.
- **FR-012 Nothing arbitrary.** No step evaluates code the manifest supplies; the step kinds are a closed set in
  `tools/foundry/ops/lib/manifest.mjs`. A manifest carrying an unknown step kind or an unknown step field is refused.
- **FR-013 The timeout has a cause, not a workaround.** A screenshot must not wait on the page's `load` event, which a
  page with a hanging webfont or an unaccelerated WebGL context can delay indefinitely, and must not take a still of a
  canvas that never got a GL context. The operation boots Chromium with SwiftShader, waits on `domcontentloaded`, bounds
  the font wait in the page, and asserts both — `scripts/local/shot.mjs` carried the same fault and is fixed with it.
- **FR-014 Capability before claim.** `tools/foundry/ops/capabilities.mjs` answers, in one JSON object, whether this
  machine can run the operation at all: Node, Playwright, Chromium, WebGL, fonts, base URL, local database, both fixture
  accounts and an evidence token. A run is not dispatched until that answer says `ok`.

## Non-goals

- No general shell, no arbitrary command from a ticket, no code-authoring capability (`remote-box-code-implementation-intake-001`
  owns that, and it must inspect this worker first).
- No duplicate of the gameplay ticket, no second First Spark verifier. The browser operation verifies *pages*; PR #1174's
  own `scripts/first-spark-route-check.ts` verifies the three seams at route level. Neither replaces the other.
- No production writes, no paid inference, no automatic merge, no deployment.
- Not a replacement for Wendell's phone. A headless Chromium with software GL is evidence that a page loads and paints;
  it is not a hand on a screen.
