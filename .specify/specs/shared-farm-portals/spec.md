# Feature Specification: Shared farm and remote Between portals

**Feature Branch**: `claude/shared-farm-portals`
**Created**: 2026-12-03
**Status**: Draft (isolated proof done; production waits on the board rows below)
**Ticket**: cmx68px8d01ici0pd7gkb8p95
**Input**: Wendell, 2026-12-02 (record village-world-direction-2026-12-02): "We'll also need to create a separate route to the players home and farm. There need to be portals to between spaces that aren't proximal to each other and the farm needs to be expanded such that up to 5 players can cultivate the same farm and inspect the crops grown there. The farming mechanic has lagged the progression of the environment"

Inherits: shared-farm-portal-inheritance-001 (audit), between-space-001-inheritance-audit, p0-player-data-shared-audit
(private-by-default plan, ticket cmx6svkw801oki0pdpol6ydj7), reverse-concept-art-contract-v0-1, village-farm-service-ecology-001.

## What already exists (audit, bars-engine main b66e6db8)

| Need | Where | Status |
|---|---|---|
| Private farm rules: 14 x 11 slots, till, plant, water, ripen, reclear, pick, weeds after three days | `src/lib/between/farm.ts` | VERIFIED, `farm.test.ts` |
| Private farm store: `BetweenPrivate` key `farm` on the player's homeroom | `src/lib/between/farm-store.ts` | VERIFIED, `farm-store.test.ts` |
| Farm route GET/POST, signed-in player only | `src/app/api/between/farm/route.ts` | Code; saves then mints, so a retried POST can mint twice (mint id is `farm-<slot>-<day>` but `mintVibulon` does not dedupe on it) |
| Two-person Between table | `BetweenMember` (schema 5297), `rules.ts` `mayWrite` | VERIFIED, `rules.test.ts` |
| Farm page with portal arch and Home button | `public/between/farm.html`, `public/between/farm/farm.js` | Screenshot 2026-12-03 |
| Village 003, geometry parts format | `/live/village-spatial-003/parts.json`, `PARTS.md` | Live; not changed here |
| Shared farm, five members | none | ABSENT before this work |
| Explicit world graph of places and portals | none (doors are hard-coded links) | ABSENT before this work |

## User scenarios

### 1. Five people tend one field (P1)
A keeper invites up to four friends. Each friend joins only by saying yes. All five till, plant, water, ripen and pick on
one field with the private farm's rules. A sixth is refused; a stranger cannot act or look.

### 2. A member inspects any crop (P1)
Any member sees each crop's family, form, growth (tended days of seven), planted date, who planted it and who tended it
how often. The BAR id, the planter's line and notes show only to the planter, until the planter shares them.

### 3. Nobody's reward lands twice (P1)
Two members picking the same crop at once yield one harvest and one reward record. A resent act changes nothing.
Who receives the reward is not decided here (board question shared-farm-reward-who-1).

### 4. Home and farm are their own places, reached by portals (P1)
The Nook (home), the private farm and the shared farm are separate places with stable ids. Portals are edges with a
source, a destination, an arrival spot and a return edge. A portal may join two Betweens that are nowhere near each
other. Each destination checks its own access every time.

## Requirements

- FR-001 A shared farm is a new entity. The private farm (`BetweenPrivate` key `farm`) is never read or written by it.
- FR-002 Members: one keeper plus at most four others, five in all. Joining needs an invitation from the keeper and the invitee's own yes.
- FR-003 Every act carries an operation id. A replayed id answers the first result and writes nothing.
- FR-004 Every write names the version it was made against; a stale write is refused and retried on fresh state.
- FR-005 Every act is an event with its actor, act, slot, time, the cost the private rules would charge, and the mint.
- FR-006 Inspect returns the redacted view of FR-scenario 2; an outsider gets nothing.
- FR-007 Rewards are recorded once per operation id with `recipient: null` until Wendell rules.
- FR-008 The world graph holds no positions. Every portal has a return edge that leads back; `check()` refuses a graph that breaks this.
- FR-009 Entering a Between still requires `BetweenMember`; the graph never widens a two-person table.
- FR-010 No MCP tool reaches a shared farm by a typed player id (consistent with the P0 audit finding on `farm_world_*`).

## Out of scope until the board answers
Who pays mana on a shared field (shared-farm-mana-who-1), whether the field grows with members (shared-farm-size-1),
who receives a shared harvest (shared-farm-reward-who-1), any production route, schema or page change, and any painting.
