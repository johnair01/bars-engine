# Plan: Book Foundry 001

## P0 audit (2026-12-02)

- `Book` (prisma/schema.prisma): `sourcePdfUrl`, `extractedText`, `metadataJson`, `status`, `bookOrigin`. No source hash
  anywhere. `BookSection` is the Book OS authoring spine, not source text.
- Upload: `uploadBook` (server action) or the client Blob upload in `BookUploadForm.tsx` → `/api/books/upload`. With a
  Blob token the PDF is stored with `access: 'public'`, so a stored PDF is reachable by anyone holding its URL.
- `extractBookText` (src/actions/books.ts): admin only, fetches the PDF, `pdf-parse-new`, and before this change
  overwrote the whole `metadataJson` (praxis and fork keys lost on re-extract).
- `GET /api/admin/books/[id]` (BOOKS_CONTEXT_API_KEY): optional text prefix up to 500,000 chars, no offset, no hash.
- `/api/mcp`: council token or OAuth (admin-approved; `council` or `council:read`); `list_books`, `book_quests` read
  `Book` and `CustomBar` (`completionEffects.bookId`). Analysis (`book-analyze.ts`) samples at most 15 chunks.
- Review: `/admin/books/[id]/quests` (draft → active → archived). `book-to-thread.ts` uses the old four-move order.

## P1 (this pull request)

- `src/lib/book-foundry/edition.ts`: pure edition record, page map, metadata merge, bounded windows.
- `src/lib/pdf-extract.ts`: the library's own page renderer, wrapped to keep page texts; page map only if exact.
- `src/actions/books.ts`: record the edition on Extract Text; merge metadata.
- `src/lib/mcp/book-read.ts` + `src/app/api/mcp/route.ts`: `book_manifest`, `book_read`.

## P2 dry-run contract (design; not built)

A tool `book_extract_plan` (read only, no model call) and later `book_extract_dry_run` that return candidates and write
nothing. Each candidate:

```json
{
  "candidateId": "sha256(textSha256 | kind | start | end | normalized title)",
  "kind": "quest | campaign | practice | inferred_seed",
  "authored": true,
  "title": "as printed",
  "source": { "edition": "<textSha256>", "start": 0, "end": 0, "pages": { "from": 333, "to": 334 } },
  "sequence": { "component": "appendix-b", "order": 1 },
  "dependsOn": ["candidateId"],
  "timescale": "7 days | one session | 21 days",
  "fields": { "daemon": "", "domain": "", "tasks": [], "capture": "" },
  "moves": { "wakeUp": [], "openUp": [], "cleanUp": [], "growUp": [], "showUp": [] },
  "matches": [{ "customBarId": "", "kind": "exact | near", "reason": "" }]
}
```

Rules: `authored: true` only when the printed text names it (Appendix B's 8 quests and 4 campaigns are the first
fixture); inferred seeds are kept apart and never reach review as authored. IDs depend on the edition, so a rerun on
the same edition yields the same IDs and a new edition yields new ones. Legacy drafts are compared, never changed.
Moves use the five-move order (Wake Up, Open Up, Clean Up, Grow Up, Show Up) of `src/lib/book-quests/translate.ts`.
Approval stays in `/admin/books/[id]/quests`; no auto-approval, no publishing, no paid bulk analysis without his row.
