# Foundry ChatGPT artifact last mile

Priority 0, user ruling 2026-12-01: "This is a recurring blocker to be fixed". Board ticket
`cmx4q1b22012qi0pdxp8b4jfc`; record `foundry-chatgpt-artifact-last-mile-001`. Extends
`foundry-publication-bridge` (FR-001 to FR-009) and inherits `foundry-binary-inheritance-contract-v0-1`,
`character-foundry-evidence-package-2026-11-30` and `calrunian-book-family-approved-references-v0-1`. No
second store, no public link, no credential in a record.

## The blocker

A generated original is a *file reference* in a ChatGPT conversation. The installed connector had no
supported binding from that reference to a tool argument, so the bytes could not reach the Council store,
and the picture only travelled by hand: the user downloaded it and re-uploaded it. That is the last mile.

## Requirements

- FR-001 A newly generated ChatGPT image reaches the private reference store from the conversation that
  made it, with no manual user download or re-upload.
- FR-002 The server computes the SHA-256, size and media type over the bytes it received and refuses a
  mismatch with the expected hash before anything is stored.
- FR-003 The original bytes are immutable and content-addressed in the existing refs namespace; a later
  copy is a second reference, never a replacement.
- FR-004 A receiving environment discovers the record by ordinary language alone: `search_research`, then
  `read_rows`, then `list_research_references` for the reference IDs, hashes and approval.
- FR-005 It retrieves the actual picture as image content (`read_picture`, namespace private-reference)
  and, for a model, the original GLB as an embedded resource (`read_research_model`).
- FR-006 Both sides report the same original SHA-256: the publishing environment's receipt and the
  receiving environment's hash of what it got back.
- FR-007 The fallback may not be manual. If the client platform has no file-to-argument binding, the
  authenticated path is either an authorized provider file (`openai/fileParams`, the declared `file`
  field) or the owner's page for a file the owner holds, or a shell's chunks through
  `/api/board/foundry-files`. The record names which one was used.
- FR-008 Negative and repeat: an unauthorized read fails, a mismatched hash stores nothing, a retried
  upload returns the same reference ID, and a duplicate byte set returns `duplicate: true`.
- FR-009 No production gameplay changes, no public URL, no OAuth grant widened.

## Acceptance fixtures — the three approved Calrunian book boards

Approval scope is artistic direction only (`calrunian-book-family-approved-references-v0-1`). Expected
originals, each small enough for one request and for a 3 MiB read:

| Board | Record | Drive ID | Bytes | SHA-256 | Generation |
| --- | --- | --- | ---: | --- | --- |
| 2A Keeper's Record Book | records/calrunian-book-2a-keeper-record-book | 1DRApVzeEtANqqmPaMgqsr7XOx50vXcLq | 2,397,965 | be55383f52d19a8547d4bab8accdaaa1e4a9f4ae54f7bdb09fcc8cb35c375176 | 97287535-c2f6-491b-bb90-793d2584302e |
| 2B Wanderer's Journal | records/calrunian-book-2b-wanderer-journal | 1EYD21Js8zHEQtF-6OjX1lOZugx0LgFIT | 2,481,761 | 501dca13967a04e55a9222fc180dc92d135866cdb5dc418640c2b76da45de872 | bb091509-57cf-4dd9-a1bf-b4f8838d479b |
| 2C Cultivation Codex | records/calrunian-book-2c-cultivation-codex | 1sgSEs1N2Xai8eL62KMWku0KZjRv35JD3 | 2,548,502 | ac8e7892a72f3622206765729bcce1fcce250fcfd76821adc29f89e485089fe3 | 7882658e-24c9-419b-8552-4ec771015ba9 |

They are the fixtures, not the proof: three files that already exist cannot show a *repeatable* last
mile. The proof is one new image generated in a normal conversation, published, discovered and read back.

## Out of scope

Manufacturing, Tripo, rendering, gameplay, production promotion outside the shipping procedure, any new
service or credential, and any claim that a transport works before a receipt shows it.
