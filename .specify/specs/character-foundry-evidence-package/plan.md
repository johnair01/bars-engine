# Implementation plan

Extend the private Foundry bridge in place. Every part below already exists and is reused; nothing is copied
into a second store and nothing about production gameplay changes.

## Where the parts live

- `src/lib/board/foundry-models.ts` (new) reads a binary glTF's own container: magic, version, declared length,
  every chunk boundary, then the JSON chunk. It answers the structure the file declares (meshes, skinned meshes,
  joints, triangles, materials, clip names) so a receipt's numbers are the file's, not a chat's.
- `src/lib/board/foundry-images.ts` becomes the evidence service: it detects a GLB by its magic before it touches
  sharp, keeps a model's published bytes equal to its original bytes, and writes `approval`, `baseline` and
  `derivedFrom` beside the hashes it already wrote. `publishFoundryImage` is renamed
  `publishFoundryEvidence`; the record type is `model-reference` for a model and `visual-reference` for an image.
- `src/app/api/board/foundry-images/route.ts` takes the file as `evidence` (falling back to `image` and `model` for
  the pages that already send them), and serves a model as an attachment with its own filename so a browser saves
  the exact bytes instead of rendering them.
- `src/app/board/foundry-upload/page.tsx` and `upload.tsx` are the owner's ingest door: a batch of images and GLB
  models, each with an approval status, a baseline mark, the reference it refines and its expected SHA-256.
- `src/app/api/mcp/route.ts` adds `read_research_model`, an embedded-resource answer carrying the original GLB,
  and points `read_picture` at it when the reference is a model.
- `src/lib/board/store.ts` lists both reference types for a research record and excludes both from research search.
- `src/lib/mcp-oauth/index.ts` adds the read tool to the `council:read` allowlist.

## Invariants

- Bytes are stored under their own SHA-256 in `refs/` and read back before the association is written; a receipt
  hash is the bytes the store holds.
- A model is never re-encoded and never runs through sharp, so a baseline is the specimen a refinement is measured
  against. A refinement names the baseline's SHA-256 and publishes different bytes.
- A reference is a record with `kind: 'research'`; the study it hangs from keeps its own status.
- Limits stay the same: 4 MiB per original, 3 MiB per published image, one file per request.

## Checking it

- `vitest` suites `src/lib/board/__tests__/foundry-images.test.ts` and
  `src/app/api/mcp/__tests__/route.test.ts` cover a verified original, a mismatched hash, an oversized image, a
  baseline GLB with its structure, a refinement that names it, a refused broken GLB, the owner-gated upload and a
  model answered as a resource.
- The package itself is checked by the owner page: each file carries its expected SHA-256 from the manifest, and
  the receipt is the only place the store's verdict appears.
