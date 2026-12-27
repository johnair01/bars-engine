# Spec: Book Foundry 001 — edition-aware Admin Books and MCP reads

game: no
intake: not a game or world brief (library tooling under Admin Books and the board's MCP server)

## The ask

> "I also need to pull quests and campaigns from that book using admin/books. This might also be something useful to
> have in the MCP as well as we will be ingesting and translating books on skilled helping and friendcraft and
> flirtcraft into the game as seeds for quests and adventures and campaigns as well." (Wendell, on the MTGOA
> whole-book strand; ticket cmx6gcyhy01kki0pdt6wbt37p approved with "let's do that".)

**Who it is for:** Wendell as library steward, and any agent (a Claude session, a claude.ai connector, a ChatGPT
gateway) that has to read a whole book before it proposes quests or campaigns from it.
**What they feel now, and what should change:** Admin Books cannot say which edition a stored text came from, and an
agent can see only a book's list and quests. Two different MTGOA records looked alike while neither was the published
edition. An agent should be able to prove the edition and read every page in order, without file access.

## Purpose

Record the edition every extracted text came from, and let an authorized agent read a book's stored text in order,
in bounded windows, with proof of what it covered. Extraction of quests and campaigns (P2) builds on this later.

## User stories

### Know the edition
**As the steward**, I want each extraction to record the source file's SHA-256, page count, text hash and page map, so
I can tell the published edition from an earlier draft.
**Acceptance:** `book_manifest` with `expect_source_sha256` says `sourceMatchesExpected: true` for the verified PDF
(13f1331c…) and false for any other file; a book extracted before this change says `edition.recorded: false`.

### Read the whole book
**As an agent**, I want to read the book from first character to last in windows, so I can work from all of it.
**Acceptance:** reading from offset 0 and following `next` ends with `reachedEndOfBook: true`, coverage 100%, and the
joined windows hash to the manifest's text hash. Pages can be read by number.

## Requirements

- **FR-001** Extract Text in Admin Books stores `metadataJson.edition`: version, sourceSha256, sourceBytes, pageCount,
  textSha256, textChars, pageStarts, extractor, extractedAt. Other metadata keys a steward set are kept; the stale
  table of contents and analysis record are dropped, because their offsets belong to the old text.
- **FR-002** The stored text is the same string as before (the library's own page renderer); the page map is kept only
  when the per-page text rebuilds the whole exactly.
- **FR-003** `book_manifest` (MCP, read only): exact id or slug, edition, live text hash, drift, plan, table of contents,
  Book OS sections. Never returns text.
- **FR-004** `book_read` (MCP, read only): exact id or slug, edition hash required (full or 16+ hex), offset/until or
  pages, at most 40,000 characters per window; returns range, pages, truncated, next, reachedEndOfBook, coverage,
  chunkSha256. Windows are contiguous and never overlap or skip.
- **FR-005** A read of another edition, or of text that changed after its edition was recorded, is refused.
- **FR-006** Reads touch only Book.extractedText and Book.metadataJson: no file path, no source URL, no other table.
- **FR-007** Same gate as the rest of /api/mcp: the council token, or an OAuth grant only an admin can approve.
- **FR-008** Legacy books are read as they are, marked unproven; nothing is migrated, reclassified or rewritten.

## Design decisions

| Decision | Choice | Whose |
|---|---|---|
| Where the edition lives | `Book.metadataJson.edition`, no schema change | council (smallest change; FR-008) |
| Book names in reads | exact id or slug only | council (two MTGOA records share words) |
| Read-only OAuth grants | may call both tools | council (only admins can hold any grant) |
| Production registration of the published PDF | pending, Wendell's step in Admin Books | ticket brief (no production writes from a worker) |

## How we will know it failed

- A reader reaches the end and the joined text does not hash to the manifest's text hash.
- A re-extraction silently changes the text a finished read was based on, and reads keep going.
- An admin re-extracts and loses praxis or fork metadata.

## Out of scope here (P2, design only)

See plan.md, "P2 dry-run contract".
