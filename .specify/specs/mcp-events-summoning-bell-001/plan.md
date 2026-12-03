# Implementation plan

## Shape

One endpoint, one auth, one database. The events methods are answered on `/api/mcp` beside the tools, because a
client subscribes where it read the catalog; the outbox is two tables in bars-engine's Postgres; retries ride the
hourly tick that already exists.

```
ChatGPT  ──server/discover (extensions.events)──▶  /api/mcp
         ──events/list──────────────────────────▶  EVENT_CATALOG
         ──events/subscribe (webhook,url,secret)─▶  verify callback → mcp_event_subscriptions
                                                              │
work_tickets create (state ready) ── emitTicketReady ─────────┴──▶ mcp_event_deliveries
                                                                     │ inline attempt, then the hourly tick
                                                                     ▼
                                                          signed POST to callback
```

## Files

| File | Why |
| --- | --- |
| `src/lib/mcp-events/policy.ts` | Pure rules: catalog, URL/secret/mode refusals, size cap, backoff. |
| `src/lib/mcp-events/sign.ts` | Standard Webhooks sign and verify. |
| `src/lib/mcp-events/store.ts` | The two tables, parameterized SQL. |
| `src/lib/mcp-events/deliver.ts` | One attempt, the retry engine, callback verification. |
| `src/lib/mcp-events/methods.ts` | `events/list`, `events/subscribe`, `events/unsubscribe`, `events/subscriptions`. |
| `src/lib/mcp-events/emit.ts` | The ticket-ready payload and event id; one emit path. |
| `src/lib/work/queue.ts` | Announce a ready ticket at the one place every ticket is created; `pushFixtureTicket`. |
| `src/lib/work/tick.ts` | Run due deliveries on the existing tick. |
| `src/lib/work/lanes.ts` | Unchanged: the fixture lane is deliberately not in `LANES`, which is what isolates it. |
| `src/app/api/mcp/route.ts` | Advertise the extension; dispatch `events/*` before the tools switch. |
| `src/app/api/work/tickets/route.ts` | `{"fixture": true}` publishes the isolated fixture and returns its receipt. |
| `prisma/migrations/20261203190000_mcp_events/migration.sql` | The two tables and their indexes. |
| `vitest.config.ts` | Register the four new suites (the include allowlist is hand-kept). |

## Decisions

1. **Webhook only, refused loudly.** ChatGPT cannot receive a poll or a stream, and it does not understand `gap` or
   `terminated`. A subscription by any other mode is refused at the door with the reason, rather than stored and left
   to time out. That is the whole point of the ticket: the failure has to be visible where it happens.
2. **No Prisma model in this change; plain SQL over the same database.** The schema file is edited through the same
   review as everything else, and adding a model means regenerating the client and a reviewed migration. The two
   tables ship as reviewed SQL, and `store.ts` reads them with parameterized queries. The cost is real and named:
   `prisma migrate dev` will see drift against `schema.prisma`, so the model has to land in a follow-up before the
   next `migrate dev`. This is a debt, not a preference (tasks T011).
3. **Emit where a ticket is born, not everywhere it moves.** `pushTicket` is the only place a ticket is created, so
   the event is announced there. A ticket that lapses and returns to `ready` is not announced again: the id is
   derived from the ticket, so a second announcement would be the same event, and the receiver would be woken twice
   for one piece of work. A future `council.ticket.done` event is a separate id per transition.
4. **One inline attempt, the rest on the tick.** Emitting awaits at most one delivery round with a 4 s budget, so a
   fixture proves itself in the same response; anything that fails stays in the outbox with a `next_attempt_at` and
   the existing hourly tick retries it. No new scheduler, no `waitUntil`, no background worker.
5. **The fixture is a real ticket in a lane nobody can claim.** `mcp-events-fixture` is not in `LANES`, so
   `/api/work/claim` answers 400 for it and no worker ever sees it. It is still a `work_tickets` row, which is what
   lets ChatGPT prove the second half of the loop with `list_tickets` rather than a fabricated payload.
6. **The secret is the client's.** ChatGPT supplies `whsec_…`; the server stores it to sign with and never returns
   it. `events/subscriptions` and the receipts return the URL and the state, never the key.
7. **SSRF is checked twice.** At subscribe time for a literal private address, and at delivery time for the resolved
   addresses, because DNS can change between the two. Redirects are never followed, so a public host cannot bounce
   the request into the private network.

## Checks

- `npx vitest run src/lib/mcp-events` — 25 tests: the signature vector (computed outside the repo), every refusal,
  the signed delivery against a local receiver, redirect and 410/413 handling, the retry ceiling, the callback echo.
- `npm run check:registry` — green; the route edits keep every exported line where it was, so the registry does not move.
- `npx tsc --noEmit` — no error in any touched file (the repo's baseline errors are in other trees).
- Existing suites that cover the touched files: `src/lib/work/__tests__/queue.test.ts` fails 4 routing assertions on
  untouched `origin/main` too; `tick`, `tickets` route and the MCP suites pass.

## What this plan does not do

It does not deploy, does not run the migration, and does not open the ChatGPT subscription. Those are T007 and T008,
and each needs a thing this worktree does not have.
