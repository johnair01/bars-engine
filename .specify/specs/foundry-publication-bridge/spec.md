# Foundry Publication Bridge

## Requirements

- FR-001 Publish authorized image files through the Council Gateway or a private owner upload page.
- FR-002 Preserve originals and verify both hashes against stored bytes. Enforce the existing 3 MiB limit on published images.
- FR-003 Attach visual evidence to stable research IDs with source, classification, role, related images, strands, milestones and decisions. The research record stays authoritative for its own status.
- FR-004 List and search existing Council research records by ordinary language. Return IDs for subsequent reads and return image content through MCP.
- FR-005 Require a fresh session to discover Sit / Stand, inspect both original images, explain intent, distinguish requirements from hypotheses and propose an isolated playable proof before bulk preservation.
- FR-006 Carry files larger than one request (the 16 MB evidence zip, GLB models) through the same store. A shell deposits chunks of at most 4 MiB to `/api/board/foundry-files` and finalizes one `foundry-file` record that names the research ID, lists the chunks in order and holds the whole-file SHA-256, which is verified before the record is written. A shell fetches it back chunk by chunk and verifies the same hash. Files stay private (the refs namespace), limited to 32 MiB, and `scripts/foundry_file.py` is the shell client. Published pictures and GLBs below 3 MiB keep using `put_picture`. (Owner ruling fbi-owner-1, answer a, 2026-12-01.)
- FR-007 Carry a GLB beside an image through the same store and record: a model is preserved whole, never re-encoded, and
  its own structure is recorded from the file. See `.specify/specs/character-foundry-evidence-package/`.
- FR-008 Record the approval status a specimen's ruling gave it and a baseline mark for the immutable pre-refinement
  specimen; a refinement names the baseline it refines and publishes different bytes.
- FR-009 Answer an original GLB to a receiving environment as an embedded resource, so a session can manufacture from the
  original instead of opening a link it cannot authenticate.
