# Foundry Bridge 003 — plan

## Shape

One new operation, one registry record, one manifest, one capability probe, one publisher, one fixture script, and a
backwards-compatible widening of the receipt the merge gate already reads. No new service, store, board, database,
queue or credential.

```
tools/foundry/ops/
  registry.json                 foundry/browser-verify@1 — entry, limits, viewports, hosts, provenance of routing-001
  browser_verify.mjs            the operation: refuse, launch, drive, assert, fingerprint, receipt
  capabilities.mjs              can this machine run it? one JSON answer, exit 0 or 4
  publish.mjs                   receipt → /api/board/receipts, stills → MCP put_picture, run → MCP post_board_docs
  lib/manifest.mjs              the closed step set and the limits, checked before a browser opens (pure)
  lib/receipt.mjs               canonical JSON, fingerprint, verdict, counts, merge-gate summary (pure)
  manifests/first-spark-1174.json
  __tests__/manifest.test.mjs
  __tests__/receipt.test.mjs
scripts/local/foundry-fixtures.ts    two fixture accounts, idempotent, local database only
scripts/local/shot.mjs               the font/WebGL timeout fixed at its cause
```

## Why the logic is split from the browser

`lib/*.mjs` holds everything that decides: what a manifest may say, what counts as a pass, what the fingerprint covers.
That half is covered by vitest on CI with no browser and no database. `browser_verify.mjs` holds only the part that
needs Chromium, so the expensive half has nothing in it that a test could have caught cheaply.

This is the shape `scripts/look-row.mjs` + `scripts/__tests__/look-row.test.mjs` already uses in this repo.

## The run

1. **Read the registry** for `browser-verify`; a missing or mismatched id is exit 2.
2. **Load and validate the manifest** (`lib/manifest.mjs`). Every problem is named at once, not the first one.
3. **Refuse, before a browser opens**, on: HEAD ≠ the manifest's commit; a dirty tree; `DATABASE_URL` not loopback
   (the rule from `src/lib/local-db-guard.ts`); a base URL that is not loopback, unless `--hosted` and the manifest
   names that host; an unreachable base URL. A refusal writes a receipt with `verdict: "refused"` and exits 2, so the
   queue gets a reason instead of silence.
4. **Launch one Chromium** with the SwiftShader flags this repo already uses, and one context per journey with its
   account's cookie. A context is never shared between the two accounts.
5. **Drive the steps**, naming each assertion, catching each failure into `diagnostics` and carrying on so one receipt
   reports every fault.
6. **Take the stills**: one per journey, plus one per `shot` step, each fingerprinted.
7. **Write and print the receipt**, then, with `--publish`, hand it to the existing doors.

## The receipt

```json
{
  "operation": "browser-verify", "version": 1, "registry": "foundry/browser-verify@1",
  "ticketId": "…", "commit": "…", "branch": "…", "dirty": false,
  "manifest": { "path": "…", "sha256": "…", "journeys": 4 },
  "isolation": { "database": "local", "base": "http://127.0.0.1:3217", "hosted": false, "contexts": 4 },
  "startedAt": "…", "finishedAt": "…", "seconds": 41.2, "exitCode": 0,
  "counts": { "expected": 34, "passed": 34, "failed": 0, "skipped": 0 },
  "assertions": [ { "name": "owner-farm-desktop/…", "journey": "…", "viewport": "desktop", "kind": "selector", "status": "pass", "ms": 412 } ],
  "evidence": [ { "journey": "…", "viewport": "desktop", "page": "/between/farm.html", "shot": "shots/…png", "bytes": 184213, "sha256": "…" } ],
  "diagnostics": [],
  "verdict": "pass", "modelTokens": 0, "outputSha256": "…"
}
```

`outputSha256` is the sha256 of the canonical JSON of the receipt without that field — the same idea as Bridge 002's,
so two receipts are the same receipt exactly when nothing in them differs.

## Publishing

- `POST /api/board/receipts` keeps `{sha, passed, failed, skipped, seconds}` and gains optional `operation`, `verdict`,
  `exitCode`, `assertions` (name and status only), `evidence` (viewport, sha256, bytes, shot), `manifestSha256`,
  `ticketId`, `modelTokens`. `council/tools/browser_gate.py` is untouched and still finds its four numbers.
- Stills go through MCP `put_picture` with one `round` id, so `list_pictures`/`read_picture` return them exactly as
  they return any other round's.
- The run's record goes through MCP `post_board_docs` into `records`, where `find_records` finds it.

## What was deliberately not done

- Not added to the installed box runner: its source is not in these repos, and `remote-box-code-implementation-intake-001`
  says to inspect it before changing shared services. The contract is what Bridge 003 delivers; the operator wires it.
- No MCP tool added: the existing five (`put_picture`, `read_picture`, `list_pictures`, `find_records`, `read_rows`)
  already retrieve everything this operation produces.
- No claim on the First Spark ticket. The operation is registered and its capability probe exists; the ticket moves
  when an operator has run the probe on the box and posted its answer.
