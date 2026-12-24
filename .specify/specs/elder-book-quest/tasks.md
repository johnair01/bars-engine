# Tasks: Elder book quest

Ordered, each with the thing that proves it done. `spec.md` is the contract; `plan.md` is why this order.

## Phase 1 — data

- [ ] T001 [claude] The link record and offer builder (FR-012, FR-004, FR-013). `src/lib/wa/elder-quest.ts`:
      `ELDER_QUEST_LINK` (`elder-shaman` → `alter-ego-effect` → "Embodiment Exercise") and `buildElderOffer()` reading
      active quests through the `book-quests` query import. *Done when*: the vitest shows active → offer with the id
      resolved, draft/archived → title fallback per FR-012, no active match → `offer: null` with no error.
- [ ] T002 [claude] Her lines file (FR-009, FR-010). `public/wa/heaven-sect/elder-lines.json`: first visit = draft two of
      `ebq-elder-lines-1`, a return version, both `"placeholder": true`, each line under twelve words, none asking who
      the player is or what they feel, one line inside the offer saying her words were written ahead (FR-010, his C).
      *Done when*: `check_assets.py`'s new check (T007) passes on it, and the offer route serves it unchanged.

## Phase 2 — routes

- [ ] T003 [claude] The three routes (FR-001, FR-003, FR-005, FR-014, FR-017, FR-019). `GET /api/wa/elder-quest`
      (offer, accepted, `characterIncomplete`; guest still reads the offer), `POST /api/wa/elder-quest/accept`
      (PlayerQuest claim, existing shape, no new table), `POST /api/wa/elder-quest/note` (private BAR owned by the
      player, linked to the quest, text unchanged, no fields beyond the note). Token or cookie identity; CORS as
      `quest-payout` has it; all three 401 with the offer still readable where FR-005 says so. *Done when*: the vitest
      shows token → player, cookie → player, neither → guest floor, and the note creates a BAR with the player's text
      byte-for-byte.
- [ ] T004 [claude] FR-020's vitest, named in the PR. Offer builder cases (active/draft/archived/unknown book)
      and save-note cases (owned by the player, linked to the quest, text unchanged). *Done when*: `npx vitest
      src/lib/wa/__tests__/elder-quest.test.ts` is green and named in the pull request.

## Phase 3 — the panel

- [ ] T005 [claude] The panel page (FR-002, FR-008, FR-015, FR-016, FR-017, FR-018, FR-019).
      `src/app/wa/elder-quest/page.tsx`: offer card (title, her lines, Accept / "Read the book's words" / "Not
      today"), the note box after Accept and from the quest-list side, the book's words one tap away, skip always,
      guest note held in localStorage through sign-in and saved on return, the character prompt as one top line to
      the creator when the GET says incomplete, `closeCoWebSite` to return with no navigation away. *Done when*: a
      signed-in player accepts and saves a note that lands as a BAR; a guest's note survives a reload before
      sign-in; no route asks for the note before Accept.

## Phase 4 — the map

- [ ] T006 [claude] The Elder on the map (FR-006, FR-007, FR-011, FR-016). The level's `quest` block, the action
      area at her door (outside the meeting zone), the quest-mark layers, `script: elder-quest.js` on the map,
      regenerated with both map checks biting. *Done when*: `gen_sect.py --level levels/heaven-sect-court.json`
      writes a map `wa_export.check` and `check_assets.run_all` both pass, and the action square is reachable from
      the start (the generator's own reach rule).
- [ ] T007 [claude] The map check extension (FR-021). `check_assets.py` fails when a map with
      `script: elder-quest.js` has no lines file, no link record, an elder id that is not one of the map's rooms, or
      a lines-file offer title that does not match the link record. *Done when*: each of the four misses is refused
      with the file named, and the passing case stays green.
- [ ] T008 [claude] `elder-quest.js`, the map script (FR-007, FR-008, FR-014). On init, GET the offer with the
      room token; show the quest mark while there is an offer and this player has not accepted (per-player state in
      `WA.player.state`, the dojo's `fh_lit` shape); on entering the action square, one action message with Space
      opening the panel; a guest sees the mark and reads the offer. *Done when*: the script is served beside the map,
      makes no model call, and degrades to no mark and no message when the offer is null (FR-013).

## Phase 5 — proof

- [ ] T009 [claude] The checks run and named in the PR: `scripts/local/check.sh` green (vitest includes T004's
      file), the generators green (T006), `check_assets.py` green (T007). *Done when*: the pull request names each
      result.
- [x] T010 [claude] The cookie test result recorded (FR-003). From the world, open the panel as a signed-in
      player and as a guest; record whether `bars_player_id` arrives, in the pull request. *Done when*: the PR names
      both results and which identity path carried each. **Done 2026-12-01**: recorded on PR #1161
      (comment 7326479758). Top-level (the sign-in return path) the cookie arrives and the panel reads
      authenticated; inside the world's co-web iframe it does not (third-party context), and the panel's
      `?waToken=` -> `x-wa-token` path carries identity there instead.
- [ ] T011 [wendell] The look row (Definition of done). A picture of the Elder with her mark and of the offer
      panel, posted as a look (no GitHub link on the row). *Done when*: the look is on the board and answered.
      The panel half went up as `ebq-panel-look-1` (steered, 2026-12-01: the book-to-card translation is the
      redesign strand's row, `ebq-panel-look-3`). The map half is posted as `ebq-hall-look-1` (2026-12-01, pass
      `elder-book-quest-build-1`), picture sha 6d52a757; the seal is his.
- [ ] T012 [wendell] The reserved prose look: her final lines (the return version and any re-voicing of draft
      two) and the character prompt's wording and placement inside the panel. *Done when*: his look is answered and
      the placeholders come down.

proof: the panel open over the map with the Elder's mark showing, a signed-in note landing as a BAR, and the look
row for the demo (FR-003's cookie result recorded beside it)
