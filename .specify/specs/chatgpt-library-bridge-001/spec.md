# Spec: ChatGPT Library Bridge 001 — authorized artifact ingress

Status: candidate. Not canon; no promotion follows from this spec.

Priority 0, owner ruling 2026-12-01: "This is a recurring blocker to be fixed". The smallest supported mechanism
for moving an existing ChatGPT library artifact into the private Foundry store, with no manual download, re-upload,
binary transcription or filesystem navigation.

This addresses the Spatial Foundry, Character Foundry and aesthetic inheritance experiments. Freebuff's Artifact
Registration 001B is separately addressing downstream registration; nothing here duplicates it.

## What already exists (bars-engine, source inspected)

| Part | Where | What it does |
| --- | --- | --- |
| Tool and file metadata | `src/app/api/mcp/route.ts` (`publish_research_image`) | declares `_meta: { 'openai/fileParams': ['file'] }`, and the documented `file` object with `file_id`, `download_url`, `mime_type`, `file_name`, `file_id` and `download_url` required |
| Host file validation | `src/lib/board/foundry-attachments.ts` | requires an object, a `file_id` up to 250 characters, HTTPS, an `oaiusercontent.com` host, no credentials or ports, `redirect: 'error'`, 15-second timeout, 4 MiB cap |
| Preservation | `src/lib/board/foundry-images.ts` (`publishFoundryEvidence`) | hashes the original, stores it under its own SHA-256, reads it back, re-encodes only the published copy, writes one reference record with approval, baseline and refinement |
| Owner upload page | `src/app/api/board/foundry-images/route.ts`, `src/app/board/foundry-upload/upload.tsx` | owner-only, same-origin, one file per request, used when the host cannot supply the file |
| Chunked files | `src/lib/board/foundry-files.ts` | 4 MiB chunks, 32 MiB whole, whole-file SHA-256 verified, `foundry-file` records |

So the store, the hash, the private namespace and the receipt are built. What is missing is the *host* half: the file
object never arrives on every call.

## Requirements

- **FR-001** A supported host interaction selects an existing library artifact; the call receives it as a file object, not
  as text.
- **FR-002** The Council publishes it only after explicit authorization by the owner.
- **FR-003** The original bytes are preserved with their own SHA-256 and read back before the reference is written.
- **FR-004** The reference is private; no public URL is minted.
- **FR-005** An independent authorized environment retrieves the same bytes and the same SHA-256.
- **FR-006** A presentation the host cannot fetch is refused with the precise unsupported interface and the route that
  does work, never as if no file had been sent.
- **FR-007** The interaction is usable on an iPhone without clipboard or base64 transport.
- **FR-008** Negative and repeat: a mismatched hash stores nothing, a retry is idempotent, and a duplicate publication
  answers the existing reference.

## Acceptance

An existing eligible artifact is selected through a supported host interaction, explicitly authorized, preserved privately
with its original bytes, and independently retrieved as usable evidence. The owner does not become the transport layer.

Three existing approved PNGs alone are a fixture tranche, not the proof.
