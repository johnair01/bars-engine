# browser-verify — the Foundry's second named operation

One commit, one manifest, one browser, one disposable database, two accounts, two viewports, a receipt, and the stills
to prove it. Registered as **`foundry/browser-verify@1`** in [`registry.json`](registry.json).

It extends what Bridge 002 proved (`routing-001`, ticket `cmx6g1yhw01kci0pdvc61c5a8`) from a route check to a page
check, and keeps that operation's receipt shape: `operation`, `ticketId`, `commit`, `exitCode`, `passed`/`expected`,
`outputSha256`, `verdict`, `modelTokens`.

Spec: `.specify/specs/foundry-bridge-003/` (`spec.md`, `plan.md`, `tasks.md`, `research.md`).

## Before a claim: the capability answer

```bash
node tools/foundry/ops/capabilities.mjs --with-fixtures --json
```

Exit 0 when this machine can run the operation, 4 with a `missing` list when it cannot. It checks Node, Playwright,
that Chromium launches with the registry's flags, that a canvas gets a live WebGL context and paints, that
`document.fonts` reaches `loaded`, that `DATABASE_URL` is local, that a base URL is known, that both fixture accounts
resolve, and whether an evidence token is present. Post its JSON before dispatching a run: a "no" here is the run's
problem before it is the code's.

## A run

```bash
scripts/local/dev.sh dev                     # the disposable local database and the app; writes .local-dev/url
scripts/local/dev.sh run -- npx tsx scripts/local/foundry-fixtures.ts --json     # test-admin, foundry-partner
node tools/foundry/ops/capabilities.mjs --with-fixtures
node tools/foundry/ops/browser_verify.mjs \
  --manifest tools/foundry/ops/manifests/first-spark-1174.json \
  --out .local-dev/foundry/first-spark-1174 \
  --publish
```

Exit codes: `0` pass, `1` an assertion failed, `2` refused or an invalid manifest, `3` the wall-clock budget ran out,
`4` a capability is missing. A refusal happens **before** a browser opens and still writes a receipt, so the queue gets a
reason instead of silence.

The operation refuses when HEAD is not the manifest's commit, the tree is dirty, `DATABASE_URL` is not loopback, the
base URL is not an allowed host (loopback; `bars-engine.vercel.app` only with `--hosted` and a `hosts` entry in the
manifest), or the base does not answer.

## The manifest

`{manifestVersion: 1, operation, id, ticketId, commit, accounts, journeys[], hosts?}`. A journey is one account, one
viewport and a list of steps; each step is one assertion and may carry a `name`.

Step kinds, the whole set (`lib/manifest.mjs`): `goto`, `fonts`, `webgl`, `selector`, `text`, `count`, `click`, `fill`,
`press`, `url`, `reload`, `wait`, `noPageErrors`, `noConsoleErrors`, `noHorizontalScroll`, `shot`.

There is no step that evaluates code or runs a command, an unknown kind is refused, and so is a field the kind does not
take. That is what stops a manifest picked up from a queue from being a shell.

Limits: 8 journeys, 40 steps each, 120 assertions, 3 accounts, 5 s of declared waiting, 30 s per step timeout, 900 s per
run. Viewports are desktop 1280×800 and mobile 390×844, both at dsf 2 — registry values, not manifest choices.

## The receipt

`receipt.json` (and `log.txt`, and `shots/*.png`) in `--out`. Fields: `operation`, `version`, `registry`, `id`, `title`,
`ticketId`, `commit`, `branch`, `dirty`, `manifest{path,sha256,journeys,inherits}`, `isolation{database,base,hosted,
chromium}`, `startedAt`, `finishedAt`, `seconds`, `exitCode`, `counts{expected,passed,failed,skipped}`, `assertions[]`,
`evidence[]`, `diagnostics[]`, `truncated`, `verdict`, `modelTokens`, `outputSha256`.

`outputSha256` is the sha256 of the canonical JSON of everything else, so two receipts differ exactly when something in
them differs — including a still.

## Where the evidence goes, and how to read it back

`--publish` uses the doors the Council already reads. No new store, board, database or queue.

| What | Door | Read it back with |
| --- | --- | --- |
| Stills | MCP `put_picture` under one round id (`<id>-<sha7>-browser-verify`) | MCP `list_pictures {round}`, then `read_picture {sha}` |
| The run's record | MCP `post_board_docs` → `records/foundry-browser-verify-<id>-<sha7>` | MCP `find_records`, `read_rows {collection:'records', ids:[…]}` |
| The merge gate's summary | `POST /api/board/receipts` (`browser-receipts` board) | `GET /api/board/receipts?sha=<commit>`, `council/tools/browser_gate.py check` |

After publishing the stills, the publisher reads the round back through `list_pictures` and reports whether every still
is there, so "retrievable" is a check and not a claim.

Needs `COUNCIL_MENU_TOKEN`. Without it the run still verifies and still writes its local receipt; it just says it could
not publish.

## What it will not do

No arbitrary command, no evaluated code from a manifest, no remote database, no production write, no paid model, no
merge, no deploy, no claim on a ticket.

## The font/WebGL screenshot timeout

`scripts/local/shot.mjs` waited on the page's `load` event with a 180 s timeout and launched Chromium with no GL flags.
A webfont that never arrives, or an unaccelerated canvas, can hold `load` — so a screenshot became a three-minute wait.
Both are fixed at the cause: `domcontentloaded` then a bounded `load`, a bounded `document.fonts.ready`, SwiftShader
flags, and one bad page no longer ends the run. This operation asserts the same two things (`fonts`, `webgl`) rather than
hoping for them. The write-up is in the spec kit's `research.md`.
