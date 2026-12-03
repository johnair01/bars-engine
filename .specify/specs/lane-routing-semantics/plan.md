# Plan: Lane routing semantics

## Constitution check

- No new service, queue, agent, dashboard or database table; no migration.
- Existing callers keep their behaviour (FR-1); the only intended changes for them are the fenced fallback and the
  review/audit title words.
- Nothing deployed; the Worlding ticket's assignment is not touched.

## Approach

Pure routing stays in `lanes.ts`: `checkRouteRequest` validates, `routeLane` gains a `mode` argument, and
`storedRoute`/`kindOf` read the record back. `queue.ts` writes `basis.route` on push, rewrites it on steer, and checks the
kind bar in `steerTicket` and `setLaneDry`. The two entry points (the tickets route and `post_ticket`) validate first and
return 400 or an MCP error.

## Files touched

- `src/lib/work/lanes.ts`: kinds, lane modes, route reasons, `checkRouteRequest`, required branch of `routeLane`,
  review/audit title words.
- `src/lib/work/queue.ts`: `pushTicket` records the route and fences the fallback; `steerTicket` and `setLaneDry`
  honour the kind bar; `RouteRequestError`, `routeOf`.
- `src/lib/work/ticket.ts`: `TicketDraft.laneMode`, `TicketDraft.kind`.
- `src/lib/work/chat-ticket.ts`, `src/app/api/work/tickets/route.ts`, `src/app/api/mcp/route.ts`,
  `src/app/api/work/[id]/steer/route.ts`, `src/app/api/work/[id]/[move]/route.ts`.
- Tests: `src/lib/work/__tests__/lane-routing.test.ts` (new), `queue.test.ts` (four stale expectations corrected),
  `src/app/api/work/tickets/__tests__/route.test.ts`, `vitest.config.ts` (registration).

## Order

1. Audit and spec (this folder). 2. Pure routing and validation. 3. Queue writes and the kind bar. 4. Entry points and
replies. 5. Tests. 6. Local check, draft pull request, board row.

## What Wendell does, and when

Reads board row `lane-routing-semantics-1` and flips it if the semantics are wrong. The pull request ships with the
daily batch once it is marked `ship-next`.
