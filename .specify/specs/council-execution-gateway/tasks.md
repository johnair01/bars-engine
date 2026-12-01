# Tasks: Council Execution Gateway

## Before the build

- [ ] T001 [claude] FR-004 Run the falsification call on current `routeLane` (spec "How we will know it failed") and paste the output here.
- [ ] T002 [claude] Confirm #1147 state with `gh api repos/johnair01/bars-engine/pulls/1147`. If unmerged, build T003 to T006 on a branch off main and rebase T007 on #1147.

## Build

- [ ] T003 [claude] FR-001, FR-002, FR-003 `lane-capabilities.ts`: table and `deriveAvailability`.
- [ ] T004 [claude] FR-004 `dispatchTicket`, pure; tests for queued, awaiting-human, blocked, experimental never queued, stale heartbeat.
- [ ] T005 [claude] FR-005 `buildPacket` with allow-listed fields; test that no token or secret field appears.
- [ ] T006 [claude] FR-006, FR-008 `basis.gateway` written at ticket push; test that the gateway never writes `running`, and held or claimed tickets get no new decision.
- [ ] T007 [claude] FR-007 `GET /api/work/gateway` and MCP read tool `ticket_route`; auth matches `/api/work/claim`.
- [ ] T008 [claude] FR-009 Run `dispatchTicket` over the live ticket `cmx4xap3z016fi0pdks48qivp` read-only and attach the decision to the pull request.

proof: the route response for cmx4xap3z016fi0pdks48qivp, pasted in the pull request

## Steps only Wendell can take

- [ ] T009 [wendell] FR-002 **Do:** give Freebuff's launch steps, or say "leave not recorded".
  **Where:** a reply to the thread that builds this, or the Council Board row it posts
  **Enter:** the steps in plain words, no keys or tokens
  **Check:** the packet for a Freebuff ticket lists your steps
  **Device:** phone or computer · **Safe to stop after:** yes

## Verify and ship

- [ ] T010 [claude] `npx vitest run src/lib/work` passes; `scripts/local/check.sh --build` green.
- [ ] T011 [claude] Mark ready with `ship-next` after #1147 ships; close the ticket with the pull request link.
- [ ] T012 [claude] Definition of done in spec.md, checked.
