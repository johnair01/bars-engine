# Plan: Shared farm and remote Between portals

## Done in this pull request (isolated proof, no production change)
- `src/lib/between/shared-farm.ts`: pure rules. Membership, acts through `farm.ts` verbs, events, versions, operation ids, redacted inspect, reward ledger.
- `src/lib/between/world-graph.ts`: pure places, portals, `mayEnter`, `travel`, `goBack`, `check`, `join`.
- `src/lib/between/__tests__/shared-farm.test.ts`: 21 tests, one per claim in the brief.
- `tools/proofs/shared-farm-001/`: the playable proof, bundled from the same files, live at https://bars-engine.vercel.app/live/shared-farm-001/index.html

## Next, after the board rows are answered (production slice, one pull request)
1. Schema (migration, never `db push`): `SharedFarm(id, keeperId, version, field Json, provenance Json)`,
   `SharedFarmMember(farmId, playerId, role, joinedAt)` with a check of five in the action, `SharedFarmInvite`,
   `SharedFarmEvent(farmId, seq, opId UNIQUE, actorId, act, slot, cost, mint, at)`, `SharedFarmReward(opId PK, ...)`.
   The `opId` unique keys make replay idempotent in the database, not only in memory.
2. Store: one transaction per act: read row, run `act`, `updateMany where version = v` (zero rows means stale),
   insert event and reward. Mint (once the recipient rule exists) reads `SharedFarmReward` by `opId` inside the same transaction.
3. Routes: `/api/farm/shared/[id]` GET (viewFor) and POST (act); membership from the signed session only.
   This waits on the private-by-default plan's first step (signed sessions), since the cookie is a bare player id today.
4. Places: `/home` (Nook) and `/farm` as their own routes; `/farm/shared/[id]`; a world-graph JSON beside
   village-spatial-003's `map.json`, with portal ids that the village's parts can carry as a `portal` part later.
5. Page: the farm page reads `viewFor` and draws other members' crops with the planter's colour ring, and the tending board.
6. Same fix for the private farm route: move the mint into the save transaction keyed by an operation id.

## Risks
- The cookie is not signed (P0 audit). Shipping step 3 before that lets anyone act as a member.
- Weeds settle on the shared field the same way; a member who never tends cannot hurt a crop beyond what the private rules allow.
