# Tasks

T001 audit and T002 host contract are done: the live server advertises `skills` only, has no event, outbox or webhook
code, and the SEP-3415 / OpenAI guide rules are recorded in `spec.md`.

## Done and on the branch

- [x] **T004 Methods** — `events/list`, `events/subscribe`, `events/unsubscribe`, `events/subscriptions` in
      `src/lib/mcp-events/methods.ts`; a read-only grant cannot subscribe.
- [x] **T005 Storage** — the migration and `store.ts`: two tables in the existing database, unique per subscription
      and event, parameterized SQL, secrets never returned.
- [x] **T006 Delivery** — `deliver.ts`: Standard Webhooks signature per attempt, 256 KiB cap, no redirects, address
      checks at delivery, backoff 30 s to 1 h over six attempts, 410 revokes, 413 fails.
- [x] **T007 Emit** — `emit.ts` and `pushTicket`: `council.ticket.ready` announced where a ticket is born, id derived
      from the ticket, no brief in the payload.
- [x] **T008 Fixture** — `POST /api/work/tickets {"fixture": true}` creates a claimable-by-nobody ticket in
      `mcp-events-fixture`, publishes its event and returns the receipt.
- [x] **T009 Checks** — 25 tests in `src/lib/mcp-events`, the include-registration guard, `check:registry`, and
      `tsc --noEmit` clean for every touched file.

## Written and checked, carried as a patch

- [~] **T003 Advertise and dispatch** — the edit exists and is checked in the worktree, but `src/app/api/mcp/route.ts`
      is 84 KB and this integration cannot carry that file. It ships as `mcp-route-hook.patch` with `ROUTE_HOOK.md`;
      the patch applies cleanly to `origin/main` and reproduces the checked edit. Until it lands, the live endpoint
      advertises `skills` alone.

## Open, with the reason

- [ ] **T011 Prisma model** for the two tables, so `migrate dev` stops reporting drift.
- [ ] **T012 Apply the migration** — needs the deployment's direct database URL.
- [ ] **T013 Deploy and verify the shape** — `server/discover` carries the extension, `events/list` answers, a bad
      callback is refused.
- [ ] **T014 The live ChatGPT subscription** — needs the owner's ChatGPT account.
- [ ] **T015 Fire the fixture and read the receipt.**
- [ ] **T016 Duplicate and revoke.**
- [ ] **T017 The Archivist, announced rather than verified** — the 2026-11-14 undertaking closed `done` with the wrong
      record selected. Any completion event carries the receipt id; verification stays a separate, human-ruled step.

## Deliberately not in this ticket

`council.ticket.done`, `council.ticket.verification`, endorsement and research events; a consumer that acts on the
event; any autonomous write, spend or agent wake-up.
