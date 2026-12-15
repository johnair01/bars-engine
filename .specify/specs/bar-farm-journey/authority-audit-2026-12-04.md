# BAR cultivation authority audit — 2026-12-04

T001 source audit and bounded T002 pure-rule probe. This is not an authenticated same-player database walkthrough or a storage decision. The accepted Council record `first-spark-unified-cultivation-ruling` requires one Garden/Farm mechanic and a writer/data audit before storage is chosen.

## Exact snapshots

| Source | Head and state | Relevant surface |
|---|---|---|
| main | `572edb488c15b62caea3e1efa1652a04b783e18d` | `CustomBar`, Garden, spatial Farm, farm-world/pouch, mint |
| [#732](https://github.com/johnair01/bars-engine/pull/732) | `49266844300cfc7f581a09c96a6c895d8822dff8`, open draft | work seed and ticket; no parcel |
| [#1103](https://github.com/johnair01/bars-engine/pull/1103) | `33832264b8989d0350ede705b658eec7adc06f8f`, open | pure shared cultivation contract; no database or mint |
| [#1104](https://github.com/johnair01/bars-engine/pull/1104) | `0ff112d83f5bb4d4af73dfe2635c55c65f3f32e8`, open, stacked | pure Garden adapter; no database |
| [#1169](https://github.com/johnair01/bars-engine/pull/1169) | `69000500447728e1b091a0b4f434770e91ecafe3`, open, stacked | browser-local cultivation core, simulated mints |
| [#1172](https://github.com/johnair01/bars-engine/pull/1172) | `ebbc6545f773ed87821eaa08e7c5fe907e9f0168`, open, stacked | Cardcraft browser adapter |
| [#1174](https://github.com/johnair01/bars-engine/pull/1174) | `6ddb673487072eedf59ff92ef67141512b2249e3`, open | farm ownership guard and till/plant rule |
| [#1198](https://github.com/johnair01/bars-engine/pull/1198) | `60c784680dc82bfae75c232c6fb602b506299251`, open draft | shared farm pure proof, no production store |

## Existing authorities and first divergence

| Fact | Current writer/store | Result |
|---|---|---|
| BAR identity and emotional maturity | `CustomBar`; `src/lib/garden/plant.ts` writes `gardenId`, EA triad and `seedMetabolization`, then frees Hand slots. | Garden planting changes BAR home/maturity but no spatial farm slot. Its BAR read/update and Hand update are separate database calls. |
| Spatial location/care/harvest | `BetweenPrivate` key `farm`; `src/app/api/between/farm/route.ts` writes `farm.ts` result. | Stores `barId`, line and optional crop, but no Garden membership/triad/maturity. Direct `plant` on main does not look up the BAR. |
| Parcel and carried seed | `BetweenPrivate` keys `farm-world` and `pouch`. Council `farm_world_change` writes an untyped `captureId`; player take and plant-seed use transactions over private documents. | No BAR ownership/provenance check at parcel creation, shared Garden authority or visible JSON version predicate. |
| Work seed | #732 proposes `BetweenPrivate` key `seeds`, then `WorkTicket` key `bar/<barId>`. | This tracks spec/work lifecycle, not a physical grant. `sendToFarm` creates no parcel or Garden state, and its list write/ticket write are separate. |
| Vibeulon mint | Farm route saves the farm, then `mintVibulon` creates wallet rows in another transaction. | Retry/partial-failure exactly-once behavior is unproved; `farm-<slot>-<day>` is an origin label, not visibly a uniqueness key. No actual duplicate mint was demonstrated. |

The first semantic divergence precedes storage: #1103 allows a `plant` cultivation event before tending q1/q2/q4; #1104's Garden adapter returns no triad until those answers exist; current `plantBarToGarden` requires all three; spatial `farm.ts` plants with only an ID and line. “Planted” currently denotes session start, Garden triad/maturity, or physical slot occupancy. A parcel ID alone cannot unify those meanings. Physical location, emotional maturity and work status should remain distinct facts tied to one source BAR ID.

The concrete player-facing choice is now Council Board question `bar-farm-one-plant-meaning-2026-12-04` (verified visible in Open): plant the idea first and place it later, wait for the triad, or place it physically first and unpack while tending. This answer gates the unified plant interaction; it does not gate the isolated authority probe.

## Bounded probe

Against main's pure `farm.ts` with date `2026-12-04`: till slot 17 reduced mana 50→45; planting `nonexistent-bar` returned success; a second plant of the same ID in another tilled slot was refused; ripen succeeded; pick returned `fromBarId: nonexistent-bar` and `mint: 1`. This proves the pure rule preserves a supplied ID but cannot authenticate it. It does not prove route persistence, cross-surface agreement or a wallet mint. Council record `first-spark-follow-the-bar-004` separately reports a nonexistent-ID route plant on a fresh local database. Open #1174 proposes ownership validation but no Garden synchronization.

## Next proof

In an isolated database with two seeded players, create one active owned BAR. Compare `CustomBar` triad/maturity/gardenId, Hand, Farm JSON, parcel/pouch and wallet before/after Garden plant and spatial plant in **both orders**, reload, return, tend and harvest. Try foreign/nonexistent BAR, duplicate request, stale state and interrupted save/mint. Preserve same BAR ID and explicit derived IDs; crop ripeness must not imply emotional maturity or a verified real act. Decide between existing `CustomBar` plus a versioned Farm projection and a new normalized row only after these receipts and renewed face review.

T002 remains open. A separate local database was successfully created, migrated and seeded, but starting Next failed to load its SWC binary when the disk filled (`ENOSPC`). PostgreSQL then stopped during checkpoint. I removed this audit's clean temporary checkout, restarted PostgreSQL, dropped only the disposable database `bars_bars_integration_current_555373`, and verified the server answers `select 1`. No Garden/Farm database walkthrough ran. The machine had about 729 MiB free after cleanup, so a new run needs a roomier environment or a carefully bounded direct-service harness. The live Council Box runs isolated Python at one approved commit with no network and cannot run a Node/Postgres integration test. Council OAuth `test-admin` is not a player session.
