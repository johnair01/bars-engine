# Research: BAR to farm journey

## Historical source trace, verified on 2026-11-17

- Main contains [farm-seed-item](../farm-seed-item/spec.md), a ruled mapping of five moves to farm verbs. Its implementation tasks are still unchecked.
- [#732](https://github.com/johnair01/bars-engine/pull/732) is open. Its description says it adds send-to-farm, `BetweenPrivate` key `seeds`, and the farm Seeds panel; browser and database checks are outstanding.
- At that date, [#823](https://github.com/johnair01/bars-engine/pull/823) was open and stacked on #763; it later closed unmerged and was superseded by the current farm stack.
- At that date, [#802](https://github.com/johnair01/bars-engine/pull/802) was open and stacked on #793; it later closed unmerged. Its description explicitly left live farm crop planting and act recording unbuilt.
- Git tree differences confirm these PRs all change `src/app/api/between/farm/route.ts` and/or `public/between/farm/farm.js`. The integration must reconcile overlapping files, not merely cherry-pick three independent patches.

## Source contract traced from PR heads

GitHub file reads succeeded for the three PR heads after the local blob-filtered checkout could not fetch missing blobs.

| Piece | Nov 17 shape | Consequence |
|---|---|---|
| #732 BAR work seed | `BetweenPrivate` key `seeds`, array of `{barId, status, ticketKey, specKey, specUrl, prUrl, ...}`. `sendToFarm` checks ownership, reads the array, writes a new entry, then queues a work ticket. | This is work metadata. It does **not** create a farm parcel. Read/append/write is not yet a proven atomic idempotency boundary under concurrent sends. |
| #823 parcel | `BetweenPrivate` key `farm-world`, `parcels[]` with `captureId`, `label`, and sealed/opened/composted state. Agent `farm_world_change kind:seed` creates it. | A BAR send does not call this writer. The same BAR can acquire more than one parcel unless creation is explicitly deduplicated by source identity. |
| #823 satchel | `BetweenPrivate` key `pouch`, `seeds[]` with `{id: seed-${parcelId}, parcelId, captureId, label, at}`. Taking a parcel moves it here in a transaction. | `captureId` is the possible bridge to `barId`, but neither type requires that meaning for all parcels. |
| #823 plot | `plant-seed` finds satchel seed and calls `F.plant(..., seed.captureId, seed.label, ...)`, then removes it from the satchel in one transaction. | A BAR parcel can preserve `barId` on the plant if its `captureId` is set to that ID. |
| #802 crop | `Crop = { family, form }`; `Plant.crop` is optional. The PR says the live farm page does not send crop data. | The BAR send path has no crop source yet. The integration must not invent a family from BAR work type. |

**First broken seam in the historical heads:** send-to-farm creates work metadata and a ticket, but no sealed parcel. A server-side join is proposed, using typed BAR source identity as well as the legacy `captureId`; `captureId` alone is ambiguous for non-BAR agent parcels. This is an implementation hypothesis until the combined branch runs locally.

**Open proof:** No combined local server, browser, or database walkthrough has been run. Source-level concurrency behavior and legacy reconciliation need testing. In particular, the #732 read/append/write and ticket write are not one transaction in the head examined; #823 wraps parcel take and planting in transactions, but a two-tab browser test remains outstanding.

## Prior audit, 2026-11-30

Source heads read for this audit: main `eb1c14fb7b549050e7b837d1a8bccca9099a78cb`; #732 `49266844300cfc7f581a09c96a6c895d8822dff8`; #1046 `f0c4da1e1ef24e66ffcc051674aecfd170448f0b`. These are review snapshots, not a combined running build.

| Source | State and verified behavior | Integration consequence |
|---|---|---|
| Main `eb1c14fb` | Current farm POST still accepts `act: 'plant'` with caller-supplied `barId` and optional `crop`; founder mark has its own crop/first-harvest path (#1054/#1057). | The direct plant path must be checked for ownership/path bypass. Founder gift is a separate flow, not BAR-send proof. |
| [#732](https://github.com/johnair01/bars-engine/pull/732) | Open. Source still writes `BetweenPrivate.seeds` then a ticket; no parcel call. | BAR work metadata and farm item remain unjoined. Concurrent send and ticket-failure semantics need proof. |
| [#1046](https://github.com/johnair01/bars-engine/pull/1046) | Open replacement of #981–984/#823 chain. `farm-world.parcels` and `pouch.seeds` still use untyped `captureId`; `plant-seed` consumes a satchel seed. PR reports build checks but no hosted/phone proof. | Add typed source and uniqueness without breaking agent parcels. Its route/farm rules need to retain main's crop/mark behavior. |
| [#802](https://github.com/johnair01/bars-engine/pull/802) | Closed unmerged. | Optional crop design may inform a successor, but cannot be assumed shipped. |
| [#1091](https://github.com/johnair01/bars-engine/pull/1091) | Open. Board-steered same-day move prompts and a visible Ripen button; watering remains once daily. | Do not silently replace this newer farm card while joining the stack. |

`git merge-tree --write-tree` against current main reports conflicts for #1046 in `public/registry.json`, farm route, MCP route, farm tests, and `farm.ts`; #732 conflicts in farm page, registry, farm route, MCP route, and Vitest configuration. A temporary combined stack is therefore the next cheap proof, not a straightforward merge. A cross-PR browser/database walkthrough has **not** yet run. #1046's JSON-document transactions show no explicit row lock or version comparison in the reviewed source; two-tab correctness remains unverified.

## Current status check, 2026-12-04

- Main at `572edb488c15b62caea3e1efa1652a04b783e18d` includes merged [#1046](https://github.com/johnair01/bars-engine/pull/1046) and [#1091](https://github.com/johnair01/bars-engine/pull/1091). The conflict list above is historical; remeasure only against current main.
- [#732](https://github.com/johnair01/bars-engine/pull/732) remains open, so BAR send is not a mainline farm path. The combined BAR-to-parcel journey has not been demonstrated.
- [#1103](https://github.com/johnair01/bars-engine/pull/1103) remains open at `33832264b8989d0350ede705b658eec7adc06f8f`. It defines a shared cultivation contract and an unsaved Workshop fixture, not a farm inventory or physical item authority. Its [#1104](https://github.com/johnair01/bars-engine/pull/1104) adapter is stacked and open at `0ff112d83f5bb4d4af73dfe2635c55c65f3f32e8`. The farm integration must map the source BAR to the shared contract when it lands without treating a fixture as a persisted crop.
- [#1174](https://github.com/johnair01/bars-engine/pull/1174) remains open at `6ddb673487072eedf59ff92ef67141512b2249e3`. It proposes active-BAR ownership validation, Hand/Vault fallback, and atomic till/plant rules. Its own PR requires fresh CI and a two-account browser journey. The integration must reconcile these before choosing a new item authority rather than duplicate or silently supersede them.

## MCP and cultivation authority review, 2026-12-04

The exact-head writer matrix and bounded pure-rule probe are recorded in [authority-audit-2026-12-04.md](authority-audit-2026-12-04.md). T001 is complete as a source audit; T002 authenticated cross-surface proof remains open.

- The live Council Gateway `whoami` reports server version `1.11.0`, OAuth `test-admin`, and no `get_bar_cultivation_contract`, `list_applicable_bar_moves`, or `get_cultivation_fixture` in its tool list. [#1103](https://github.com/johnair01/bars-engine/pull/1103) proposes those read tools but is open; the current admin-scoped MCP connection is not a player cultivation session.
- The accepted Council record `first-spark-unified-cultivation-ruling` says Garden and Farm are one cultivation mechanic and requires an audit of schemas, writers, readers, migrations, tests and existing player data **before choosing authoritative storage**. The earlier `FarmItem` choice therefore cannot be the first build instruction.
- Current main's `src/lib/garden/plant.ts` writes `CustomBar.gardenId`, the EA triad and `seedMetabolization`, and clears a Hand slot; `src/app/api/between/farm/route.ts` writes a private farm document and offers direct `plant`, while parcel/pouch writes use separate private documents. These are source observations, not proof of cross-surface consistency or safe concurrent writes.
- [#1169](https://github.com/johnair01/bars-engine/pull/1169) and stacked [#1172](https://github.com/johnair01/bars-engine/pull/1172) add a shared cultivation core and Cardcraft adapter, but remain open and use local browser storage in the reported proof. [#1198](https://github.com/johnair01/bars-engine/pull/1198) is an open isolated shared-farm/portal proof, not a production route or schema; the accepted `homestead-shared-farm-progression-001` ruling supersedes its separate-home/farm-node premise. Neither is a database authority for this integration yet.
- Live `pipeline_status(bar-farm-journey)` says the spec/callsheet/loop are **not in the Council store**, stage `none signed`, next `intake`. The local contract check through analyze on the former plan was a repository check, not a live Council handoff. A callsheet, loop and content publication are needed if this strand is to enter the shared lane machine.
- The live Box MCP capability is isolated Python with no network at one approved commit; it cannot replace a Node/Postgres integration run. The signed-in founder route also cannot be inferred from Council OAuth `test-admin`.

**Revised cheapest move:** source/data authority matrix and one isolated same-BAR Garden ↔ spatial Farm probe, including owner/foreign denial, reload and reward/provenance checks. Then choose storage and re-sign plan/analyze. Only after that assemble #732's send-to-farm/parcel stack and run concurrent transitions. The pending Compost Board answer gates that UI choice, not the authority probe.
- In the merged farm view, the parcel card exposes **Take**, **Not yet**, and **Compost** directly. A synthetic 390px mobile preview fits the card but does not show an irreversible consequence or second confirmation. The screenshot is stored at [the Council still](https://bars-engine.vercel.app/board/stills/sha/47af5c48ec54295dd50d48e096bb4cb24e82798ed05e25c60e3038267fbeb6e7.png); this is not a signed-in hosted or physical-phone test. The choice is now Board question `bar-farm-compost-look-2026-12-04`.
- [Seed opening and passable stone concept](art/seed-opening-stone-pass-concept.png) explores the hand-held Wake Up beat and the non-punitive stone choice. It is generated concept art for discussion, not an approved in-game asset or proof of the interaction.

## Current Board footing

- `ffm-look-1`: Wendell answered A on the five-move farm mapping (recorded in `farm-seed-item`). Pickup, open and stone remain unbuilt tasks there.
- `farm-parcel-on-post-look-2`: Wendell answered A to ship the farm stack; #1046 has since merged. Hosted player behavior still needs verification.
- `ch1-first-harvest-look-1`: Wendell answered A to let players do same-day basic moves while watering remains once daily, per #1091. `ch1-first-harvest-look-2` is the follow-up look.
- `farm-toolbox-play-look-1`: Wendell answered A to ship the box/ring. The visual acceptance does not replace a live phone walkthrough.
- `bar-farm-compost-look-2026-12-04`: pending choice on consequence copy and a separate confirmation before irreversible Compost.

## Decision ledger

| Question | Current position | Authority |
|---|---|---|
| Five-move farm order | Preserve it | `farm-seed-item`, Board `ffm-look-1` |
| One logical seed across panel, parcel, satchel, plot | Integration requirement; data shape pending source trace | This spec |
| Does farm harvest verify a real act? | No | This spec; #802 states act recording absent |
| Compost reversibility | Keep the current irreversible parcel disposition; do not add recovery in this integration | Current farm parcel source; a new recovery rule needs the Board |
| Mana watering | Keep once-daily watering; same-day basic-move prompts and Ripen UI are on main | `ch1-first-harvest-look-1` and `ch1-first-harvest-look-2` A; #1091 merged |
