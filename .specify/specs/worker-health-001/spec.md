# Worker Health 001: capacity-aware lane steering

Ticket cmxauvc6d02wpi0pd9pps0cci. Extends `laneState` telemetry and `lane-capacity-routing`; adds no scheduler, table or write.

## What it does
- `src/lib/work/worker-health.ts`: `assessLane` (pure verdict: healthy, degraded, stale, unknown, unmeasured, unavailable, with typed reasons), `preflight` (pure: dispatch, hold, or offer-alternative) and `workerHealth(db)`.
- MCP `worker_health` (read-only, in `READ_ONLY_TOOLS`): all lanes, or a `lane` plus `equivalent` lanes for a preflight.
- A host reports itself in its lane heartbeat note as one line: `host: {"diskFreeBytes":N,"inodesFree":N,"memFreeBytes":N,"providerExhausted":false}`. Only those numbers and the one flag are kept; anything else is dropped.

## Rules
- Occupancy is the live-claim test `claimTicket` already applies, repeated verbatim in `workerHealth`: state claimed, lease still holding, touched within `CAP_LIVE_MS`. Every claimed ticket is reported beside it for the board, but only live claims fill worker slots.
- Routing and claiming are separate eligibilities. Routing new work needs measured capacity, a fresh heartbeat, a live slot and a deck under the ceiling; claiming work already in the lane needs a fresh heartbeat and a live slot, and is allowed while the deck is over its ceiling. Neither is called the other.
- A missing heartbeat, a malformed timestamp, a timestamp more than five minutes ahead and a stale heartbeat are each their own reason; none reads healthy. A non-numeric heap or deck count reads as zero.
- A host that reports no `host:` line is `unmeasured`, never healthy. Only a report carrying both disk and inodes is `measured`; a report carrying some of them is `partial`. A calrunian lane with no host report is unmeasured, and routing to it holds.
- The existing lane restrictions hold. Freebuff is fenced in both eligibilities, and Freebuff, Zo and the Calrunian box are never offered as alternatives, because `routeLane` never overflows to them. A caller's `equivalent` list is recorded as caller-asserted equivalence with authorization unverified; it is not a verified authorization and it does not override a restriction.
- Preflight never moves a ticket. It offers only lanes the caller asserts and that read healthy and routable. With none, it holds.
- Remediation is reported as advisory (`mode: "advisory"`, `enforced: false`). The count is clamped to two for display only; nothing records, limits or enforces attempts. An invalid count reports zero and `inputValid: false`.

## Open
- The Box worker does not yet write the `host:` line; until it does, calrunian reads unmeasured and holds work (live 2026-12-05).
- Caller-asserted equivalence is not checked against a permission record: no lane-authorization record exists to verify it against.
- Duplicate claims, atomic dispatch enforcement and persistent remediation limits are outside this instrument and are not claimed.
