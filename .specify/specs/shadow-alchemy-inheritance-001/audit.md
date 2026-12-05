# Shadow Alchemy Inheritance 001: canonical ontology audit

Ticket: `cmx6z7a6v01pui0pd3gf3ib6a` (council work queue, lane claude), claimed 2026-12-03.
Ruling it rests on (chat, via ChatGPT, 2026-12-03 03:09 UTC): "Create and route Shadow Alchemy Inheritance 001 — Canonical
Ontology Audit. Use the two published research records, Spec Kit, independent discovery and a synthetic playable proof.
Audit existing work before invention. No private data, paid work or production changes."
Status: audit and design only. Nothing in `src/`, `prisma/` or production changed. Implementation waits on review.

Paths are relative to `bars-engine/` unless they start with `council:` (the `six-faces-council` repo) or `store:` (the
Council store, `records` collection). Line numbers are from `main` at 2026-12-03.

## 1. Discovery log (independence)

Discovery ran by ordinary language before any id was used. Both expected records surfaced on the first query.

| # | Tool | Query | Result |
|---|---|---|---|
| 1 | `search_research` | `shadow alchemy playbook` | rank 1 `shadow-alchemy-foundational-playbook-001` (0.79), rank 2 `shadow-alchemy-bar-registry-001` (0.57) |
| 2 | `search_research` | `registry of research BARs shadow` | rank 1 `shadow-alchemy-bar-registry-001` (0.75), rank 2 the playbook (0.31) |
| 3 | `read_rows` (records) | the two ids found above | both read whole; registry lists 001–067 |
| 4 | `search_research` | `dreamsmith` | no Dreamsmith record; only cross-references in `unpacking-resolution-009` to tickets |
| 5 | `search_research` | `relational shadow engine` | no record by that name; nearest `between-space-geometry-between-us-004` |
| 6 | `find_records` | `unpacking resolution` | records 001–009 of the Unpacking Resolution strand, plus shared cultivation v0.1 and v0.2 |

The fallback (id-assisted retrieval) was not needed. Repo search ran through four read-only searches across
`bars-engine` and `six-faces-council`; every citation below that carries weight was re-read by hand (section 6).

## 2. What the two records say, sorted by authority

| Class | Content | Where |
|---|---|---|
| Creator ruling | Each interior inhabitant can develop through all six altitudes (Shaman → Sage). Faces present the levels; they do not flatten them. Keep facilitator face, inhabitant structure, function, emotional state, capacity and move apart. Development is distributed; no hierarchy of worth. Never infer altitude from one response, from satisfaction or from AI classification. | playbook, "CREATOR RULING" |
| Creator ruling | All 67 registry ids confirmed for research inheritance, not as runtime canon or minted BARs. | registry, line 1 |
| Source-derived research | Big Mind (Genpo Roshi, supplied transcript; chapter divisions editorial) and Lorna Johnson's Shadow Alchemy Tool (2019): permission, functional inquiry, specificity, recursion, compassion, latent capacities. | playbook, "Sources" |
| Adaptation (council synthesis) | Recipe library of nine recipes; compassionate questcraft sequence; Yellow Brick Road (Follower/Seeker); "Shadow Alchemy specializes the six World-level powers rather than introducing a seventh". | playbook |
| Rejected from sources | Forced submission, guaranteed healing, energetic illness claims, automatic dismissal of protective beliefs. | playbook, "Sources" |
| Unverified hypothesis | Holonic analogy (interior / interpersonal / collective); cross-inhabitant capacity transfer; any named example of a developmental expression; registry titles 001–0xx not checked against original chapter messages. | playbook; registry |
| Proof status | Conversational discovery only. Real enactment, lasting change, independent replay, deterministic implementation and developmental advance are unverified. | playbook, "PROOF STATUS" |

## 3. Capability matrix

E = exists and wired; C = composable from existing parts; X = extension of an existing entity needed; G = gap.

| Need from the playbook | Class | Evidence | Reuse decision |
|---|---|---|---|
| Inhabitant (a perspective the player recognizes) | X | `prisma/schema.prisma:1107-1142` `Daemon` has `voice`, `desire`, `fear`, `channel`, `altitude`, `innerWorkDigest Json?`, `promotedToPlayerId`; canon roster `council:council/daemons/daemons.yaml:7` (Protector) to `:348` | Use `Daemon` plus the `daemons.yaml` roster. Add no `Inhabitant` model. |
| Function (its job) | E | daemon `aim` in `daemons.yaml`; Big Mind "its job, what it protects the self from, how it is thanked" `content/ontology-game/bigmind/DESIGN.md:35`; `NpcConstitution.function` `schema.prisma:3627` | Read function from the roster; store the player's own words in `innerWorkDigest`. |
| Desire beyond function (registry 044) | E | `Daemon.desire` `schema.prisma:1123` area; unpacking q1 "What experience do you want to create?" `src/lib/quest-grammar/unpacking-constants.ts:44` | Reuse field and question. |
| Emotional ecology | E | 5 channels × 3 states, `council:schema/move-table.json:3`, copy `src/lib/quest-grammar/move-table.json`; Metal neutral = Fear `src/lib/alchemy/alchemy-graph.ts:72-74`, `src/lib/alchemy/wuxing.ts:9-13` | One EA cell (channel, state) per inhabitant. |
| Reservations and referents | E/C | q6 "What reservations do you have about your creation?" `unpacking-constants.ts:49`; typed referents (good enough, worthy, belong, significant, ready, capable) `store:unpacking-resolution-006-belief-referents` | Reuse q6 options; referents stay candidate, player-confirmed, with none/other. |
| Compassion dialogue (two movements, registry 031) | G | Only copy, `src/components/nursery/NurseryRitualFlow.tsx:68`. Player-authored two-voice thread exists: `src/components/clean-up/ThreeTwoOnePasses.tsx:11,24` (`Voice = 'me' \| 'it'`) | Build a small deterministic step on the two-voice pattern; system never voices the inhabitant (as in `src/components/clean321/Clean321Flow.tsx:15-17`). |
| Encounter / permission ("May I speak to…") | E (client only) | `content/ontology-game/bigmind/DESIGN.md:8,31,102-114` (three permissions, refusal path); saved to `localStorage` `oag.bigmind.v1` (`:59`) | Reuse the permission script and refusal path; it has no server state, so the proof keeps state in the reducer. |
| Credible experiential evidence | C | `CustomBar.evidenceKind` `schema.prisma:378`; ontology claim `evidenceKind: 'self-named'` `src/actions/ontology-claim.ts:53` | Evidence is the player's named observation; never inferred. |
| Smallest meaningful quest | E | part quest life → land → check-in `src/lib/npc-from-321/part-quest.ts:2-5`; actions `src/actions/npc-from-321.ts:51,103,139,162` | The guardian's adventure is a part quest with a shared-responsibility step. |
| Return and reassess (registry 060) | C | `checkInPart` `src/actions/npc-from-321.ts:162`; `MoveAttemptStatus` in charge metabolism | Return is a required step; outcome may be mixed or none. |
| Optional BAR confirmation, no auto-mint | E | `keepOntologyClaims` `src/actions/ontology-claim.ts:16-75`: only after "Keep these", `visibility: 'private'` (`:54`), idempotent, no mint | Copy this path. Do **not** go through `createCustomBar` (it mints, see contradictions). |
| Six moves / 30 operations / 4 domains | E | `src/lib/allyship-deck/move-library.ts:30-36,45-52,62-67`; `.specify/specs/allyship-deck/move-library-core-rules.md:13` ("5 Basic Moves × 6 Operations = 30") | Tag each recipe step with (move, operation, domain) from this table. |
| Developmental altitude per inhabitant | G (by design) | Face → altitude: `council:council/faces.yaml` (62, 93, 109, 134, 156, 173); `src/lib/skill-registry.ts:31-38` `FACE_ALTITUDE`; `Player.gmFaceLevel` `schema.prisma:95` unread by any code; ontology requires scope and evidence `council:ontology/v0.1/source/design-ontology-v0.1.yaml:107,112-113,1285-1291` | The proof stores no altitude. A developmental *invitation* names a face as a lens; it never writes a level. |
| Polarity integration | C | `src/lib/polarity/standing.ts:1-12` (code, no UI); `council:docs/polarity-method.md:11` | Out of the first proof; recipe stays listed as available. |
| Thought strings / triangles | C | `src/lib/alchemy/thought-string-triad.ts:15-114` (anchors `proposed\|confirmed\|declined`, `:25`); `.specify/specs/triangle-workshop-m1/spec.md:10-11` ("positions as functions, not villains") | Borrow the proposed/confirmed/declined anchor states for referents. |
| 3-2-1 | E (six UIs) | `Clean321Flow.tsx:4`, `ThreeTwoOnePasses.tsx`, `Shadow321Form.tsx`, `src/app/shadow/321/Shadow321Runner.tsx:727`, `src/components/nursery/ThreeTwoOneDialogue.tsx`, mtgoa day 8/13; `Shadow321Session` `schema.prisma:780` | Not touched. The proof does not add a seventh. |
| Ontology Game | E | `content/ontology-game/`, `src/lib/ontology-game/claim-code.ts:1`, `.specify/specs/ontology-game-bar-claim/spec.md` | Reuse its claim discipline. "Recursive priors" appears nowhere in code; nearest is `mergeChannelsSatisfied(prior, …)` in `content/ontology-game/game.jsx:987-1013`. |
| Dreamsmith | G (tickets only) | Tickets `cmx6t0ghq01oli0pdgbqdqh86`, `cmx6t3j5901omi0pdmu47psmq`, `cmx6t5kxn01oni0pd1zq10cgv`, `cmx6tezx101ori0pd55hc9ewi`; referenced in `store:unpacking-resolution-009-embodied-cultivation` | No code to reuse. Coordinate, do not overlap. |
| Relational Shadow Engine | G | Not in either repo, git logs or the store. Nearest: `src/actions/between-people.ts:2-5`, `NpcRelationshipState` `schema.prisma:3720`, `store:between-space-geometry-between-us-004` | Out of scope; name it a gap. |
| Character / NPC / voice models | E | `NpcConstitution` `schema.prisma:3627` and family; Giacomo `src/components/world/GiacomoNpcModal.tsx:14`; voice desk `.specify/specs/voice-desk/spec.md:1` (authorial voice, low reuse) | Inhabitant is not an NPC. Promotion path (`Daemon.promotedToPlayerId`) is untouched. |
| Provenance | E | `CustomBar` `parentId`/`rootId`/`sourceBarId`/`source321SessionId`/`plantSnapshot`/`strandMetadata` `schema.prisma:326-399` | BAR confirmation writes `strandMetadata = {strand:'shadow-alchemy', registry:[…], fixture, seed}`. |
| Privacy | E (scattered) | private defaults `src/actions/create-bar.ts:80,499`, `BetweenPrivate` `schema.prisma:5373`; P0 ticket `cmx6svkw801oki0pdpol6ydj7` has no readable body | Everything private; proof writes nothing persistent. |
| Shared 2D/3D backend | G (pending) | Contract `store:shared-bar-cultivation-contract-v0-1` and `store:shared-cultivation-promotion-implementation-001` (FR1 "one versioned shared state/reducer"); code in **open, unmerged** bars PRs #1103 and #1104; parity gate `store:cross-surface-parity-gate-001` | The proof is a pure reducer shaped to that contract so it can move into it; no third runtime. |
| Deterministic replay | E | `src/lib/founder-demo/scripted-run.ts:123-135` mulberry32, test `src/lib/founder-demo/__tests__/scripted-run.test.ts:7` | Reuse the seeded synthetic-run pattern. |

## 4. Contradictions found

1. **Grow Up and the vertical axis.** `FOUNDATIONS.md:62`: "The WAVE move 'Grow Up' is a *horizontal* in-the-moment
   capacity/lines move, not vertical altitude." `.specify/specs/allyship-deck/move-library-core-rules.md:9`: "Grow Up *is*
   Level Up." `council:canon/spiral-turns.md:12` (his ruling, 2026-11-29) keeps the six faces as the stage ladder.
   The playbook's ruling sides with the faces. The proof uses Grow Up as a capacity move and never as a level change.
2. **Faces as operations or levels.** `move-library-core-rules.md:58` ("The Faces are operations") against
   `FOUNDATIONS.md:64` (altitude levels). The ontology treats them as separate namespaces sharing keys
   (`design-ontology-v0.1.yaml:110-132,1285`). The playbook's ruling agrees with the ontology: facilitator face ≠
   developmental structure.
3. **"Altitude" means two things.** Face ladder in `faces.yaml` and `FOUNDATIONS.md`; dissatisfied/neutral/satisfied in
   `Daemon.altitude` (`schema.prisma:1124` area), `AlchemyPlayerState.altitude` (3485),
   `src/lib/daemon-move-system/types.ts:7`. The spec below writes **EA state** for the second and **developmental
   structure** for the first.
4. **Four moves or five.** Unpacking uses four: `unpacking-constants.ts:35`
   `MOVE_OPTIONS = ['Wake Up', 'Clean Up', 'Grow Up', 'Show Up']`; also `movesGMPacket.ts:57`,
   `choice-privileging-context.ts:32`, `AlchemyPlayerState.waveMove` (`schema.prisma:3488`), `FOUNDATIONS.md:112`.
   Five elsewhere: `FOUNDATIONS.md:33`, `src/lib/quest-grammar/types.ts:128-129`, `move-library.ts:30-36`. This is the
   "four-move unpacking discrepancy" the playbook names. The proof uses all five and does not edit unpacking.
5. **"Single canonical 3-2-1".** `Clean321Flow.tsx:4` claims it; `src/lib/coaching/three-two-one.ts:5-7` points at
   `ThreeTwoOnePasses`. Four more flows exist.
6. **A BAR mints by default.** `src/lib/economy/bar-mint.ts:4` (ruling `ee-bar-mint-stake`: "making a BAR mints one
   vibeulon to its maker") is called from `src/actions/create-bar.ts:296,676`. The playbook and cultivation contract say
   "no automatic mint". The two agree only if the optional BAR avoids `createCustomBar`; `keepOntologyClaims` already does.
7. **Auto-created BARs.** `persist321Session` (`src/actions/charge-metabolism.ts:87-94`) makes a witness BAR on most 321
   outcomes without the player confirming. `persistBarInTransaction` (`src/lib/alchemy-engine/bar-production.ts:334`)
   sets no visibility, so its BARs fall to `@default("public")` (`schema.prisma:305`). Neither is in the proof's path;
   both conflict with private-by-default and belong to the P0 privacy ticket.
8. **Element casing.** `Daemon.channel @default("METAL")` against lowercase emotion channels in `AlchemyPlayerState`.
   `EmotionChannel` is typed three times (`emotional-alchemy/types.ts:25`, `charge-quest-generator/types.ts:8`,
   `transformation-move-registry/types.ts:28`).
9. **Polarity spec status.** `.specify/specs/bar-intake-polarity-decks/spec.md:4` says "build not started" while
   `src/lib/polarity/standing.ts` and `challenger-deck.ts` exist.

## 5. Overlapping tickets and specs

| Item | Overlap | Decision |
|---|---|---|
| Dreamsmith 001 and its three verifications (tickets above) | recursive lived action, belief → feeling | Do not overlap; the proof reads Metal neutral as Fear per `alchemy-graph.ts:72-74`. |
| Wake Up — Unpacking Resolution 001 (`cmx6r2rs901o4i0pd9dtkcxvw`) | reservations, referents | Reuse q6 and the referent types; leave scoring to that ticket. |
| P0 private-by-default (`cmx6svkw801oki0pdpol6ydj7`) | privacy | Proof is stateless; contradictions 6 and 7 are handed to it. |
| Cross-Surface Inheritance 001 (`cmx6h3w4t01l7i0pd3tsti8kg`) | shared backend | Proof waits on, and shapes itself to, the shared contract. |
| Shared cultivation PRs #1103, #1104 (open) and Promotion 001 | shared reducer | The proof's reducer is a fixture for that core, not a rival. |
| `.specify/specs/npc-from-321` (council repo), `321-*`, `ontology-game-bar-claim`, `daemons-inner-work-collectibles`, `daemon-move-system`, `triangle-workshop-m1` | parts, daemons, claims | Reused as listed in section 3. |

## 6. Hand checks

Re-read on `main` by this session: `unpacking-constants.ts:35,43-49`; `schema.prisma:95,305,1107-1142`;
`bar-mint.ts:4`; `ontology-claim.ts:50-58`; `scripted-run.ts:123-126`; `FOUNDATIONS.md:62`;
`move-library-core-rules.md:9`; `council:canon/spiral-turns.md:12`; `bigmind/DESIGN.md:8-10`. Bars PR state read
from GitHub: #1159 merged (First Tree), #1103 and #1104 open.

Not checked: `game-masters-guide` and `mtgoa-manuscript` were not searched; registry titles were not compared with the
original chapter messages (the registry itself says so); the P0 privacy ticket body could not be read; `NpcProfile.altitude`
and `FamilyAltitudeCommitment.altitude` value sets were not read.
