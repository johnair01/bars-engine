# Amendment 1: the Living Dungeon

Ticket: `cmx6z7a6v01pui0pd3gf3ib6a` (same audit, no new strand). Written 2026-12-03.
Status: audit and design only. Nothing in `src/`, `prisma/`, the live store or production changed.

## 0. Receipt

This session received and read the amendment `store:shadow-alchemy-inheritance-001-living-dungeon-amendment` and its
parent `store:living-dungeon-foundational-research-001` (28 titles, LD-001 to LD-028). Two sibling records that name
this same ticket were found by search and read too: `store:living-dungeon-magical-combat-001` (MC-001 to MC-014) and
`store:living-dungeon-spellcraft-inheritance-001` (SC-001 to SC-014). The creator ruling is taken as given: the Living
Dungeon is the target experience, and the WAVE Room and Ontology Game are superseded containers whose mechanics are kept
and whose standalone interfaces are not. Nothing is retired or deleted by this amendment.

The Guardian's Adventure (`spec.md`) was approved on board row `sa-inherit-001-review` (answer A, 2026-12-03 03:43 UTC)
and is now built as a headless proof in PR #1192 (`src/lib/shadow-alchemy/`). This amendment keeps that spec unchanged and
places it inside the dungeon as Stage 0.

## 1. Discovery log (independence kept)

Every record below surfaced from plain words before any id was used.

| # | Tool | Query | Result |
|---|---|---|---|
| 1 | `find_records` | `shadow alchemy inheritance` | rank 1 the amendment, then registry, playbook, spellcraft, combat |
| 2 | `find_records` | `living dungeon` | the foundational record, combat, spellcraft, the amendment |
| 3 | `read_rows` (records) | the two ids from 1–2 | both read whole |
| 4 | `search_research` | `psychofauna creatures of the interior` | rank 1 `between-space-geometry-between-us-004` (0.27); no Psychofauna mechanic record |
| 5 | `search_research` | `dungeon combat summon enrolled ally` | foundational (0.40), combat (0.38), spellcraft (0.25) |
| 6 | `search_research` | `wave room welcome acknowledge validate exhale` | no WAVE Room record; nearest MTGOA synthesis and First Hearth validation |
| 7 | `list_tickets` (claude) | none | the audit ticket is `done` with result PR #1192; ticket `cmx70fkvt…` asks to build the approved proof |
| 8 | `read_answers` | `sa-inherit-001-review` | answered A |

Repo search ran as three read-only sweeps (combat/dungeon/farming/3D; inhabitants/summons/WAVE/Ontology; BAR verbs)
across `bars-engine`, `six-faces-council`, `sprout` and `root-game`, plus a fetch of three live-store games. Section 8
lists the citations re-read by hand.

## 2. What the new records add, sorted by authority

| Class | Content |
|---|---|
| Creator ruling | Inhabitants can own and design dungeons. Hack-and-slash traversal and bosses open dialogue and cultivation. Monsters drop aligned BAR seeds. Environments change through inner exploration. Enrolled inhabitants become summonable allies. Combat/farming and dialogue/adventure nourish one another. WAVE Room and Ontology Game are superseded containers. Audit before retiring or building. Spirits, daemons and Psychofauna are inheritance candidates, not the same entity by default. |
| Council synthesis | Loot is a candidate BAR, not a confirmed insight. Boss combat opens an audience; it does not prove integration (MC-013). Never infer altitude from combat. Seven BAR verbs: keep, work, plant, equip, compose quest, install artifact, transmit. Summon, embody and integrate are three different parts (MC-004). |
| Source-derived research | Combat: FF VII Rebirth, Kingdom Hearts II, Rune Factory 5, Hades. Spellcraft: Noita, FF VII materia, Magicka. All are public references; spellcraft's handles were not reopened. |
| Unverified hypothesis | Capacity transfer from combat to life; EA channel to combat-verb mappings (labelled game design, not psychology); geometry as spell form. |
| Proof status | The Guardian arena sketch was turn-based and conceptual. No real-time combat has been tested. The spellcraft workbench was a visual preview with no engine. |

## 3. Capability matrix, extended

E = exists and wired; C = composable from existing parts; X = extension of an existing entity; G = gap.
`live:` means the board content store served at `/live/<game>/`, which is not in git.

### 3a. Combat and traversal

| Need | Class | Evidence | Reuse decision |
|---|---|---|---|
| Movement, jump, collision, camera, touch stick | E | `public/sect/heaven/move.js:9-128`; reused by First Hearth | Reuse as is for any real-time chamber. |
| Committed attack with windup, single contact, impact/miss, hit reaction | C | `live:embodied-harvest-002/contract.js` (idle → ready → windup → strike → recover; cancel only in windup; one contact test per swing) | The closest hit-and-telegraph core. Its windup is the model for an enemy telegraph. Not in git and untested in the repo. |
| Dodge, player HP or stamina, hurtboxes, enemy telegraphs, enemy AI | G | Not found in any of the four repos | The real gap. Smallest new code. |
| Boss fight | G (as combat) | `scripts/seed-boss-npcs.ts`, `src/lib/ember-economy/harvest/mtgoa/engine/trust/bossPriya.ts`: a "boss" there is a trust and dialogue level | Keep the dialogue meaning for the audience step. |
| Turn-based duel | E (prototype) | `live:sect-battle/index.html` (card duel, energy pips, Roll back / Ward off); `council:.specify/specs/sect-battle/spec.md` FR-010 | Source of the card hand as loadout, not the dungeon's combat mode (position P1). |
| Elemental type chart, "subdue, never kill" | E (other repo) | `sprout/slice/fight.js:1-10` ("Damage subdues and never kills"), `sprout/slice/battle.js` | Borrow the rule, not the code: a subdued monster opens an audience. |
| Weapon verbs | G (spec only) | `council:.specify/specs/weapon-verbs/spec.md`; planned `src/lib/weapon/verbs.ts` never built | Overlap: the Stage 2 chamber should take one weapon verb from that spec instead of inventing one. |
| Combat operations (Strike, Guard, Redirect, Evade, Interrupt, Bind, Reveal, Link, Restore, Transform, Summon, Generate) | G | MC record only; nearest code is the move library `src/lib/allyship-deck/move-library.ts:30-67` | Stage 1 uses three: Strike, Guard, Evade. The rest wait. |

### 3b. Inhabitants, spirits, daemons, Psychofauna

| Need | Class | Evidence | Reuse decision |
|---|---|---|---|
| Inhabitant identity | X | Four identities exist: `Daemon` (`prisma/schema.prisma:1107-1142`); `BetweenDaemon.which` roster key (`schema.prisma:5345`, `public/between/garden.js:55`); cave spirits in `localStorage` `oag.spirits.v1` (`content/ontology-game/cave/spirit-store.js:10`); `NpcConstitution` (`schema.prisma:3627`) | Do not merge now (LD-016, LD-025). The proofs use the `Daemon` shape. Position P2. |
| Spirit growth to "ally" | E (client only) | `content/ontology-game/cave/spirit-forms.js:143-146` (gas → core → hologram → creature → ally at 0/2/4/6/8 sittings) | Keep the ladder as fiction progress; it never stands for developmental altitude. |
| Private vs shared ownership and consent | E | `BetweenSpirit` rules `src/lib/between/rules.ts:135-139,364-385` (a visiting spirit stays its owner's; only its keeper names it); `BetweenPrivate` `schema.prisma:5373` | Copy the rule: an enrolled ally stays its owner's and is never callable by another player. |
| Psychofauna | G (term barred) | No code. Council row `bs1-plan-look-1` keeps the word out of player-facing text; `mtgoa-manuscript/FRIENDCRAFT_V1_ONTOLOGY_SPEC.md:386` lists it out of scope | Use "monster" or "creature" on screen. Position P3. |
| Monster as a fictional pattern | C | Daemon roster aims `council:council/daemons/daemons.yaml:7-348`; daemon question skeleton `content/ontology-game/daemons/questions.js` | Each Stage 1 monster names one roster aim as its pattern. Authored, never inferred from the player. |

### 3c. Enrollment and summons

| Need | Class | Evidence | Reuse decision |
|---|---|---|---|
| Summon | E | `DaemonSummon` `schema.prisma:1144-1158`; `summonDaemon` `src/actions/daemons.ts:266` (owner check, 60-minute box), dismiss `:335`, expire `:356`; active daemon injects moves `src/actions/nation-moves.ts:203` | The summon already exists as a time box. Stage 1 mirrors its fields; no new model. It has no tests, which Stage 1 must not depend on. |
| Enrollment | C | Promotion `src/actions/daemons.ts:122,170`; part quest need met → person `src/actions/npc-from-321.ts:139,162`; cave loadout `spirit-store.js:41` (max 3) | Enrollment is a voluntary event in the fiction after the audience. It is not promotion to a Player. |
| Summoning ritual | G | `.specify/specs/deftness-uplevel-character-daemons-agents/daemons-system/spec.md:17,135` asks for one; the live UI is a button | Out of the first proofs. |
| Combination abilities | G | none | Deferred. One recipe (Guardian Arrival = Summon + Guard + Interrupt) is the most Stage 1 touches. |

### 3d. BAR metabolization (loot)

| Verb | Existing path | Mints? | Player confirms? |
|---|---|---|---|
| Keep / library | `keepOntologyClaims` `src/actions/ontology-claim.ts:16`; `depositHandBarToVault` `src/actions/hand.ts:144` | No | Yes |
| Work / inquiry | Dojo `startPractice` / `exitPractice` `src/actions/dojo-practice.ts:92,138`; `nameBarSeedSoil` `src/actions/bar-seed-metabolization.ts:27` | No | Yes |
| Plant / practice | Farm `plant(farm, i, barId, …)` `src/lib/between/farm.ts:98` (needs a BAR id); `plantBarToGarden` `src/actions/garden.ts:72` | Farm `water` mints 1 | Yes |
| Equip / invoke | `HandSlot` `schema.prisma:484`; `addBarToHand` `src/actions/hand.ts:94`; `playCard` `src/lib/bar-deck/service.ts:265` | No | Yes |
| Compose quest | `growQuestFromBar` `src/actions/bars.ts:792`; `graduateBarSeedToQuest` `bar-seed-metabolization.ts:159` | No | Yes |
| Install artifact | `growArtifactFromBar` `src/actions/bars.ts:906`; `curateToTrophy` `src/actions/profile-spatial.ts:57` | No | Yes |
| Transmit | `sendBar` `src/actions/bars.ts:300` (`BarShare`); `sendBarExternal` `:360` | No | Sender only; no approval step |

A candidate BAR fits the existing `CustomBar` with `status: 'seed'`, `visibility: 'private'`, no mint call, and drop
provenance in `strandMetadata` (`schema.prisma:388`). The `status` union already has `'seed'`
(`src/lib/bar-asset/persistence.ts:26`). Two traps: the schema default `visibility "public"` (`schema.prisma:305`) and
reads that do not filter on `status`. The proofs persist nothing, so neither trap is reached yet; both go to the P0
privacy work. No approved-inheritance (gift with approval) flow exists; transmit stays out of the first proofs.

### 3e. Places that change, and inhabitant-authored environments

| Need | Class | Evidence | Reuse decision |
|---|---|---|---|
| A place built from the player's answers | E (prototype) | First Hearth `public/foundry/first-hearth/hearth.js:124` `layout()` (single source for mesh, colliders, stairs), `:294` compose, `:333` raise; test `src/lib/between/__tests__/first-hearth.test.ts` | The model for "one observable dungeon change": a pure layout function with a changed input. Saves to `localStorage`. |
| Map JSON → greybox → walk/jump validator | E (prototype) | `public/foundry/bare-mountain/map.json`, `greybox.js`, `validate.mjs` (anchor roles include `arena_floor`) | The Stage 2 chamber is one bare-mountain map with one `arena_floor`. |
| Dungeon generator with lesson chambers | E (other repo) | `sprout/tools/kit/planner.mjs`; `sprout/docs/decisions/dungeon-length.md` (8 lesson chambers to a heart) | Borrow the shape (chambers on one path to a heart), not the code. Stage 1 has three chambers. |
| Agent writes into a player's world; rules stay his | E | `src/lib/between/farm-world.ts:1-52` | The precedent for inhabitant authorship: content may change, rules may not. |
| Inhabitant owns and designs a dungeon | G | none | Stage 1 lets the fixture inhabitant own the dungeon by authored data only. |

### 3f. Superseded containers: keep the mechanics, not the interface

| Container | Keep (mechanic) | Interface only | Who depends on it today |
|---|---|---|---|
| WAVE Room | `WAVE_STEPS` and block/restart, `content/ontology-game/game.jsx:1113-1140`; board round trip `src/app/api/council/wave-runs/route.ts`, `WaveRoomRun` `schema.prisma:5220`, offline outbox `content/ontology-game/cave/board-wave.js` | the 3D chamber `cave/rooms/wave-room/room.json`, rug, portal, camera | council board deep links (`council:board/template.html`, `council:docs/morning.md:88`); `src/lib/council/__tests__/wave-runs.test.ts`; `council:tests/test_wave_runs.py` |
| Ontology Game and caves | claim code and private no-mint keep (`src/lib/ontology-game/claim-code.ts`, `src/actions/ontology-claim.ts:16`); spirit store and stage ladder; Big Mind permission and refusal script (`content/ontology-game/bigmind/DESIGN.md:8-31,102-114`); daemon questions; `TEXTURE_WORDS`/`CHANNEL_JOBS` (read by `src/lib/coaching/coaching-map.ts`) | `game.jsx` card UI, cave tunnels and minigames, body map viewer | the Between loads `/ontology-game/cave/spirit-store.js` (`src/lib/between/page.ts:48`), `spirit-forms.js` (`public/between/block-room.js:77`) and `cave-kit.glb` (`public/between/land/chamber.js:44`); CI tests read `game.jsx` (`test:move-table`, `charge-engine.test.ts`); `passport-contract.test.ts:94` reads `cave/vessel.js`; rewrites `next.config.ts:99-104`; build step `package.json:28` |

Retirement risk to name now: players' cave spirits, Big Mind meetings and WAVE outboxes live only in their browsers'
`localStorage`. Removing a route would lose them silently. Any later retirement needs an export or migration first.

### 3g. Shared 2D/3D backend and privacy

- Shared cultivation contract PRs #1103 and #1104 are still open. `src/lib/cultivation/contract/` does not exist on
  main. The reference engine lives only in `live:shared-cultivation-001/cultivation/core.js`.
- Live-store games (`embodied-harvest-002`, `sect-battle`, `first-hearth`, `env-foundry-exp001`) are not in git and have
  no CI. A mechanic kept from one of them must be copied into `src/lib/` with a test before anything depends on it.
- Character: tests and looks use the cultivation figure (`public/between/cult/player-body.js`, `walker.js`), never the
  deprecated Average Dusk figure.
- Privacy: every proof below is fictional, seeded and stateless. Nothing reads or writes a player row.

## 4. New contradictions

10. **Combat mode.** His ruling of 2026-11-28 says mini-games follow the deck-building card game
    (`council:council/ledger/2026-11-28-220500-positions-sb-medium-2d.json:30`), and `sect-battle` is a card duel. The
    Living Dungeon ruling (2026-12-03) asks for hack-and-slash traversal, and MC says the first real-time proof should
    put movement, attack, dodge and telegraph first. Position P1 below reconciles them.
11. **Four inhabitant identities** (3b). An enrolled ally summoned in the 3D Between, the cave and `/daemons` would be
    three unrelated records today.
12. **"Boss" means three parts:** a trust level (`bossPriya.ts`), who a daemon works for (`daemons/questions.js`) and a
    fight. The spec writes **boss** for the fight only.
13. **"WAVE" means two parts:** Welcome/Acknowledge/Validate/Exhale (`game.jsx:1113`) and the Wake/Clean/Grow/Show
    moves (`src/lib/quest-grammar/archetype-wave.ts`). The spec writes **WAVE breath** for the first.
14. **Mint is inconsistent.** `createCustomBar` mints; dojo `plant_bar`, nursery, plant-seed and `keepOntologyClaims`
    do not; nursery and spoke write a `VibulonEvent` with no coin (`nursery-ritual.ts:248`,
    `plant-bar-on-spoke.ts:139`). Loot stays unminted until a rule names when a candidate mints.

## 5. Overlaps

| Item | Overlap | Decision |
|---|---|---|
| Approved Guardian proof (ticket `cmx70fkvt01qvi0pd3gf3ib6a`) | audience, enrollment | Built in #1192; it is Stage 0. |
| Embodied Harvest 002 (claimed, `ccr-embodied-harvest`) | strike contract | Read only; Stage 2 copies the contract, never edits that game. |
| Weapon verbs spec | attack words | Stage 2 takes one verb from it. |
| Sect battle | card hand | The hand is the loadout, not the combat. |
| Between Space 001 audit, Shared Farm ticket | ownership, farm | Reuse the farm `plant` path by name only. |
| P0 private-by-default | candidate BAR visibility | Hand contradiction 14 and the two traps in 3d to it. |
| Cross-Surface Inheritance 001; PRs #1103/#1104 | shared reducer | Stage 1 is shaped to that contract like Stage 0. |
| Summoning Bell 001 | the name only | MCP events; unrelated to in-game summons. |

## 6. Staged proofs

Each stage is the smallest part that answers one question. A later stage never starts until the one before it has a
green test and a look where a look applies.

**Stage 0: the Guardian's Adventure (approved, built in #1192).** `spec.md`, unchanged. In the dungeon it is the audience a subdued boss
opens. Question it answers: can the cultivation recipe run headless on existing parts?

**Stage 1: one dungeon run, headless.** `spec-stage1-dungeon-run.md`. A pure seeded reducer over three chambers owned by
the fixture Gatekeeper: two monster chambers and one boss chamber. Combat is an abstract outcome event (`subdued`, `fled`),
so this stage tests the loop and not the feel. Monsters drop candidate BAR drafts. A subdued boss opens the Stage 0
audience, or the player skips it. Enrollment is a voluntary event. The next run's first chamber lets the player summon the
Gatekeeper (Guard + Interrupt). One layout input changes the next run's map. Each draft names its farm, hand or keep
path and writes nothing. Question it answers: does combat-only, fiction-only and cultivating play all reach a complete
run, with loot, enrollment and change, on existing shapes?

**Stage 2: one real-time chamber, feel only.** One bare-mountain map, the cultivation figure with `move.js`, one weapon
verb, one monster with a telegraphed windup the player can dodge, and the strike contract copied into `src/lib/` with a
test. No BAR, no cultivation, no summon. It ends in a look on the board: is this worth playing for itself (MC-001)?
Question it answers: is real-time combat fun enough to carry the dungeon?

**Later, not proposed now:** Stage 2 driving Stage 1; the Living Ward spell (SC proof) through the summoned Gatekeeper;
persistence after #1103/#1104 and P0; one inhabitant identity; any retirement of WAVE Room or Ontology Game routes;
inhabitant-authored dungeons beyond one layout input; combination abilities; approved transmit.

## 7. Preservation tests (before any retirement)

Before a superseded interface is removed, these must pass on the replacement:

1. WAVE breath: every step can block, and a block restarts (from `game.jsx:1113-1140`).
2. A WAVE run deep-linked from the board posts back once, including after an offline outbox flush (`wave-runs.test.ts`).
3. Claim code round trip keeps a private, idempotent, unminted BAR (`claim-code.test.ts`).
4. Big Mind: each of the three permissions can be refused, and refusal ends the meeting as complete.
5. Spirit stage ladder: 0/2/4/6/8 sittings give the five stages, and no stage is written as altitude.
6. The Between page still loads with the cave files moved (`src/lib/between/page.ts:48`, `block-room.js:77`,
   `chamber.js:44`).
7. A player's `localStorage` spirits, meetings and outbox are exported or migrated, never dropped.

## 8. Hand checks

Re-read by this session on the branch: `schema.prisma:1144-1150`; `src/lib/between/farm.ts:96-104`;
`spirit-store.js:10,23,41`; `game.jsx:1113-1116`; `src/lib/between/page.ts:46-49`; `spirit-forms.js:143-146`;
`src/actions/daemons.ts:264-268`; `council:council/ledger/2026-11-28-220500-positions-sb-medium-2d.json:30`;
`council:canon/play-canon.md:19,21`; `sprout/slice/fight.js:3`; live `sect-battle`, `embodied-harvest-002` and
`first-hearth` page headers.

Not checked: the strike contract's code was summarised by a search, not re-read line by line; `game-masters-guide` was
not searched; the spellcraft record's citation handles were not reopened (the record says so); no browser run of any
live game.
