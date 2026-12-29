# Plan: Feedback cards

Implements `spec.md`. Cites `records/feedback-cards-wake-001`.

## Approach

One pure library (validate, project, aggregate), four tables, two public surfaces, three MCP tools, one owner route. Build the pure library first: the rules in the spec are testable with no database.

## Files

| File | Holds |
|---|---|
| `src/lib/feedback-cards/schema.ts` | Zod types: `CardDraft`, `PlayerCard`, `FeedbackResponseInput`, `FeedbackAggregate` |
| `src/lib/feedback-cards/lint.ts` | Publish refusals: ids, paths, URLs, vocabulary, lengths, fidelity reference |
| `src/lib/feedback-cards/player-view.ts` | Card row to `PlayerCard`, by allow-list |
| `src/lib/feedback-cards/aggregate.ts` | Status, direction, sliders, chips, snapshot, next action |
| `src/lib/feedback-cards/links.ts` | Token mint and hash, expiry, cap, revoke, rate limit |
| `src/lib/feedback-cards/store.ts` | Prisma reads and writes for the four tables only |
| `src/app/card/[token]/page.tsx` + `CardForm.tsx` | Player page |
| `src/app/api/card/[token]/responses/route.ts` | Public write |
| `src/app/api/card-review/route.ts` | Owner review (`isBoardOwner`) |
| `src/lib/mcp/feedback-card-tools.ts` | `feedback_card_publish`, `_read`, `_close`, registered beside the other tool files |
| `src/app/live/[...path]/route.ts` | One change: no feedback widget for a card embed (`?embed=card`) |

Copy scan: add the player page to the files `scripts/copy-scan.roots` matches if it does not already.

## Data

```prisma
model FeedbackCard {
  id        String    @id @default(cuid())
  revision  String    // sha256 of player-facing content
  content   Json      // subject, prompt, hint, chips, sliders, note, reference
  source    Json      // goal, round, optional ticket and ruling
  coldRead  String
  overrides Json?     // allowed vocabulary hits, with reasons
  createdBy String
  createdAt DateTime  @default(now())
  closedAt  DateTime?
}

model FeedbackLink {
  id        String    @id @default(cuid())
  cardId    String
  tokenHash String    @unique
  label     String
  audience  String    // cold | inside | author-test
  cap       Int
  expiresAt DateTime
  revokedAt DateTime?
  @@index([cardId])
}

model FeedbackResponse {
  id          String   @id @default(cuid())
  cardId      String
  linkId      String
  responderId String
  data        Json     // FeedbackResponseInput
  receivedAt  DateTime @default(now())
  @@unique([linkId, responderId])
  @@index([cardId])
}

model FeedbackReview {
  id          String   @id @default(cuid())
  cardId      String
  reviewer    String   // player id
  snapshot    String
  disposition String   // agree | disagree
  why         String?
  createdAt   DateTime @default(now())
  @@index([cardId, createdAt])
}
```

The rate limit needs a counter that survives serverless instances. At build time, look for an existing table that does this before adding one.

## Order of work

1. Pure library with tests.
2. Migration and store.
3. MCP tools.
4. Public page and route.
5. Owner review route.
6. Verification quest.
7. Pilot, then revise the spec's numbers.

## Local testing

There are no branch previews (`docs/LOCAL_FIRST_TESTING.md`). Build and test on the local database. The `/live` subject store (Blob) and response headers in production need a hosted check, so the build pull request says "needs hosted check".

## Test cases that must exist

- Every row of the status table and the next-action table, including the boundaries (`n` 2/3, agreement 0.70, 0.75, `n` 7/8, one link against two).
- A review goes `stale` after one more response.
- `inside` and `author-test` responses never change `status`.
- `PlayerCard` output for a card with a full `source` holds none of its values.
- Unknown, expired, revoked and full links give the same page and status.
- Lint refuses a cuid, a record slug, a repo path and each vocabulary word.
- Player routes import nothing from `src/lib/board` or `src/lib/work`.
- A slider never touched is stored as `null`.

## Pilot

One real design round, one card, two cold links, at least 8 cold players. The author watches three of them without helping. Record: seconds to send, who asked what the question meant, share of `unsure`, share of sliders used. A second strand waits for this result.

## Risks

| Risk | Handling |
|---|---|
| Link posted widely, junk answers | Cap, expiry, revoke, rate limit; `validated` needs owner review |
| Friends answer as "cold" | Audience is the author's claim; the reviewer sees link labels |
| Hostile note text reaches an agent | Off by default, length capped, marked untrusted, kept out of records |
| Vocabulary list misses a term | Cold read; pilot; extend the list |

## Defaults chosen here

These stand unless the owner changes them, and none blocks the build: owner is the only reviewer; thresholds 3 / 8 / 0.70 / 0.75 / 2 links; the note is off by default; 90-day response retention.
