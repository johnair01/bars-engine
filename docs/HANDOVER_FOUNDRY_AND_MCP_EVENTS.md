# Handover: Foundry evidence, the ChatGPT last mile, and the MCP Events request

Written at the end of the 2026-12-01 session, on the instruction to stop work and leave notes rather than keep implementing. It is written for whoever picks this up next, human or agent, and it names what is proven, what is guessed, and what is untouched.

## Where the work stands

- Repository: `../bars-engine` (origin `johnair01/bars-engine`).
- Branch: `agent/freemilk/foundry-evidence`, commit `87cef7f`, pushed, merged with `main` at `4c10db4` (the 2026-12-02 daily ship), working tree clean. This note and the page that reads it at `/board/handover` landed there in `a906115`.
- Branch `agent/freemilk/mcp-sprite-assembly` holds the same Foundry work plus the sprite tools; it is the source of the open sprite PR.
- Pull requests: `#1129` open from `agent/freemilk/foundry-evidence` against `main` (this session's main delivery), `#1118` merged (chunked Foundry files), `#1117` open (GLB inside `put_picture`, superseded by `#1129`), `#1115` open (sprite tools, received a note pointing at the Foundry commits).

## What is done and where

### Foundry evidence, in the private bridge

The evidence package lives entirely in the existing private Foundry bridge. No new registry, no new store, no new auth path:

- `src/lib/board/foundry-images.ts` holds `publishFoundryEvidence`, the record shapes (`visual-reference` for images, `model-reference` for GLBs), the reference ids, the 4 MiB ceiling and the owner-only download URL.
- `src/lib/board/foundry-models.ts` reads a GLB without decoding it: magic and version check, declared length, every chunk boundary, the JSON chunk, and the counts a receipt needs (meshes, skinned meshes, joints, triangles, materials, animations).
- `src/app/api/board/foundry-images/route.ts` is the owner ingest door. It takes a batch of files as raw multipart bytes, field name `evidence` with `image` and `model` as fallbacks, and it answers a model with `Content-Disposition: attachment`.
- `src/app/board/foundry-upload/` is the page and the client that go with that door: per-file approval choice, baseline checkbox, `derivedFrom`, an expected SHA-256 field, and a receipt that shows the record type and the model summary.
- `src/app/api/mcp/route.ts` gained the read side: `read_research_model` answers an embedded resource (`council-model://<docId>`, `model/gltf-binary`), `read_picture` with `namespace: 'private-reference'` refuses a model and names that tool, and `publish_research_image` takes `approval`, `baseline` and `derivedFrom`.
- `src/lib/mcp-oauth/index.ts` lists `read_research_model` as read-only.

The rules the records keep: a model is detected by its GLB magic before sharp ever sees it, the published bytes are the original bytes, `approval` is `approved`, `candidate` or `unapproved` and the store never invents approval, a refinement must publish bytes that differ from the baseline it names, and a baseline may not name a refinement. A refinement whose bytes repeat its baseline is refused.

### The kit's handoff

The evidence package kit names a `handoff.md`, so a chat can land the kit whole with `put_content`:

- `src/lib/board/content-store.ts` allows `handoff.md` in the spec-kit pattern.
- `src/lib/board/pipeline.ts` carries `spec.handoff` and reports it as one `handoff:` line in `pipeline_status`.
- The `put_content` and `pipeline_status` tool descriptions name it, and `/board/foundry-upload` says which path to land.
- The handoff is not a Signed stage: `SPEC_KIT` stays `['spec.md','plan.md','tasks.md']`.

### Spec kits

- `.specify/specs/foundry-publication-bridge/spec.md`: FR-006 (from `#1118`, chunked files), FR-007 to FR-009 (model evidence, approval and baseline, the embedded-resource read).
- `.specify/specs/character-foundry-evidence-package/`: `spec.md`, `plan.md`, `research.md`, `tasks.md`, `6FACE_PASS1_2026-11-30.md`, and `handoff.md` (the kit's own paste instruction, with the ingest order and the four self-validation gates).
- `.specify/specs/foundry-chatgpt-last-mile/`: `spec.md`, `plan.md` (the three doors and their limits), `tasks.md`.

### Board records

Two records were posted, whole, with `post_board_docs`:

- `character-foundry-evidence-package-2026-11-30`, the package record: the specimen table, the Drive links, the ingest order, forward links to the seven canonical Council records, and the binary-transfer and binary-inheritance records either side of it.
- `foundry-chatgpt-last-mile-001-receipt-2026-12-01`, the work receipt: what landed, the coordination notes, the registry failure, and the honest verdict, "not proven: the direct file binding is unverified; fixture tranche not ingested; ticket not closed".

The seven canonical records were not edited. A board record is posted whole by the store's own rule (a revision is a new docId), so the package links forward to them through `relatedRecords` and they stay as they were.

### Gateway documentation

`docs/CHATGPT_COUNCIL_GATEWAY.md` went from 40 tools to 41, gained the Foundry model evidence section, and closes by naming the kit's `handoff.md` and the `handoff:` line.

### The notes in the app

The board reads this file at `/board/handover`, owner only, so a session finds the handover without a checkout:

- `src/lib/board/handover.ts` reads the file by its path and answers its text, title, size and the SHA-256 of the bytes; the page shows that hash beside the note.
- `src/app/board/handover/page.tsx` is the door: the note rendered as markdown, the path and hash above it, a link back to `/board/foundry-upload` and to `/board/studio` below. No `@page` annotation, so the route registry gains nothing and no agent gets a second copy through it.
- `next.config.ts` traces the file into that page's function (`outputFileTracingIncludes`), because the build cannot see a path a module computes. Without that line the page works locally and answers "not in this deployment" in production.
- `src/lib/board/__tests__/handover.test.ts` guards both: the note reads with a hash, and the tracing line is still there.
- `/board/foundry-upload` links to the notes, and the notes link back.

## What is not done, and why

### CI on #1129: the registry, and what the correction actually was

The `check` job (`142689374753`, commit `2c42776`) failed at `npm run check:registry`: "public/registry.json does not match the routes in src". The first reading of that failure was wrong, and it is kept here because the wrong reading is the trap.

`scripts/build-registry.ts` records `func.getStartLineNumber()`, and that is the exported function's own line, not its JSDoc. The health route proves it: `/src/app/api/health/route.ts` is registered at line 19, its `export async function GET()`, though its JSDoc opens at 9. Read that way, the branch's own three numbers (1413, 1517, 1535) were right for its own file, and the red check was never those lines being off by the JSDoc.

The `check` runs on the branch merged with `main`, and `main` had moved to `4c10db4`, the 2026-12-02 daily ship, which added `farm_world_change` and `farm_world_read` to the same `route.ts`. In the merged file POST, GET and DELETE are on 1483, 1587 and 1605. The merge also left `main`'s registry description, which ends at `book_quests` and had dropped the sprite tail from `main`'s own source. Both were settled in the merge commit `87cef7f`: the three numbers set to the merged declarations, and the description restored to what the merged source renders. Only `public/registry.json` conflicted; `route.ts` merged cleanly with both sides' tools.

Not proven from here: no shell could run `npm run build:registry`, so the run on `87cef7f` is the proof, and it had not reported when this note was written. The unrelated warnings in the same log are pre-existing: Node 20 deprecation, and `fatal: No url found for submodule path 'tools/spec-kit' in .gitmodules`.

### The evidence bytes were never ingested

Nothing was fetched and no hash was checked against stored bytes. The three specimens exist only in the owner's private Google Drive and were never brought into the bridge:

- `vesper.glb`, the rigged pre-refinement baseline: 2,081,316 bytes, SHA-256 `122c90f29e728bb7accaa8372b7ceb50f0ba79f88cd3271cb3d99ee54b6f1fe8`, Drive `1lXuzbJn0Ja4p7aXyEfXs59GTwx27wF7z`.
- The Sylva raw GLB, the refinement source: 1,627,308 bytes, SHA-256 `e9ec2d699675ee861f0b7813d5d5664fa89e22c474a02d418f738fbc510cd13b`, Drive `1Jw8s3qYff_TsScqfUBAncwuJoFM36QZY`.
- The evidence ZIP: 16,766,552 bytes, SHA-256 `1702855a475e90c1f1795477185ed79148aca2fbe6d6ca17001389300a6133a5`, Drive `1uJHmQyvckovEMkDGMzKGpJrdgyCX5rdx`.

Those hashes are the ones the owner supplied in the package; they have not been verified against the bytes. The three approved Calrunian book concept boards were likewise never ingested, and they are still the intended acceptance fixtures.

### The last-mile ticket was never moved

Ticket `cmx4q1b22012qi0pdxp8b4jfc` is still `ready` with `claimedBy: null`. `steer_ticket` to lane `claude` failed because the request to allow it was not answered within ten minutes; it was not retried, since a refusal stands until the user writes again.

### Council Event Inheritance 001 has research only

The request for the Summoning Bell exists as a record read (`lantern-harbor-mcp-events`) and three fetched references. There is no spec kit, no branch, no code and no board record for it. `#1117` still has no decision (the model path now lives in `#1129`), and `#1129` has no review.

## Council Event Inheritance 001, as left

**Objective.** Prove that an event originating in BARS Engine can reach ChatGPT without the user manually prompting the receiving agent. The receiving agent summarizes a ticket; it does not execute, and nothing writes to production.

**Priority 0 audit, before any implementation.** The live Council Gateway reports version 1.10.0 and protocol 2026-07-28. Inspect how `server/discover` is answered today, where those two strings are written, what event infrastructure exists (it is believed to be none), how the work queue moves a ticket between states, and whether any webhook delivery code exists. The audit has not been done.

**What is already established from the sources**, so it need not be fetched again:

- The extension identifier is `io.modelcontextprotocol/events`.
- ChatGPT's plugin support is webhook deliveries only, negotiated over `initialize` or protocol `2026-07-28` through `server/discover`. It supports neither poll, stream, nor the `gap` and `terminated` lifecycle states, so a subscription that cannot deliver must be refused rather than left to time out.
- The methods are `events/list`, `events/subscribe`, `events/unsubscribe`.
- Deliveries are signed with Standard Webhooks headers (`webhook-id`, `webhook-timestamp`, `webhook-signature`), the subscription is named by `X-MCP-Subscription-Id`, the secret is `whsec_` followed by the base64 of 24 to 64 random bytes, the payload is at most 256 KiB, retries back off exponentially, redirects are never followed, and SSRF checks happen at delivery time.

Still unread: SEP-3415 from offset 59727 (endpoint verification, the delivery profile, the cursor lifecycle, error handling, Appendix A). Not yet confirmed in the code: how `server/discover` answers, the ticket state transitions in `src/lib/work/queue.ts` and `src/lib/work/tick.ts`, and that no outbox exists. `package.json` has no `@modelcontextprotocol/sdk`, so the gateway is hand-rolled JSON-RPC and the extension must be advertised by hand, which the audit should confirm before the plan is written.

**Minimal implementation, when it is written.** Advertise the official extension in the `server/discover` capabilities; expose one narrowly scoped test event for `council.ticket.ready`; take authenticated webhook subscriptions with signed delivery; keep an isolated synthetic ticket fixture that dispatches no real work; keep event ids stable, emit delivery receipts, and honour authorization revocation. Subscriptions belong in the existing database, so a new Prisma model is a decision to record, not to take silently. The request is explicit that there must be no competing database and no competing task queue.

**Acceptance, from an iPhone.** Configure a subscription to the isolated event in ChatGPT, trigger the fixture from outside, and confirm ChatGPT receives the event and reads the ticket with the existing Council tools. Then try a duplicate delivery and a revoked authorization.

## Next steps, in order

1. Set the three registry line numbers above (or run `npm run build:registry` on a machine) and push; the `check` job should go green.
2. Read the rest of SEP-3415 and finish the four audit points.
3. Write the spec kit for the events extension under `.specify/specs/`, in the shape the Foundry kits already use, including a six-face pass.
4. Implement on a fresh branch off `main`, not on `agent/freemilk/foundry-evidence`.
5. Publish the findings, the deployment reference and the exact iPhone test steps onto the board record `lantern-harbor-mcp-events`, and say plainly what remains unproven.
6. The older loose ends are still open: ingest the three specimens and the three book boards, the review of `#1129`, the decision on `#1117`, and the queue lane for ticket `cmx4q1b22012qi0pdxp8b4jfc`.

## What must not be broken

- No competing registry, store, database or task queue. Bytes go to the `refs/` content namespace, records to the board store, subscriptions to the existing database.
- No production gameplay changes and no production writes from the events test.
- A board record is posted whole; a revision is a new docId, never an edit.
- The store never invents approval: until the owner rules, a record stays `unapproved`.
- `read_picture` stays the image door; a model is only ever read with `read_research_model`.
- The spec-kit allowlist keeps `handoff.md` but `SPEC_KIT` keeps its three Signed stages.

## Files this session touched

`src/lib/board/foundry-images.ts`, `src/lib/board/foundry-models.ts`, `src/lib/board/store.ts`, `src/lib/board/content-store.ts`, `src/lib/board/pipeline.ts`, `src/lib/mcp-oauth/index.ts`, `src/app/api/board/foundry-images/route.ts`, `src/app/board/foundry-upload/page.tsx`, `src/app/board/foundry-upload/upload.tsx`, `src/app/api/mcp/route.ts`, `public/registry.json`, `docs/CHATGPT_COUNCIL_GATEWAY.md`, the three spec kits under `.specify/specs/`, and the tests beside `foundry-images`, the MCP route, `content-store` and `pipeline`. The tests were written but have not been run: there is no shell on the device this was written on, and CI is the only place they execute.
