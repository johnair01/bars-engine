# Spec: Dreamsmith 001, a branching recursive cultivation graph that inherits the Ontology Game

**Status:** draft for Wendell's look. Docs and a reference trace only; nothing in `src/`, `content/` or the database
changes. **Revision read:** bars-engine `366da5a` (the Ontology Game files are unchanged from there to `b66e6db8`).
**Tickets:** `cmx6t3j5901omi0pdmu47psmq` (inherit recursive priors), `cmx6t5kxn01oni0pd1zq10cgv` (Metal
satisfaction verification), `cmx6tezx101ori0pd55hc9ewi` (belief points toward feeling). Stays consistent with
`cmx6t731e01opi0pdm7o0e311` (neutral Metal is Fear) and with the privacy ticket `cmx6svkw801oki0pdpol6ydj7`.
**Parent:** P0 Dreamsmith ticket `cmx6t0ghq01oli0pdgbqdqh86`. The work API answers 404 for it and no lane listing
holds it, so this kit could not read the parent's brief. It builds no kernel of its own; it describes the graph the
parent's kernel would run and leaves the kernel to the parent.

## The ask

> "Yes branching recursive cultivation graph based on reusable priors. Also connect this to the ontology game in bars
> engine. This flowed in a way that was similar to that" (Wendell, chat, 2026-12-02)

> "Yes let's do wonder and excitement as potential satisfaction states for fear. Let's do that verification"
> (Wendell, chat, 2026-12-02)

> "They SHOULD be pointing to wonder. The satisfied theme and belief is separate from the satisfied feeling. The
> ontology game never got that far before I stopped working on it" (Wendell, chat, 2026-12-02; quoted as saved,
> where the saved text reads "that's far")

> "Neutral fear is just fear. It's job is threat detection" (Wendell, chat, 2026-12-02, ticket `cmx6t731e`)

## Purpose

A player works one feeling thread at a time. Each thread can end at a crossroads that offers several next moves, and
one of those moves can carry the player back into an earlier open thread and then return. Dreamsmith keeps the
Ontology Game's flow and adds one thing it never had: what the player has confirmed before (their private BARs)
decides which moves are open and in what order. The same confirmed past and the same choices always give the same
crossroads.

## What the Ontology Game already does (audit at 366da5a)

The audit separates built code from draft intent. Line numbers are `content/ontology-game/game.jsx`.

**Built and running (code):**

| Piece | Where | What it does |
|---|---|---|
| Thread spine | `phase1` → `phase2` → `phase3` → `phase4` → `phase5` → `phase5-result` (2208–2343) | Body location, channel, altitude lens, belief stem, hold, "did it shift" |
| Felt landing | `handlePhase5StateConfirm` (2351) | The player reports `dissatisfied`, `neutral` or `satisfied`; nothing assumes it |
| Naming card | `phase5-name-claim` (2365), `closeNamingCard` (2372) | Only after `satisfied` and never in Demo Mode; "Not now" leaves no trace |
| Crossroads | `phase6`, `afterThreadResolved` (2390), multiplicity check, recheck of deferred threads | The branch point |
| Branches | `handleFlowForward` (sheng), `handleTempering` (ke), `handleGoDeeper` (level-2 stems), branch to a new channel, defer, recheck | Alternate paths out of one thread |
| Routing table | `routingTable` (2510) | sheng: dissatisfied→neutral→satisfied; ke: anything short of satisfied stays dissatisfied |
| Recursion | `blockStack` with `depth`, `returnFromBlock` (2115–2168) | A block opens a nested step and returns to the step it came up on |
| Dead end | `handleFlowLocateNoCharge` (2567) | No charge in the next channel returns to the crossroads and marks the move a dead end |
| Pause, stop | `handlePauseHere`, `handleResumeFromPause`, `handleStopHere` (2989–3012) | Pause returns to the exact phase; stop for distress marks the exit |
| Cross-session priors | `mergeChannelsSatisfied`, `mergeOpenThreads` (993–1018) | Lit channels never go dark; a deferred thread stays open until that exact channel and lens later land satisfied |
| Claim export | `encodeClaimCode` (938), `src/lib/ontology-game/claim-code.ts`, `src/actions/ontology-claim.ts`, `/claim` | `OAG2.` code, decoded again on the server, one private `CustomBar` per claim, idempotent |
| Measures | `src/lib/ontology-game/claim-measure.ts`, `src/app/admin/ontology-claims/page.tsx` | Named rate, recurrence, lens agreement; deterministic |

**Draft intent, not code:**

- `tasks.md` of `ontology-game-bar-claim` still shows T1 to T6 unchecked, although commit `75f5f564` (2026-11-21)
  built all six. The checklist is stale, not the code.
- The claim spec says the decoder refuses "polarity other than satisfied". A `k` row carries no polarity field, so
  there is nothing to refuse; every decoded claim is satisfied by construction.
- T4's check ("vitest on the action with the local database; carrying twice writes once") has no test in the repo.
- Priors never change what the game offers. `openThreads` and `channelsSatisfied` are shown at entry and light the
  wheel, but no branch is opened, closed or reordered by them. That is the gap Dreamsmith fills.
- Excitement as a Metal satisfaction exists only outside the game (see Metal below). The game names Wonder alone.

**Other kernels read:** `src/lib/alchemy/alchemy-graph.ts` (polarity labels: Metal dissatisfied `anxiety`, neutral
`Fear`, satisfied `excitement` with aliases `courage`, `wonder`, `openness`), `src/lib/coaching/unpacking-walk.ts`
(the unpacking walk's fear satisfaction is `excitement`), `src/lib/quest-grammar/lexicon.ts` (maps `wonder` and
`excitement` to Joy). The store records `records/emotional-state-engine` and `records/build-order-emotional-engine`
are cited by the claim spec; this session had no reader for store records and did not open them.

## The graph

The picture is `branching-graph.png` beside this file. Its source is `branching-graph.html`.

- **Shared ontology, versioned.** Channels, polarities, altitude lenses, sheng and ke, the routing table, polarity
  labels and the list of satisfied expressions. Neutral Metal is Fear, whose job is threat detection. A change makes
  a new version; old traces name the version they ran on.
- **Shared recipe, versioned.** The nodes (locate, channel, lens, belief, hold, confirm, name, harvest, crossroads,
  done), each branch's base weight and the stems. A reviewed variation becomes an alternate in the next version and
  never edits the current one.
- **Private player priors.** Each prior is a BAR the player owns: a `claim` (a named satisfied sentence), or an
  `awareness`, `experience` or `insight` harvested whatever the outcome. A prior is `proposed` until the player
  confirms it. Only confirmed priors count.
- **Eligibility.** "Return to an open note" is open only when a confirmed unresolved prior sits in another channel.
  "Go deeper" closes at depth 2. Proposed priors open nothing.
- **Ranking (a council draft, not canon).** Base weight, plus 2 for each confirmed unresolved prior in the branch's
  target channel, plus 1 when that channel holds no confirmed claim. Ties break by name. The look row asks whether
  this rule is right.
- **Feedback.** The player's own reports are the only inputs that move the graph: shifted or not, the landing,
  the named sentence, what was felt, and whether to keep a note.
- **Recursion.** A return or a deeper move pushes the current thread, runs the new one a level down, and comes back
  to the same crossroads, the way `blockStack` already does.
- **Stop and resume.** State is plain data. A paused graph accepts only resume, and resumes on the same path.
- **Bounded AI.** One slot only: the wording of a belief. AI may change words, never channel, polarity, eligibility
  or ranking. Every response is captured with a hash. Replay reads the capture and never calls a model. An error or
  out-of-bounds text falls back to the game's own sentence. With no AI the game is whole.

### Named claims and harvested BARs stay apart

A **claim** says: this thread landed satisfied, and the player pressed this sentence. It carries
`(channel, polarity: satisfied)`, the lens worked and the altitude named. An **awareness, experience or insight** BAR
says: the player noticed this and chose to keep it. Its outcome may be `unresolved`, and an unresolved note is what
opens a later return. Neither kind stands in for the other, and the claim measures read claims only.

### Altitude lenses are not GM face operations

The game's `selectedFace` holds an altitude (magenta to teal). The six Game Master faces (Shaman to Sage) are council
operations. They share colours, but the graph keeps them as two fields and never derives one from the other
(`ontology/v0.1/QUICKSTART.md`: "A shared archetypal name does not merge altitude, runtime role, player identity,
review discipline, or council lens").

## Metal satisfaction: Wonder and Excitement

**What the record holds at 366da5a:**

| Source | Metal satisfied |
|---|---|
| `content/ontology-game/game.jsx` `SATISFIED_NAME`, `src/lib/ontology-game/claim-code.ts` | Wonder |
| `.specify/specs/ontology-game-bar-claim/spec.md` | Wonder |
| `.specify/specs/allyship-deck/sources-synthesis.md` (lines 64–66, 225) | Wonder supersedes the earlier Excitement |
| `src/lib/alchemy/alchemy-graph.ts`, `public/dojo/grammar.js` | label `excitement`, alias `wonder` |
| `src/lib/between/crops.ts` | `Wonder-Excitement` |
| `src/lib/coaching/unpacking-walk.ts`, `src/lib/quest-grammar/unpacking-constants.ts`, `elements.ts` | excitement |
| `src/lib/bars.ts` attunement options | `Momentum (Excitement)` |
| `src/lib/quest-grammar/lexicon.ts` | `wonder` and `excitement` both map to **Joy** |

**Rule.** The satisfied expression is its own list, apart from `(channel, polarity)`. For Metal the list holds Wonder
and Excitement. The player confirms either, both or neither, or uses their own words. A legacy claim keeps its title
(Wonder) and is not given a reported feeling it never had. Nothing is renamed across the repo.

**Five fields, kept apart (ticket 3).**

1. Satisfied theme: what the stem says is true (`SATISFIED_SENTENCES.fear[lens]`).
2. Satisfied belief: whether the player recognized it as true for them: yes, partly or no.
3. Intended feeling: where the stem points. All six Metal satisfied stems point toward Wonder, by his ruling. Only
   magenta says the word. This is design intent and never evidence.
4. Reported feeling: what the player says they felt. The only feeling evidence.
5. Developmental capacity: not inferred from any single thread. The field stays empty.

**Excitement-directed beliefs.** None exist in the game. The kit keeps the Wonder stems as they are. Excitement
candidates are listed in `plan.md` as council drafts only; adding any to the game is canonical prose and waits for
him.

**Ambiguous Joy words.** The lexicon would read "wonder" or "excitement" as Joy. Dreamsmith takes the channel from the
thread's structure, never from free words. Free words may only propose an expression, which the player confirms.

## Privacy

Every prior is private by default and follows the privacy ticket's rule: a player may let an admin see their BARs,
and only data that does not identify them. The reference view refuses without a grant and, with one, shows kind,
channel, lens, named altitude, outcome and expression, never words or ids. **Finding:** the built admin page
`src/app/admin/ontology-claims/page.tsx` lists every player's claim measures under their player id with no grant. It
shows no words, but it does not meet that rule. This kit changes no production code; the fix belongs to the privacy
ticket's build.

## User stories

- **I come back to what I left open.** A player with a confirmed open Joy note finishes a Fear thread and sees
  "Return to the Joy note" among the moves, near the top. Accept: demonstration 2 and 3.
- **What I have not confirmed does not steer me.** A note the game proposed from my words changes nothing until I
  confirm it. Accept: demonstration 2.
- **I can name Wonder, Excitement, both or neither.** Accept: demonstration 7.
- **Recognizing a sentence is not feeling it.** Accept: demonstration 8.
- **I can stop and pick it up again.** Accept: demonstration 4.
- **No AI is needed.** Accept: demonstration 5.

## Requirements

- FR-1 The same ontology version, recipe version, confirmed priors, state and input give the same next state and
  ranking.
- FR-2 Proposed priors never change eligibility or ranking.
- FR-3 A return and a deeper move come back to the crossroads they left.
- FR-4 A paused graph accepts only resume.
- FR-5 AI may fill only the belief-wording slot, within 200 characters on one line; anything else falls back.
- FR-6 Replay uses captured responses and never calls a model.
- FR-7 Promotion makes a new recipe version and needs an accepting review.
- FR-8 Channel and polarity never come from free words.
- FR-9 Legacy `OAG2.` claims decode and stand as confirmed claim priors with no reported feeling.
- FR-10 Admin views need a player grant and never carry words or ids.

## How we will know it failed

A player is steered by a note they never confirmed; a Metal "satisfied" is counted as Wonder felt when the player
only recognized the sentence; a replay calls a model; Excitement silently replaces Wonder anywhere.

## Definition of done (for this docs round)

`npx tsx .specify/specs/dreamsmith-001/reference-trace.ts` passes its twelve demonstrations; `verification.md`
reports the existing tests; the look row with the picture is on the board.
