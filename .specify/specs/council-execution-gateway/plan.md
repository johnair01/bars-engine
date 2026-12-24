# Plan: Council Execution Gateway

primitives: mechanics: a pure routing decision over existing queue state; ontology: ticket, lane, packet.
footing: none (record answers: v1.1 amendment)
tier: Footed; reuse routeLane, laneState, claimTicket and #1147's wake; basis council-execution-lane-capabilities-v1-1
scout: reuse; held tools `src/lib/work/lanes.ts` `routeLane`, `queue.ts` `laneState`, `/api/work/claim` targeted claim
skills: none from council/skills.yaml (bars-engine spec-workflow used for the folder layout)
skipped: design-ontology, intake_check, better, brief-master, art-direction, concept, six-faces, primitives, scout, asset_callsheet, assets_here - tooling spec for the council's own queue, no game, picture or asset; scout was done by hand (see scout line)

## Constitution check

| Article | Verdict | Why |
|---|---|---|
| 1 Questions go to the board | pass | No question; v1.1 record answers promotion |
| 2 The player comes first | pass | n/a, no player surface |
| 3 Primitives and footing | pass | mechanics line above |
| 4 Ontology invariants | pass | n/a, tooling |
| 5 Cheapest proof first | pass | falsification test is one function call |
| 6 Tool before build | pass | scout line above |
| 7 Something to see | pass | the packet and the route response are the picture |
| 8 Reserved items | pass | none |
| 9 One session, one piece | pass | one build thread, after #1147 |
| 10 Transcend and include | pass | keeps routeLane, claim, Zo exclusion |

## Approach

A new pure module wraps `routeLane` rather than editing it: `routeLane` answers where a ticket queues, the gateway
answers whether that lane starts itself. Capabilities are a static table in code, so a change is a reviewed pull
request and no run-time path can promote a lane. Availability comes from `laneState`. The decision is stored in
`basis.gateway` (existing JSON), so no migration. Alternative weighed and dropped: a DB-backed provider registry;
the Box audit says check Box's registry first and none qualified, so a second registry now would be a duplicate.

## Files touched

| File | Change |
|---|---|
| src/lib/work/lane-capabilities.ts | new: table, `deriveAvailability`, `dispatchTicket`, `buildPacket` |
| src/lib/work/__tests__/lane-capabilities.test.ts | new: the DoD cases |
| src/app/api/work/gateway/route.ts | new: GET decision and packet, read only |
| src/app/api/mcp/route.ts | add read tool `ticket_route` (rebase on #1147) |
| src/lib/work/queue.ts | write `basis.gateway` at push only, behind the same call path #1147 wakes |

## Order

1. Run the falsification call on current `routeLane`; record the output in tasks.
2. Capability table and `dispatchTicket` with tests, no wiring.
3. Packet builder with the redaction test.
4. Gateway route, then the MCP read tool after #1147 merges.
5. Write `basis.gateway` at ticket push; check.sh --build; ship-next.

## What Wendell does, and when

After the build: supply or waive Freebuff launch steps (T008). Nothing blocks the build.
