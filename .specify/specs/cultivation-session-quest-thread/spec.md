# Cultivation Cardcraft 002: session exit and the quest-to-campaign handoff

Ticket cmx6dj9hm01jbi0pdt75ug0di. Store records `cultivation-session-quest-thread-001` and
`cultivation-to-campaign-bridge-001`. Wendell, on Cardcraft 001: "Ok it's great. I took the moves and generated the bars
but there's no way to leave the screen or say that I'm done or capturing the whole thing as a quest thread", then "Yeah
these get us to moves but they don't leave us with quests or a campaign".

The amended spec kit the ticket names was not in the board store, the live files or either repo when this thread
looked (2026-12-02). This kit is written from the two records, which carry its plan and tasks.

## Three things that are not the same

1. A practice is finished when the player keeps its BAR (`saveBar`, explicit yes). Unchanged.
2. A session ends when the player says Done for now (`endSession`). The creation stays open. Nothing is minted,
   certified, closed or completed.
3. A quest or creation is complete only by existing criteria and evidence: `certifyAction` then `closeCreation`, both
   explicit. Unchanged, and nothing in 002 calls them.

## Gate 1: Done for now

- A Done for now button is on every scene once a creation exists, before any round and after a kept BAR.
- The preview shows the intention, the moves of this session, the BARs kept and their simulated vibeulons, an optional
  "what did this add up to" and next step, and Continue or Done.
- Unfinished words (an open practice, a reported round not yet kept, or unsaved picks on screen) need the player's
  choice: keep them for next time or let them go. Done refuses until they choose. A kept BAR is never touched.
- Standalone, Done returns to the creations list; a child returns to its parent. There is no pretend world.
- Resume opens the same creation where it was left, puts a kept draft back, and replays no saved round.
- The thread is private and in order: sessions, then events (answers, rounds, reports, BARs with mint ids, children,
  draft choices, quest drafts), the synthesis and next step. It says "Unassigned creation thread" while no real quest
  id exists. `publicView` carries ids and kinds, never words.
- Saves: key `cultivation-cardcraft-v3`. A v2 save in the same browser and on the same site is copied in once and
  upgraded; the v2 key is only read. Rounds from before sessions show as "before sessions were kept"; no session is
  invented for them. A save on another site or device is not reachable and is not claimed.

### Adapter exit contract

`mount(root, { ..., returnTo, onExit, campaign, now })`. On Done the card calls
`onExit({ reason: 'done_for_now', creationId, parentId, sessionId, returnTo })`, with `returnTo` exactly as the adapter
passed it (scene, pose, camera, target, hand state). Returning `true` means the adapter has taken the player back; the
card then draws nothing. `sessionId` is null when the visit recorded nothing. `?adapter=echo` on cardcraft.html checks
the contract with a fixture returnTo. No world adapter is wired in this change (the village belongs to other threads).

## Gate 2: a quest from kept BARs

Audit (2026-12-02):
- `docs/architecture/bar-quest-generation-engine.md` stages exist in `src/lib/bar-quest-generation/` but every write
  path is a server action needing a session; proposal review and publish are admin-only (`src/actions/quest-proposals.ts`).
- The only player path, `growQuestFromBar` (`src/actions/bars.ts`), mints an active quest at once and sets no
  `campaignRef`. That breaks "no completion, mint or assignment from insight", so 002 does not call it.
- The quest grammar compiler (`compileQuestCore.ts`) is pure but built for the six-beat onboarding arc; the record
  says not to force that arc onto a personal goal.
- Campaigns attach by `CustomBar.campaignRef`; membership is checked server-side (`InstanceMembership`). No public API
  lets a static page see or join one.
- The village 005a forge (`recall`, `forgeDraft`, `acceptForge`) lives only in the board's live files, not in the repo.

So 002 keeps the draft in the existing `QuestProposal` row's fields and adds no table: `draftQuest` takes the player's
explicit yes, goal, an observable criterion (`completionConditions[0]`), one of the five basic moves
(`PersonalMoveType`), an optional domain, where it came from (opening, reservation, learning, aligned action) and the
source BAR ids. It joins the campaign the surface passes in (verified by the surface) or the creation's local draft,
labeled as local. A second draft can name the first as related, which is not a step order. `proposalRowOf` gives the
row a server could take later; nothing sends it.

Gaps that block a real attachment (reported, not built):
1. Cardcraft BARs live in the browser, so a proposal's `barId` names no `CustomBar`.
2. No authenticated endpoint accepts a player's draft proposal without minting it.
3. No endpoint tells a static page which campaigns the player belongs to.
