# Plan: Elder book quest — the Elder on the map, the note that becomes a BAR

Answers the spec in [`spec.md`](./spec.md). Phase order is the build order; each phase is useful alone.

skills: design-ontology, six-faces, primitives, brief-master, scout
skipped: intake_check - the intake was checked and signed 2026-11-29; this plan re-runs nothing from it
skipped: better - the intake's better check ran with it; the plan adds no new ask to better-check

primitives: style the sect pixel style kit (`public/wa/heaven-sect/sect-base.json`, 16x32 cells, outline #141b1b); mechanics progression-practice-based-growth, narrative-service-as-response (canon, no new mechanic); ontology Character (the Elder), Encounter (the offer), Rule (accept first)
footing: the spec's record — his rulings of 2026-11-28, the first-hour review, the board's quest read of 2026-11-28, and the four clarify answers of 2026-12-01; code read 2026-12-01 (dojo.js, quest-payout, room-token, book-quests, heaven-quest-bar)
tier: one slice, one Elder, one quest, one panel; no reward economy, no second Elder
scout: reuse before a build — `src/lib/wa/room-token.ts` + `player-lookup.ts` (identity), `src/lib/wa/quest-payout.ts` (CORS + route shape), `src/lib/mcp/book-quests.ts` (quest read, shared server-side, FR-004), `src/actions/heaven-quest-bar.ts` (BAR creation shape), `gen_sect.py` + `wa_export.py` + `check_assets.py` (map contract), `dojo.js` (script shape). Nothing new is invented that these cover.

## How identity reaches the panel (FR-001, FR-003, FR-005)

The panel is a bars-engine page opened over the map. The session cookie (`bars_player_id`) is Lax and likely will
not arrive inside the WorkAdventure frame, so the primary identity is the one the dojo payout already proves:
`WA.player.userRoomToken`, a JWT the box signs, verified by `WA_ROOM_TOKEN_SECRET` (`room-token.ts`). The map script
appends `?waToken=<jwt>` when it opens the panel. Every `elder-quest` route accepts either that token (Bearer or
`x-wa-token` header) or the session cookie; a guest is `authenticated: false` and still reads the offer (FR-005).

FR-003's cookie test still runs before any demo, as written: open the panel from the world as a signed-in player and
as a guest and record whether the cookie arrives. The token path is the fallback the spec already named, so either
result lets the build stand; the result goes in the pull request.

## Phase 1 — data: the link record and her lines (FR-009, FR-012)

1. `src/lib/wa/elder-quest.ts` holds the link record (`elder-shaman` → book `alter-ego-effect`, quest title
   "Embodiment Exercise") and the offer builder: read the book's active quests through the same query the MCP
   `book_quests` tool uses (the query code in `src/lib/mcp/book-quests.ts`, imported, not re-fetched over MCP — FR-004);
   the quest id resolves at read time; a title-only fallback if the id is archived; `offer: null` when no active
   quest matches (FR-013).
2. `public/wa/heaven-sect/elder-lines.json` holds her lines, first visit and return, draft two, marked
   `"placeholder": true` (FR-009). The server reads this file at request time; no model call.

## Phase 2 — the three routes (FR-004, FR-005, FR-013, FR-014, FR-017, FR-019)

`GET /api/wa/elder-quest` (offer + accepted + character flags; 401 keeps `{offer}` readable),
`POST /api/wa/elder-quest/accept` (claim: a `PlayerQuest` row keyed to the quest's CustomBar id, the existing
player-quest shape, status `assigned`), `POST /api/wa/elder-quest/note` (a private BAR owned by the player, linked to
the quest through `plantSnapshot.source`/`questId`, text unchanged, no fields beyond the note — the shape
`takeQuestBar` already uses, with the player resolved from token or cookie instead of the cookie alone). CORS matches
`quest-payout`'s (the box origin only). Nation/archetype never block (FR-019): the note route requires only a player;
the GET returns `characterIncomplete` for the panel's prompt line.

## Phase 3 — the panel (FR-002, FR-008, FR-015, FR-016, FR-017, FR-018, FR-019)

One page route, `src/app/wa/elder-quest/page.tsx` (client component): the offer card (title, her lines, Accept /
"Read the book's words" / "Not today"), the note box after Accept (also reachable at the "quest list" side, same
panel, since both answers said the box waits in both places and the panel is where the list lives in this slice),
the book's words one tap away, skip always available, and the character prompt as one top line linking to the
creator when the GET says the character is incomplete. A guest's note is held in localStorage through sign-in and
saved when they return (FR-017). Closes back to the map with no navigation away (FR-002: `closeCoWebSite`).

## Phase 4 — the Elder on the map (FR-006, FR-007, FR-008, FR-011, FR-016)

1. `levels/heaven-sect-court.json` gains a `quest` block: the Elder's action square (at `elder-shaman`'s door, inside
   the walk, outside the jitsi meeting zone so standing there never joins a call), and the quest-mark's tile
   placement.
2. `gen_sect.py` writes: one action area `Elder Quest` (role `elder-shaman-quest`), two hidden one-tile layers
   (`questmark`, and its lit state), and the map property `script: elder-quest.js`. Both map checks
   (`wa_export.check`, `check_assets.run_all`) still bite before anything is written.
3. `public/wa/heaven-sect/elder-quest.js`: on init, GET the offer with the room token; show `questmark` while there
   is an offer and this player has not accepted (per-player state in `WA.player.state`, like the dojo's `fh_lit`); on
   entering the action square, an action message names her offer and Space opens the panel (the
   `triggerActionMessage` shape the fork's dojo-era API carries; no banner-spam, one message at a time). She is never
   selectable and appears in no list (FR-011).

## Phase 5 — checks (FR-020, FR-021)

1. Vitest: the offer builder (active/draft/archived/unknown book), save-note (owned, linked, text unchanged), and
   the routes' token/cookie/guest behaviour, mocking Prisma like the existing wa tests do.
2. `check_assets.py` gains the elder-quest check: when a map carries `script: elder-quest.js`, the lines file and
   link record must exist beside it, the elder id must be one of the map's rooms, and the offer title in the lines
   file must match the link record's quest title; any miss fails the generator before it writes.

## Constitution check

| Article | Verdict | Reason |
|---|---|---|
| 1 Questions go to the board | pass | The four clarifications ran the reach test and went to the board (`ebq-note-where-1`, `ebq-character-prompt-1`, `ebq-author-label-1`, `ebq-elder-lines-1`); none asked in chat. |
| 2 The player comes first | pass | Nothing is assigned without Accept; a guest keeps the same readable offer (FR-005, FR-014); the note is never lost (FR-017). |
| 3 Primitives and footing before a decision | pass | The primitives line names the kit, the canon mechanics and the ontology; the footing line names the record. |
| 4 The ontology's hard invariants hold | pass | waymark-walk and progression-practice-based-growth only; no new mechanic enters canon; no energy minted. |
| 5 The cheapest proof first | pass | FR-003's cookie test runs before any demo; the vitest covers the offer builder before any screen. |
| 6 A tool before a build, a reuse before a redraw | pass | The scout line lists what is reused (room-token, player-lookup, quest-payout shape, book-quests query, takeQuestBar shape, gen_sect); nothing is rebuilt. |
| 7 Something to see | pass | tasks.md carries a `proof:` line: the panel and the Elder with her mark, in a look row for the demo. |
| 8 Reserved items stay his | pass | Her final lines and the prompt wording are reserved (spec Reserved items); the build ships draft two marked placeholder and stops before the demo. |
| 9 One session, one piece of work | pass | One Elder, one quest, one panel; the other five Elders, nation translation and community quests are out of scope. |
| 10 Transcend and include, sense and respond | pass | The map exists (included); the Elder gains speech and a kept note (transcended); her response to accept or walk-on answers without gating (respond). |
