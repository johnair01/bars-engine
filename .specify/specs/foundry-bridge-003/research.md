# Foundry Bridge 003 — audit, and what is reused

## What Bridge 002 actually left

Read from the board, not from a guess: ticket `cmx6g1yhw01kci0pdvc61c5a8` (state `done`, `claimedBy: "box: foundry
worker"`, `attempts: 1`) and records `remote-box-autonomous-pickup-012`, `remote-box-connectivity-inheritance-003`,
`remote-box-foundry-execution-002`, `remote-box-code-implementation-intake-001`.

- The runner is **not in either repository**. Its installed source, its credential scope and its registry were named
  "unverified" by the records themselves. What is proven is its *behaviour* and its *receipt shape*: one ticket in,
  one operation out, `{operation, ticketId, commit, exitCode, passed, expected, outputSha256, verdict, modelTokens}`.
- The runner polls the existing authenticated HTTPS queue (no new admin service), displaces the Calrunian text worker
  while it runs, and uses a broad Council credential.
- Its own record asks for exactly this next step: "durable receipt events, named operation expansion and provider
  qualification", with scoped credentials.

So Bridge 003 adds the operation on **this** side of the wire, in git, where it can be reviewed, linted and tested, and
defines the contract the installed runner reads. It does not touch the installed runner, the text worker or any timer.

## What exists and is reused

| Need | Already in the repo | Reused as |
| --- | --- | --- |
| Disposable database, one per workspace | `scripts/local/dev.sh` (Postgres, `bars_<folder>_<hash>`, outbound keys blanked), `src/lib/local-db-guard.ts` | The operation refuses any non-loopback `DATABASE_URL` with the guard's own rule; fixtures run under `dev.sh run` |
| Two fixture accounts | `prisma/seed.ts` (admin `test-admin`, 40 seeded players, password `password`), `scripts/ensure-admin-local.ts` as the upsert shape | `scripts/local/foundry-fixtures.ts` ensures `test-admin` and `foundry-partner`, idempotently, and proves both have an `Account` with a password |
| Browser | Playwright chromium in cloud sessions; `scripts/local/look-check.mjs` and eleven `tools/foundry/*.mjs` all launch it with `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader` | The same launch line, one browser per run |
| Stills | `scripts/local/shot.mjs` (`WIDTHS`, `AS`, `FULL`, `WAIT`) | Fixed viewports and the same cookie (`bars_player_id`) |
| Evidence store | `scripts/check-look-frame.mjs --post` → `/api/board/content` + `session-writes`; MCP `put_picture`/`read_picture`/`list_pictures` | MCP `put_picture` under one round id: no new store |
| Receipt the merge gate reads | `POST/GET /api/board/receipts` (`src/app/api/board/receipts/route.ts`, read by `council/tools/browser_gate.py`) | The same door, extended with optional fields, old shape untouched |
| Records | `post_board_docs` → `records`, read by `find_records`, `read_rows`, `GET /api/board/records/[docId]` | One record per run |
| Browser safety rules | `council/tools/browser_safety.py` (no `@latest`, no bare `npx playwright`, no `--no-sandbox`, `goto` only to a local page or bars-engine) | Followed, not restated |
| A bounded .mjs with its own suite | `scripts/look-row.mjs` + `scripts/__tests__/look-row.test.mjs` | `tools/foundry/ops/lib/*.mjs` + its suites |

## The font/WebGL screenshot timeout, found

`scripts/local/shot.mjs` asked for `page.goto(url, { waitUntil: 'load', timeout: 180_000 })`. Two things on these pages
make `load` a promise that may never be kept:

1. **A webfont.** `load` waits on every subresource, stylesheet fonts included. Nothing in the script ever awaits
   `document.fonts.ready`, so a font that is slow, swapped or dropped holds `load` — and the run — until the 180 s
   timeout. A still taken earlier would have shown a fallback face; the script has no way to say which.
2. **An unaccelerated WebGL context.** `chromium.launch()` was called with no flags, so headless Chromium on a machine
   with no GPU may hand the page a context that never renders, or spend tens of seconds failing to. Two neighbouring
   scripts in this repo already knew this: `scripts/local/look-check.mjs` and every `tools/foundry/*.mjs` launch with
   `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader`.

The fix is in both places, at the level the fault lives:

- `shot.mjs` now launches with SwiftShader, waits on `domcontentloaded` and then on a bounded `load` (15 s), and awaits
  `document.fonts.ready` inside the page with its own cap, so a font can delay a picture by seconds but not by three
  minutes. One page that fails no longer takes the rest of the run with it.
- The operation asserts rather than hopes: a `fonts` step fails when `document.fonts.status` is not `loaded`, and a
  `webgl` step fails when the canvas has no GL context or the sampled pixels are all empty. A page whose 3D library never
  arrived is a named failure, not a timeout.

## What is not proven here

- No capability check has run on the box. `tools/foundry/ops/capabilities.mjs` exists and is deterministic; until an
  operator runs it there and posts the JSON, "the box can run this" is a design claim.
- No browser has been driven from this session (no shell on the device this was written on). The operation's logic is
  covered by two vitest suites; the browser half is covered by CI only in the sense that the modules load and typecheck.
- The First Spark manifest's selectors were read from `public/between/farm.html`, `public/between/land.html` and
  `public/foundry/harness/t2/index.html` (`#stage`, `#loading`, `#cap`, `#homeBtn`, `#loadStep`, `#hud`, `#stage canvas`,
  `#where`). They have not been exercised against a running app.
