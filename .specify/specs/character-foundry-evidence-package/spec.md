# Character Foundry Evidence Package

Extends `foundry-publication-bridge` (the private Foundry bridge) so the Character Foundry's evidence — the
original concept images and the original GLB models — travels through the one Council picture store and the
one research record it belongs to. No second registry, no second picture store, no production gameplay change.

## Why now

Seven canonical Council records describe specimens whose hashes exist but whose bytes were never retrievable:
`character-foundry-specimen-manifest-2026-11-30`, `sylva-second-forging-character-fixture`,
`character-foundry-attune-appearance-v0-1`, `character-foundry-refine-embodiment-v0-1`,
`living-sculpture-manufacturing-profile-v0-1`, `shared-character-3d-manufacturing-contract-v0-1` and
`unpacking-ontology-generated-logic-reservations-v0-1`. The bridge could carry an image and nothing else, so a
receiving environment could read a study and look at a picture but could not obtain the rigged GLB it is meant to
manufacture from, and could not tell an approved specimen from a candidate one.

## Requirements

- FR-001 Ingest one evidence package (PNG/JPEG/GIF/WebP and binary glTF `.glb`) through the existing private
  Foundry bridge and its owner page. The picture store, the `refs/` namespace, `sessionWrite`, the board records
  and the MCP OAuth scopes stay the only ones.
- FR-002 Verify each file's SHA-256 against the package manifest before anything is written, and store the
  original bytes under their own content hash. A mismatch refuses the file and writes nothing.
- FR-003 Publish an image as before (WebP when it exceeds the 3 MiB picture bound). Never re-encode a model: its
  published bytes are its original bytes, and its own structure (meshes, skinned meshes, joints, triangles,
  materials, clips) is read from the file and recorded, not taken from a chat's summary.
- FR-004 Record the approval status (`approved`, `candidate`, `unapproved`) the uploader gives a file, defaulting
  to `unapproved`; the store never invents an approval. Record a baseline mark for the immutable pre-refinement
  specimen, and require a refinement to name that baseline's SHA-256 and publish different bytes.
- FR-005 Link every reference to an existing research record; the research record stays authoritative for its own
  status. A baseline is never replaced: a second reference is a new row beside it.
- FR-006 Let a receiving environment discover the study by ordinary language, list its references with hashes,
  approval and role, read an original image as image content, and read an original GLB as an embedded resource
  holding the exact bytes.
- FR-007 Change no production gameplay: the bridge writes board records and the private store only, and no
  character, model, animation, reward or runtime path reads it.
- FR-008 Keep a model out of the picture path: `read_picture` names the model tool instead of answering an image
  block, and a model reference is not listed as a study in research search.

## Out of scope

- Manufacturing, retargeting, animation repair, rendering or validation of any model.
- Publishing anything to a public URL. The store stays private and owner-gated.
- Approving a specimen. Approval comes from Wendell; this transfer only preserves what he already ruled.
- The 2D sprite composer extension, which the user assigned to Freemilk.
