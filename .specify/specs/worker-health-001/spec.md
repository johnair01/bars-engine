# Worker Health 001: capacity-aware lane steering

Ticket cmxauvc6d02wpi0pd9pps0cci. Extends `laneState` telemetry and `lane-capacity-routing`; adds no scheduler, table or write.

## What it does
- `src/lib/work/worker-health.ts`: `assessLane` (pure verdict: healthy, degraded, stale, unknown, unavailable, with typed reasons), `preflight` (pure: dispatch, hold, or offer-alternative) and `workerHealth(db)`.
- MCP `worker_health` (read-only, in `READ_ONLY_TOOLS`): all lanes, or a `lane` plus `equivalent` lanes for a preflight.
- A host reports itself in its lane heartbeat note as one line: `host: {"diskFreeBytes":N,"inodesFree":N,"memFreeBytes":N,"providerExhausted":false}`. Only those numbers and the one flag are kept; anything else is dropped.

## Rules
- A missing heartbeat, or a calrunian lane with no host report, reads `unknown`, never healthy. An old heartbeat reads `stale`.
- Preflight never moves a ticket. It offers only lanes the caller names as equivalent in capability and authorization, never freebuff, and only when healthy. With none, it holds. Remediation is capped at two attempts.

## Open
- The Box worker does not yet write the `host:` line; until it does, calrunian reads `unknown` and holds work (live 2026-12-05).
