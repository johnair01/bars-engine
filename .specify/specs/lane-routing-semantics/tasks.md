# Tasks: Lane routing semantics

## Before the build

- [x] Audit lanes.ts, queue.ts, chat-ticket.ts, the MCP schema, the tickets API, steering, dry hand-on and tests.
- [x] Read the deployed tickets (read-only `list_tickets`): Dreamsmith 001 and Image-to-Sculpt 001 are `[claude]` in deepai.

## Steps only Wendell can take

- [ ] Review the semantics on board row `lane-routing-semantics-1`.

## Build

- [x] T1 `checkRouteRequest`, `LaneMode`, explicit `kind`, reasons (lanes.ts).
- [x] T2 Required branch in `routeLane`; no overflow, no lane outside the list.
- [x] T3 `pushTicket` records `basis.route`; the all-dry fallback skips freebuff and zo in a longer order.
- [x] T4 `steerTicket` refuses barred lanes and rewrites the route; `setLaneDry` skips barred lanes.
- [x] T5 API and MCP accept `laneMode` and `kind`, refuse bad values, return `route`.

## Verify and ship

- [x] T6 Deterministic tests: preferred overflow, required full/dry, recovery, explicit design, invalid inputs,
  all lanes dry, existing clients, steering, the Worlding, Dreamsmith regression fixture.
- [ ] T7 `scripts/local/check.sh --build` green; draft pull request; `ship-next` after review.
