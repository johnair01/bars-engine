# Spec: Council Execution Gateway (targeted dispatch and lane failover)

game: no
intake: not a game or world brief (work routing for the council's own tickets; no player sees it)
assets: none - no picture or model is made

## The ask

> "Yeah let's add that capability. Because if for whatever reason Claude is blocked we can steer to other lanes."
> (Wendell, 2026-12-01, chat; board ticket cmx4xap3z016fi0pdks48qivp)

**Who it is for:** Wendell, and the coordinator that dispatches tickets for him.
**What they feel now, and what should change:** A ticket sits on a lane that cannot start it, and nobody is told.
Today the ticket queues silently and waits. After this change, every ticket answers one question at dispatch: who
will take it, and does a person have to start them.

## Inherited records (read, not redone)

Store records (read with `read_rows`, collection `records`): `council-execution-gateway-wake-gap-001`, `-002`,
`council-execution-lane-capabilities-v1-1` (binding), `council-execution-box-integration-audit-2026-12-01`.
Specs this one builds on: `.specify/specs/lane-capacity-routing/spec.md` (FR-1 to FR-4 built: `routeLane` in
`src/lib/work/lanes.ts`) and `.specify/specs/council-gateway/` (ChatGPT read gateway; a different feature, same name stem).

## Overlap with bars-engine #1147 (checked 2026-12-01)

#1147 (draft, branch `fix/mcp-chat-ticket-wake-20261201`) touches `src/app/api/mcp/route.ts`, its test and
`public/registry.json`. It calls `wakePickupAfter` after a successful `post_ticket`, so a new ready Claude ticket
wakes the pickup routine. This spec does not redo that. It **depends on #1147 shipping first** and edits no line
of `postTicketTool`; where both change `route.ts`, this build rebases on #1147. #1147 covers wake only. It has no
failover, no packet and no receipt.

## Purpose

Add one pure decision, `dispatchTicket`, over data the queue already holds (ticket lanes, lane lamp and dry state,
deck depth) plus a small lane capability table. It returns one of: queued to an autonomous lane, awaiting a human
with a copy-ready packet, or blocked. It never claims a ticket and never reserves a lease.

## User stories

### A blocked Claude lane hands the ticket to a verified alternative

**As the coordinator**, I want a ticket whose first lane is dry or dark to go to the next lane that is autonomous,
qualified and named on the ticket, so work keeps moving without Wendell steering it by hand.
**Acceptance:** a ticket with lanes `[claude, freebuff, deepai]` and Claude dry returns `awaiting-human` for
Freebuff (not `queued`), and never picks DeepAI while DeepAI is experimental.

### A human-start lane returns a packet, not a silent queue entry

**As Wendell**, I want a ticket that can only run on a lane I start by hand to come with the exact prompt to paste.
**Acceptance:** the result carries a packet with the lane and reason, the ticket id and link, prerequisites, launch
steps or the words "launch steps not recorded", a copy-ready prompt, scope, and closure evidence required. It holds no secret.

## Requirements

- **FR-001 Capability table.** `src/lib/work/lane-capabilities.ts` holds one row per lane in `LANES`: `mode`
  (autonomous | human-assisted | hybrid | unknown), `maturity` (experimental | qualified), `launch` (adapter name or
  null), `manual` (launch steps text or null), `lastVerifiedLaunch` (ISO date or null). No secrets, no tokens.
- **FR-002 Initial rows, from the v1.1 record only.** claude: autonomous, qualified, launch `scheduled-pickup`
  (direct launch is not used; it returned 403 historically). freebuff: human-assisted, qualified, manual steps
  `null` until Wendell supplies them. deepai: unknown, experimental. calrunian: unknown, experimental (the Box
  worker's qualification is unverified). zo: excluded from dispatch, as `routeLane` already excludes it.
- **FR-003 Availability is derived, never stored.** `healthy | degraded | blocked | unknown` from the existing
  `laneState` (lamp, last claim, dry flag). A lane with no heartbeat inside `LIVE_MS` is `unknown`, and a stale
  reading says `unknown`, never `healthy`.
- **FR-004 One decision.** `dispatchTicket(ticket, caps, availability, depth)` is pure (no I/O) and returns
  `{ status, lane, reason, packet? }` with `status` one of `queued`, `awaiting-human`, `blocked`.
  - Walk `ticket.lanes` in order. A lane is eligible when its mode is `autonomous`, maturity is `qualified`,
    availability is `healthy`, and `routeLane` accepts it under the ceiling. First eligible lane wins: `queued`.
  - No eligible lane, and a named lane is human-assisted or hybrid and qualified: `awaiting-human` with a packet.
  - No eligible lane and no human-assisted lane: `blocked`, with a packet naming the missing instructions.
  - An experimental or unknown lane is never `queued`. Promotion is a table edit shipped by pull request; nothing changes it at run time (v1.1: no silent condition change).
- **FR-005 Packet.** `buildPacket(ticket, lane, caps)` returns the v1.1 fields and marks each action `human` or
  `agent`. A field with no recorded source says "not recorded". Secrets are redacted by an allow-list of fields, not a scan.
- **FR-006 Receipt states.** The decision writes `basis.gateway = { status, lane, at, reason }` on the ticket
  (JSON column already exists, no migration). Statuses: assigned, awaiting-human, accepted, running, blocked,
  completed, failed. `running` is written only by a claim (existing `claimTicket`); the gateway never writes it.
- **FR-007 Read surface.** `GET /api/work/gateway?id=<ticket>` (lane or council bearer, same as `claim`) returns
  the decision and packet without changing the ticket. One MCP read tool, `ticket_route`, returns the same. No MCP write tool.
- **FR-008 Targeted claim unchanged.** The existing `POST /api/work/claim?lane=&id=` stays the only way a ticket
  becomes claimed. The gateway adds no claim path and does not touch lease, heartbeat or the four-claim cap.
- **FR-009 Existing ticket is primary.** Build against `cmx4xap3z016fi0pdks48qivp`; open no second implementation ticket.

## Design decisions

| Decision | Choice | Whose |
|---|---|---|
| Wake on new ticket | Done in #1147; not repeated here | council (record wake-gap-002) |
| Failover targets | Only lanes named on the ticket, autonomous and qualified | v1.1 record |
| Manual fallback | A packet, never a claim | v1.1 record |
| Zo | Excluded from dispatch | existing `routeLane`, audit record |
| Box | Qualifies providers; not a lane in this spec | v1.1 record |
| Storage | `basis.gateway` JSON; no migration | Architect |

## Contracts

`dispatchTicket` result: `{ status: 'queued'|'awaiting-human'|'blocked', lane: string|null, reason: string, packet?: Packet }`.
`Packet`: `{ lane, reason, ticketId, link, prerequisites[], launchSteps|null, prompt, scope, closure[], actions[{who:'human'|'agent', text}] }`.

## Ontology

- `design_intent`: Work reaches a maker without Wendell being the router. Diplomat reads the packet as a handoff to a person, so it says plainly what he does and what the agent does.
- `intrinsic_pleasure`: n/a: tooling for the council, no player.
- `ontology_objects`: ticket, lane, packet, receipt. Sage keeps these the board's existing words.
- `mechanical_claims`: dispatch is a pure function of ticket, capability and availability; `queued` means a lane that starts itself. Architect.
- `aqal_attention`: n/a: no player-facing surface.
- `agency_and_consent`: a human-start lane is never started for him and never shown as running. Diplomat.
- `evidence_and_unknowns`: unverified: Freebuff launch steps, DeepAI and Calrunian qualification, current Claude direct-launch 403, production behavior after #1147. Each is `unknown`/"not recorded" in the table.
- `provenance_effects`: every table row cites its v1.1 line; `basis.gateway` records who and when. Regent.
- `risks_and_tests`: Challenger: a stale lamp reads healthy; a ticket loops between lanes; a packet leaks a token. Tests in the falsification section.
- `implementation_translation`: lanes.ts and queue.ts stay; a new module and one route are added. Architect.
- `decision_or_open_authority`: promoting any lane to qualified is Wendell's call, made by a later pull request. No board row now: the v1.1 record already answers "unqualified lanes cannot auto-dispatch" (reach test, 2026-12-01).

## Reserved items

None. Lane promotion, spend and the Box provider choice are out of scope and need his word when they come up.

## How we will know it failed

- **The cheap test, run before building:** call today's `routeLane(['claude','freebuff','deepai'], lit={freebuff,deepai}, depth={})`
  with Claude dark. It returns Freebuff or DeepAI as an ordinary queue lane. That is the gap: no human-start or
  experimental signal. The new function must return `awaiting-human` for the same input.
- **The result that stops the work:** if a ticket can reach `queued` on an experimental lane, or `running` without
  a claim, the design is wrong.

## Definition of done

- [ ] `npx vitest run src/lib/work` passes with these cases: Claude healthy -> queued; Claude dry + Freebuff -> awaiting-human with packet; Claude dry + DeepAI only -> blocked; DeepAI never queued; stale heartbeat -> unknown; ticket held or claimed -> no new decision; packet contains no token field; running never written by the gateway.
- [ ] `scripts/local/check.sh --build` green; pull request marked ready with `ship-next`, after #1147.
- [ ] Wendell: paste Freebuff's real launch steps into the table, or confirm "not recorded" is acceptable.

## Signed

<!-- Drafted by one Claude thread from the store records on 2026-12-01. The six faces were not convened; no face has signed. A build thread that wants the signatures runs the six-faces skill first. -->
