# The Summoning Bell: MCP Events on the Council Board

Spec kit: `.specify/specs/mcp-events-summoning-bell-001/`. Council ticket `cmx6hhxe001lpi0pd1o5mmhli`. Research
record: `lantern-harbor-mcp-events` ("The Summoning Bell", 2026-12-02).

The board publishes one event, `council.ticket.ready`, through the MCP events extension
(`io.modelcontextprotocol/events`). A client that supports it — ChatGPT does, in Work chats on web, Work chats in the
desktop app with Cloud selected, and dots — subscribes once with a webhook callback and is told when a ticket is
ready, instead of asking.

Nothing about the work changes. The ticket is still claimed, worked and closed exactly as before; the event is a
notification that the ticket exists.

## What the server answers

`server/discover` (and `initialize`) carries:

```json
{ "capabilities": { "extensions": {
  "io.modelcontextprotocol/events": { "delivery": ["webhook"] } } } }
```

- `events/list` — one event, with `inputSchema` (`{lanes?: string[]}`) and `payloadSchema`.
- `events/subscribe` — `{name, arguments, delivery: {mode: "webhook", url, secret}, cursor}`. The server verifies
  the callback with a challenge before storing anything, and answers `CallbackEndpointError` if it cannot.
- `events/unsubscribe` — by subscription id or callback URL.

Only webhook is accepted. This server opens no stream and answers no poll, and ChatGPT does not read the `gap` or
`terminated` control envelopes, so a subscription by any other mode is refused at the door.

## The payload

```json
{ "eventId": "evt_<sha256 of the ticket id>",
  "type": "council.ticket.ready",
  "createdAt": "2026-12-03T19:00:00.000Z",
  "data": { "ticketId": "cmx…", "lane": "calrunian", "state": "ready" },
  "readWith": ["list_tickets", "read_rows"],
  "fixture": false }
```

Ids only: no brief, no verdict, no result. Read the ticket with `list_tickets`. `eventId` is derived from the ticket
id, and the outbox is unique per (subscription, event id), so a retry or a duplicate delivery cannot be worked twice.

## Delivery

One HTTPS POST per event, at most 256 KiB, with `webhook-id` (the `eventId`), `webhook-timestamp`, `webhook-signature`
(`v1,<base64 HMAC-SHA256>` over `id.timestamp.body`, keyed by the base64 part of the `whsec_` secret), and
`X-MCP-Subscription-Id`.

Attempts: first inline when the ticket is created (4 s budget), then the existing hourly tick retries due rows with
backoff 30 s, 1 m, 2 m, 4 m, 8 m, capped at an hour, six attempts. `410` revokes the subscription, `413` fails it, any
other 4xx fails it, `5xx`/`408`/`429` retry. Redirects are never followed, and the destination is resolved and checked
against private and link-local ranges at delivery time.

## Proving it

```bash
# 1. the tables (needs the deployment's direct database URL; the worktree has none)
npm run db:migrate:deploy

# 2. deploy, then check the negotiation on the live endpoint
curl -sS -X POST https://bars-engine.vercel.app/api/mcp -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"server/discover","params":{"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28"}}}'

# 3. in ChatGPT (Work chat, web or desktop with Cloud): connect the Council connector and subscribe to
#    council.ticket.ready. ChatGPT supplies the callback URL and the whsec_ secret.

# 4. fire the isolated fixture — a real ticket in a lane no worker can claim, so nothing is dispatched
curl -sS -X POST https://bars-engine.vercel.app/api/work/tickets \
  -H "Authorization: Bearer $COUNCIL_MENU_TOKEN" -H 'content-type: application/json' \
  -d '{"fixture": true, "by": "summoning-bell-1"}'

# 5. read it back the way the receiver would
#    MCP tools/call list_tickets, then read_rows/list_tickets for the fixture id in the receipt
# 6. fire it again: one delivery, not two. Unsubscribe, fire again: none.
```

The fixture's lane is `mcp-events-fixture`, which is not in `LANES` (`src/lib/work/lanes.ts`), so `/api/work/claim`
answers 400 for it and no worker is ever woken by it.

## What is not proven yet

The live subscription and the arrival in ChatGPT: this change was written in a cloud worktree with no deployment and
no ChatGPT account. OpenAI's published examples and SEP-3415 differ on where the capability is advertised, on the
result envelope, and on the `CallbackEndpointError` code (`-32015` in the guide, `-32027` in the SEP); the server
follows the SEP and reports both codes in the error data. The callback verification echo field is not documented; the
server accepts a body echo or the `x-mcp-challenge` header echo and records why it refused. Treat all three as things
the first live subscription has to confirm, not as facts this document establishes.
