# Tasks

- [x] Extend the private Foundry bridge to carry a GLB beside an image: read its container and structure
  (`src/lib/board/foundry-models.ts`) and keep its published bytes equal to its original bytes
  (`src/lib/board/foundry-images.ts`).
- [x] Store approval and a baseline mark with each reference, and make a refinement name the baseline it refines.
- [x] Take an evidence package at the owner page: a batch of images and GLB models, each with its expected SHA-256
  (`src/app/board/foundry-upload/upload.tsx`, `src/app/api/board/foundry-images/route.ts`).
- [x] Answer an original GLB to a receiving environment as an embedded resource (`read_research_model`), and keep a
  model out of the image read.
- [x] List both reference types for a research record and keep both out of research search
  (`src/lib/board/store.ts`), with the read tool in the `council:read` allowlist.
- [ ] Ingest the Character Foundry Evidence Package at `/board/foundry-upload`: the three positive anchors, the
  accepted Vesper turnaround, the approved Sylva green master and its four-view sheet, the four exported Sylva
  views, and the raw rigged `vesper.glb` as the baseline. Blocked on the bytes: they are not on this device, and
  a photo-library image cannot reach the owner page.
- [ ] Compare each upload's receipt hash with the manifest hash recorded on the board, and record the receipt
  reference IDs on `character-foundry-evidence-package-2026-11-30`.
- [ ] Run the suites on CI or a checkout: `npx vitest run src/lib/board/__tests__/foundry-images.test.ts
  src/app/api/mcp/__tests__/route.test.ts src/lib/mcp-oauth/__tests__/oauth.test.ts`. Not run in this chat.
- [ ] Receive the package with a fresh environment that is given only an ordinary-language query, then record its
  evidence on the board (the Experiment 001B gate).
