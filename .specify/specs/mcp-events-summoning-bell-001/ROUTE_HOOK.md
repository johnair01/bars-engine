# The two files this channel could not carry

Two files were edited and checked in the worktree this branch was written in, and neither could be sent through the
write path that produced every other commit here: `src/app/api/mcp/route.ts` is 84,755 bytes and
`prisma/schema.prisma` is 234,710. A 15 KB file writes fine; an 84 KB one is refused before the request leaves the
session. Everything else about both changes is done and verified — only the transmission failed.

## 1. `src/app/api/mcp/route.ts` — apply the committed patch

```bash
git apply .specify/specs/mcp-events-summoning-bell-001/mcp-route-hook.patch
```

It applies cleanly to `origin/main` and reproduces the checked edit byte for byte (verified with `git apply --check`
in a clean `origin/main` worktree, then diffing the result). The two lines:

1. **Advertise.** `CAPABILITIES.extensions` gains `'io.modelcontextprotocol/events': { delivery: ['webhook'] }`, so
   `server/discover` and `initialize` name the extension.
2. **Dispatch.** `events/*` is answered by `eventsMethod` from `@/lib/mcp-events/methods`, with the caller's client id
   (`who.clientId` for OAuth, `council-token` for a token sign-in) and whether the grant can write
   (`scopeOf(who) === SCOPE`). The import is dynamic, so the route's load cost does not change.

Checked in the worktree: `npx tsc --noEmit` reports no error in the file, and `npm run check:registry` still matches
(no exported line moves).

## 2. `prisma/schema.prisma` — paste the two models

Append this to the end of the file (it is the whole change; `git apply` of the same text is what was checked):

```prisma

/// The Summoning Bell (spec mcp-events-summoning-bell-001, T011): one row per callback a client subscribes with.
/// The unique (client_id, callback_url) is what makes a second subscribe from the same client an update rather than a
/// second subscription, and `secret` is the client's own Standard Webhooks key, never returned by any read.
/// The tables come from prisma/migrations/20261203190000_mcp_events; src/lib/mcp-events/store.ts is the only writer.
model McpEventSubscription {
  id          String   @id
  clientId    String   @map("client_id")
  eventTypes  String[] @map("event_types")
  callbackUrl String   @map("callback_url")
  secret      String
  filter      Json     @default("{}")
  state       String   @default("active")
  createdAt   DateTime @default(now()) @map("created_at")
  expiresAt   DateTime? @map("expires_at")

  deliveries McpEventDelivery[]

  @@unique([clientId, callbackUrl], map: "mcp_event_subscriptions_client_url_key")
  @@index([state, createdAt], map: "mcp_event_subscriptions_state_idx")
  @@map("mcp_event_subscriptions")
}

/// One row per (subscription, event): the outbox. The unique index is the duplicate guard, so a replayed ticket
/// transition or a retried request cannot enqueue the same event for the same receiver twice.
model McpEventDelivery {
  id             String    @id
  eventId        String    @map("event_id")
  subscriptionId String    @map("subscription_id")
  type           String
  payload        Json
  state          String    @default("pending")
  attempts       Int       @default(0)
  nextAttemptAt  DateTime  @default(now()) @map("next_attempt_at")
  lastStatus     Int?      @map("last_status")
  lastError      String?   @map("last_error")
  createdAt      DateTime  @default(now()) @map("created_at")
  deliveredAt    DateTime? @map("delivered_at")

  subscription McpEventSubscription @relation(fields: [subscriptionId], references: [id], onDelete: Cascade, onUpdate: Cascade)

  @@unique([subscriptionId, eventId], map: "mcp_event_deliveries_subscription_event_key")
  @@index([state, nextAttemptAt], map: "mcp_event_deliveries_due_idx")
  @@map("mcp_event_deliveries")
}
```

The `.prisma_hash` this branch already carries (`461e4961af21fdde39c58a9e43679baf`) is the hash of the schema with
those models in it, so the pair has to land in one commit or `npm run db:sync` fails. The migration on this branch
already says `"event_types" TEXT[]` with no `NOT NULL`, because Prisma cannot declare NOT NULL on a scalar list and
the two statements must agree.

## What was checked before the transmission failed

- `prisma migrate diff --from-schema-datamodel <pre-edit copy> --to-schema-datamodel prisma/schema.prisma --script`
  produces exactly the migration's seven statements (two `CREATE TABLE`, four `CREATE INDEX`, one foreign key), so
  `migrate dev` has nothing left to propose — that is the drift going away.
- `npx prisma validate` and `npm run verify:prisma-schema` pass, and `prisma generate` builds the client.
- `git apply --check --reverse` of the schema change against the edited tree passes, so the block above is the exact
  text that was validated, not a reconstruction.
