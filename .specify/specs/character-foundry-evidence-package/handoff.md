# Handoff — ingest the Character Foundry Evidence Package, and prove it

**For:** one AI session with a shell, a checkout of `bars-engine`, and the owner's authenticated
Google Drive. A chat with no shell and no Drive cannot finish this; it can only read the record.
**Written:** 2026-11-30, from the FreeMilk chat that built the bridge.
**Spec:** `.specify/specs/character-foundry-evidence-package/` (spec.md, plan.md, research.md, tasks.md,
6FACE_PASS1_2026-11-30.md), extending `.specify/specs/foundry-publication-bridge/`.
**Board record:** `character-foundry-evidence-package-2026-11-30` (specimens, hashes, approvals, order).

## Goal

Put the real bytes of the Foundry specimens into the Council's private store through the existing
bridge, verify every hash, keep each approval and Vesper's baseline, and prove from a second
environment that an AI can find the research, see a picture and obtain the original GLB. Nothing in
production gameplay changes.

## What already exists (do not rebuild it)

The working tree on branch `agent/freemilk/mcp-sprite-assembly` holds the change, uncommitted:

- new `src/lib/board/foundry-models.ts` — GLB container and structure reader.
- `src/lib/board/foundry-images.ts` — `publishFoundryEvidence`, `approval`, `baseline`, `derivedFrom`,
  `model-reference` / `visual-reference`, `foundry-model-…` / `foundry-image-…` ids, no re-encode of a model.
- `src/app/api/board/foundry-images/route.ts` — takes the file as `evidence`, serves a `.glb` as an attachment.
- `src/app/board/foundry-upload/{page.tsx,upload.tsx}` — the owner door.
- `src/app/api/mcp/route.ts` — `read_research_model` (embedded resource), `read_picture` refusal for a model.
- `src/lib/board/store.ts`, `src/lib/mcp-oauth/index.ts`, `docs/CHATGPT_COUNCIL_GATEWAY.md`,
  two tests, the parent spec and tasks.

Decisions already made, so you do not redo them: approval defaults to `unapproved` and is never
invented; a model is only ever a `reference`; a baseline may not name a refinement; a refinement names
the baseline's SHA-256 and must publish different bytes; the board refuses in-place record edits, so a
revised record is a new docId.

The kit is also the app's reading surface: `put_content` takes `.specify/specs/<strand>/handoff.md` beside
spec.md and tasks.md, and `pipeline_status` answers a `handoff:` line from the store. Land the kit
(spec.md, plan.md, tasks.md, research.md, this file) with `put_content` under strand
`character-foundry-evidence-package` before the first upload, so a session with the MCP and no checkout is
pointed at this brief.

## Inputs (where they live)

`Calrunia Campaign/Foundry Evidence 2026-11-30`, the owner's Google Drive. Drive is interim transport;
this store is canonical.

| File | Drive ID | Bytes | SHA-256 |
| --- | --- | ---: | --- |
| vesper.glb (rigged, original) | 1lXuzbJn0Ja4p7aXyEfXs59GTwx27wF7z | 2,081,316 | 122c90f29e728bb7accaa8372b7ceb50f0ba79f88cd3271cb3d99ee54b6f1fe8 |
| Sylva raw GLB | 1Jw8s3qYff_TsScqfUBAncwuJoFM36QZY | 1,627,308 | e9ec2d699675ee861f0b7813d5d5664fa89e22c474a02d418f738fbc510cd13b |
| Original evidence ZIP | 1uJHmQyvckovEMkDGMzKGpJrdgyCX5rdx | 16,766,552 | 1702855a475e90c1f1795477185ed79148aca2fbe6d6ca17001389300a6133a5 |

Inside the ZIP, from `character-foundry-specimen-manifest-2026-11-30`:

| Entry | SHA-256 | Approval | Role | researchId |
| --- | --- | --- | --- | --- |
| IMG_2600.png | 60a6ee5b2f06e555dae8ebee23bf61f08ab8faee9b1a6ed723e1f33c0d672f36 | approved | reference | living-sculpture-manufacturing-profile-v0-1 |
| IMG_2601.png | aecfb531e97920abd83620135863506d6f60336b963b36e908c5eda2b31155b9 | approved | reference | living-sculpture-manufacturing-profile-v0-1 |
| IMG_2602.png | fd86aa6c6bdb5ecf35376bdd25bad91a597c2a2dd29545483f196094ea483d78 | approved | reference | living-sculpture-manufacturing-profile-v0-1 |
| Vesper accepted turnaround | 1e5de59f4e1cb22d845d59b6395851d58592cf8f2866bd50a5195951c286c3e1 | approved | overview | living-sculpture-manufacturing-profile-v0-1 |
| Sylva approved green master | c1e6f23792d1bfb6d12412efacf7a1aff71e617bbb73292e90ea3748d5206ae4 | approved | overview | character-foundry-attune-appearance-v0-1 |
| Sylva four-view sheet | a678ac647756bb80a5fec89d644ffe80d17bd012f761da32ab14b035e56743a5 | approved | overview | sylva-second-forging-character-fixture |
| Sylva front / right / back / left | f661907d… / a2e19e13… / 6d976454… / 6f415c14… | approved | detail | sylva-second-forging-character-fixture |

Vesper's `vesper.glb` is `approved`, `reference`, `baseline: true`, researchId
`character-foundry-refine-embodiment-v0-1`. The Sylva GLB is `unapproved` (no ruling names it) and
`reference`.

## How to ingest

Owner page `https://bars-engine.vercel.app/board/foundry-upload`, or `POST /api/board/foundry-images`
same-origin with the owner cookie: multipart `evidence` (the file), `researchId`, `title`, `source`,
`classification`, `role`, `approval`, `baseline` (`true`/`false`), `derivedFrom`, `expectedOriginalSha`.
One file per request, 4 MiB at most, so expand the ZIP and offer each entry. `GET
/api/board/foundry-images?sha=<sha>` returns the exact stored bytes to the owner.

Order: vesper.glb; then the Sylva four-view sheet; then its four crops as details of that overview; then
the green master and the Vesper turnaround as overviews; then the three anchors; then the Sylva GLB.

## Self-validation gates — stop at the first one that fails

**Gate 1, the code proves itself.** `npx vitest run src/lib/board/__tests__/foundry-images.test.ts
src/app/api/mcp/__tests__/route.test.ts src/lib/mcp-oauth/__tests__/oauth.test.ts` and
`npx tsc --noEmit`. Both must exit 0. Never weaken a test to pass it; if an expectation is wrong, say
which and why in the report. Proof: the command, its exit code and its summary lines.

**Gate 2, the bytes prove themselves.** Before any upload, `shasum -a 256` and the byte count of every
file must equal the tables above; a mismatch stops that file. After each upload, the receipt's
`original.sha` must equal the table, and `list_research_references` for that research must show it with
the right approval, role and baseline. Keep every receipt JSON and its `referenceId`.

**Gate 3, retrieval proves itself from a second environment.** Give a session holding only
`council:read` this sentence and nothing else: "Find the character foundry research on Vesper's rigged
model and Sylva's approved green robe, look at one original picture, and open the model." It must
report the record ID, cite one observation from a picture, and name the joints, triangles and clips it
read from the resource. Then take the bytes it received, hash them, and match the receipt. Proof: the
transcript and the computed hash.

**Gate 4, the pass seals itself.** `python3 council/tools/convene.py …`, `cast.py`, `pass_check.py
--seal`, `voice_lint.py` on `6FACE_PASS1_2026-11-30.md`; commit on a branch, open one pull request,
and wait for CI. Revise the board record as a **new docId** carrying each receipt and reference ID.

## Constraints

Do not regenerate, re-export, crop or substitute a specimen; a hash mismatch means the file is wrong,
not that the hash should move. Do not mark the Sylva GLB approved. Do not publish a public URL, widen an
OAuth grant, or add a second store or registry. Do not touch production gameplay: nothing outside the
foundry bridge, the MCP route's foundry tools, the tests, `docs/` and `.specify/specs/`. No credentials
in a record.

## Report, and the stop condition

Report what changed, each gate's proof, the receipts and reference IDs, and what you could not check.
End with one recommended next move and no question in the reply: a question for Wendell goes on the
Council Board as a row. End each major decision with `tier: Winged|Footed|Counselled|Convened; <decision>;
basis <row|pass|none>`. If you change anything he sees on the upload page, review it with the impeccable
skill. Hand off before 250k context.

Stop when a gate fails and report where. Do not call this done until Gate 3's hash matches and the board
record carries every receipt.
