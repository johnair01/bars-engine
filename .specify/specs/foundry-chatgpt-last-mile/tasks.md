# Tasks

- [x] Audit what is deployed and what this branch adds: `publish_research_image` (declares `openai/fileParams`
  `file`), `/board/foundry-upload` (raw bytes, images and GLB models, approval, baseline), `/api/board/foundry-files`
  (chunks, 32 MiB, #1118), `read_picture` (private-reference), `read_research_model` (embedded resource).
- [x] Keep one store: every door writes `refs/` and one research record; no second registry, no public URL.
- [x] Refuse a hash mismatch, the container check, dedupe on retry (`duplicate: true`) and the owner/session gate.
- [x] Coordinate #1118 (merged): its chunk route, `foundry-file` records and shell client are kept, and
  `findResearch` now keeps `visual-reference`, `model-reference` and `foundry-file` out of research search.
- [ ] Coordinate #1117 (open): it adds a GLB to `put_picture` under the public stills namespace, which is a second
  model path with no approval, no baseline and no private refs. Comment posted; it should be superseded, or land only a
  shared glTF header check.
- [ ] Ingest the three approved book boards as the *fixture* tranche (2A, 2B, 2C; expected hashes in spec.md) — owner
  page, receipt against each expected SHA. Not done; needs the owner's file selection.
- [ ] Prove the last mile with a *newly generated* ChatGPT image: generated in a normal conversation, published through
  the connector's file binding, discovered through `search_research` alone, and read back with the same original
  SHA-256 on both sides. Not done, and not claimable from a chat without a live connector.
- [ ] Record the capability boundary if the connector offers no file binding: the owner page or the chunk route is the
  named fallback, never a manual download and re-upload.
- [ ] Negative and repeat, live: unauthorized read fails, mismatched hash stores nothing, a retried upload answers the
  same reference ID.
- [ ] Publish the cross-environment receipts on the Council Board beside the ticket, and only then close it.
