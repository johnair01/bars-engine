# Tasks: Book Foundry 001

- [x] P0 audit (plan.md)
- [x] Edition record on Extract Text, metadata kept (FR-001, FR-002)
- [x] `book_manifest`, `book_read` on /api/mcp (FR-003 to FR-007)
- [x] Tests: src/lib/book-foundry/__tests__/edition.test.ts, src/app/api/mcp/__tests__/book-read.test.ts
- [x] Local proof on the verified published PDF (SHA-256 13f1331c…): 385 pages, 726,047 chars, 19 reads to the tail,
      joined text hash = manifest hash (receipt in the pull request)
- [ ] Production: Wendell uploads the verified PDF in Admin Books and presses Extract Text after this ships; the manifest
      then proves the edition. Blocked on the public-Blob question (board row).
- [ ] P2 `book_extract_plan` dry run on Appendix B (plan.md), then Skilled Helper portability on one small section.

## Next brief (if picked up by another session)

Build `book_extract_plan` as a read-only MCP tool over `book_read` windows: Appendix B of the published edition only,
deterministic parse (scripts/books/parse_appendix_b.py shows the shapes), candidates per plan.md, compared against
`src/lib/book-quests/mtgoa-appendix-b.json` and the legacy 133 drafts without changing either. No model calls.
