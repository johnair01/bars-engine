# Tasks: Feedback cards

Follow in order. See `spec.md` and `plan.md`. Nothing below is done.

## Phase 1: Pure rules

- [ ] T1 `src/lib/feedback-cards/schema.ts`: strict Zod types for the contracts in `spec.md`
- [ ] T2 `lint.ts` and tests (every refusal, override with reason)
- [ ] T3 `player-view.ts` and a leak test
- [ ] T4 `aggregate.ts` and tests for every status and next-action row and boundary
- Verify: `npx vitest run src/lib/feedback-cards`

## Phase 2: Persistence

- [ ] T5 Add `FeedbackCard`, `FeedbackLink`, `FeedbackResponse`, `FeedbackReview` to `prisma/schema.prisma`
- [ ] T6 On the local database (`scripts/local/dev.sh`): `npx prisma migrate dev --name add_feedback_cards`, then check `migrate deploy` of this one migration on a baselined database; commit `prisma/migrations/` with the schema; `npm run db:record-schema-hash`
- [ ] T7 A person reads `migration.sql` and confirms it is additive
- [ ] T8 `links.ts` and `store.ts`, with tests for hash-only storage, expiry, cap, revoke, rate limit
- Verify: `npm run db:sync && npm run check`, local database only

## Phase 3: Author tools

- [ ] T9 `feedback_card_publish`, `_read`, `_close` in `src/lib/mcp/feedback-card-tools.ts`, with auth tests
- [ ] T10 Publish stores the subject at a content-named `/live` path and refuses to rewrite one

## Phase 4: Player surface

- [ ] T11 `POST /api/card/[token]/responses` with tests for each status code
- [ ] T12 `/card/[token]` page and form; read `UI_COVENANT.md` first
- [ ] T13 Page headers and iframe `referrerpolicy`
- [ ] T14 No feedback widget on a card embed
- [ ] T15 Import-boundary test
- [ ] T16 `python3 scripts/copy-scan.py --strict`; second reader on the player copy
- [ ] T17 Signed-out Playwright run at 390px: load, tap, send, closed link

## Phase 5: Review and results

- [ ] T18 `POST /api/card-review`, owner only, with snapshot staleness test
- [ ] T19 Retention: delete response rows 90 days after close

## Phase 6: Verification quest

- [ ] T20 `scripts/seed-cert-feedback-cards.ts`: Twine story and quest `cert-feedback-cards-v1`, idempotent, steps from `spec.md`
- [ ] T21 `npm run seed:cert:feedback-cards` script in `package.json`
- [ ] T22 `scripts/local/check.sh --build`; name the command and result in the pull request

## Phase 7: Pilot

- [ ] T23 Run the pilot in `plan.md` on one real round
- [ ] T24 Write the result to `records`, then revise thresholds and vocabulary in `spec.md`
