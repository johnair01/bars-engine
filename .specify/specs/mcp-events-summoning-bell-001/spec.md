# Summoning Bell 001 — native MCP Events delivery

Council ticket `cmx6hhxe001lpi0pd1o5mmhli` ("Summoning Bell 001 — MCP Events capability audit and isolated ChatGPT
…"), lane `claude`, state `ready`, basis a chat ruling. Research contract `foundry-events-compatibility-001`.
Record: `lantern-harbor-mcp-events` (collection `records`), "The Summoning Bell", 2026-12-02.

Extends the Council Gateway (`.specify/specs/council-gateway/`, `docs/CHATGPT_COUNCIL_GATEWAY.md`) and the Foundry
last mile (`.specify/specs/foundry-chatgpt-last-mile/`); it inherits their rule that there is one store, one queue and
one auth path. No second database, no second scheduler, no new service or credential.

## The problem

The Archivist worker claims and completes undertakings in the Calrunian lane, but ChatGPT only learns that a ticket
finished when a person asks it to look. On 2026-12-03 ticket `cmx7vdqxm01v9i0pdypxzqn73` ("Foundry operation:
archivist-001") was claimed by `box: foundry archivist`, ran 37 model calls, wrote a receipt with commit
`6a2619ec…`, and moved itself to `done` — with no notification to any receiving agent. The same receipt shows why
completion is not success: it *selected* `2026-11-14-clothing-bones-1_2026-11-14-player` while its own top-ranked
candidate was `foundry-inheritance-001-sit-stand` (4.6056 against 3.1987). The undertaking completed; the answer was
wrong. An event that says "done" must therefore announce a state, never a verdict.

## What the protocol allows (audited 2026-12-03)

- The extension identifier is `io.modelcontextprotocol/events`. Methods: `events/list`, `events/subscribe`,
  `events/unsubscribe`.
- SEP-3415 negotiates the extension in `server/discover` under `capabilities.extensions[...]`; OpenAI's guide also
  shows a top-level `events` capability for `initialize`. This server advertises the namespaced entry, which is what
  the final SEP requires and what a `2026-07-28` client reads; the older `initialize` answer carries the same
  `capabilities` object, so both eras see it.
- ChatGPT supports the extension in Work chats on web, Work chats in the desktop app with Cloud selected, and dots.
  It supports **webhook delivery only**: no poll, no stream, and no `gap`/`terminated` control envelopes.
- `events/subscribe` carries `name`, `arguments`, `delivery: {mode, url, secret}` and `cursor`; the secret is
  `whsec_` plus 24–64 base64 bytes supplied by the client.
- Delivery: HTTPS POST, one event per request, at most 256 KiB, headers `webhook-id` (equal to the body's
  `eventId`), `webhook-timestamp`, `webhook-signature` (Standard Webhooks `v1,<base64 hmac>`), and
  `X-MCP-Subscription-Id`. Retry transient failures with bounded exponential backoff; never retry `410` or `413`;
  never follow redirects; validate the destination address at delivery time.
- A callback is verified at subscribe time with a fresh single-use challenge, a 2xx, and a compared echo.
- Existing state: `server/discover` answers version 1.11.0 with `capabilities.extensions` carrying `skills` only;
  there is no event, outbox or webhook code anywhere in the repo; the transport is hand-rolled JSON-RPC (no
  `@modelcontextprotocol/sdk`).

## Requirements

- **FR-001** `server/discover` and `initialize` advertise `io.modelcontextprotocol/events` with `delivery: ['webhook']`.
- **FR-002** `events/list` names every event this server publishes, with `delivery`, `inputSchema` and `payloadSchema`.
- **FR-003** `events/subscribe` refuses an unknown event, a non-webhook mode, a non-https or credentialled callback,
  a private or link-local address, and a secret outside 24–64 bytes — each with a sentence naming the fault.
- **FR-004** A subscription is verified before it is stored: one signed POST with a challenge, a 2xx, and the
  challenge echoed in the body or the `x-mcp-challenge` header. A failure answers `CallbackEndpointError`.
- **FR-005** A stored subscription is scoped to the calling principal, kept in the existing database, and removable
  with `events/unsubscribe`.
- **FR-006** One event is published today: `council.ticket.ready`, carrying the ticket id, lane and state, and naming
  `list_tickets`/`read_rows` as the way to read it. It carries no brief and no verdict.
- **FR-007** A ticket's event id is derived from its id, and the outbox is unique per (subscription, event id), so a
  duplicate delivery cannot make a receiver act twice.
- **FR-008** Delivery is signed per attempt, capped at 256 KiB, never follows a redirect, refuses a private
  destination at delivery time, and retries 5xx/408/429 up to six attempts with exponential backoff.
- **FR-009** `410` revokes the subscription; `413` and other 4xx fail without retry.
- **FR-010** Retries ride the existing hourly tick. No scheduler, table or queue is added beyond the two events
  tables in the existing database.
- **FR-011** An isolated fixture publishes a real `work_tickets` row in a lane no claim endpoint accepts
  (`mcp-events-fixture`), so firing it dispatches no work, wakes no worker, and still gives ChatGPT a ticket that
  `list_tickets` can read.
- **FR-012** No production gameplay change, no autonomous write, no spending, no recursive agent wake-up.

## Acceptance

1. `events/list` answers `council.ticket.ready`; a `poll` or `stream` subscription is refused.
2. A local receiver at an https-shaped URL receives one signed POST whose signature verifies, whose `webhook-id`
   equals the body's `eventId`, and whose `X-MCP-Subscription-Id` names the subscription. (Proven locally in
   `src/lib/mcp-events/__tests__/deliver.test.ts`; a live ChatGPT subscription needs the deployment and the owner's
   Work chat.)
3. `POST /api/work/tickets {"fixture": true}` returns the ticket and a delivery receipt; `list_tickets` then shows
   the fixture ticket.
4. A second trigger of the same ticket does not enqueue a second delivery.
5. Revoking the subscription stops delivery; a `410` revokes it from the receiver's side.

## What is not claimed

- That ChatGPT accepts this exact negotiation shape today. OpenAI's published examples and SEP-3415 differ on the
  capability location, the result envelope and the `CallbackEndpointError` code; this server follows the SEP and
  reports both codes in the error data. Only a live subscription proves which shape the host uses.
- That the verification envelope matches OpenAI's receiver. The challenge echo field is not documented; the server
  accepts a body echo or the header echo and records the reason when it refuses.
- That the delivery arrived in ChatGPT's conversation, or that ChatGPT then *reads* the ticket without a prompt.
  Neither can be shown from a cloud worktree with no deployment and no ChatGPT account.
