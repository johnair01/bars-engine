# Spec: Elder book quest (one Elder offers one book quest on the map)

game: yes
intake: council/callsheets/elder-book-quest.md (the signed copy lives in the council store, collection `records`, docId `elder-book-quest`; this checkout holds the 2026-11-28 draft)

## The ask

> "Let's try with alter ego effect. This is one I'm excited to explore because creating their character is an application of the alter ego effect." (Wendell, 2026-11-28, WorkAdventure thread)
>
> "Before we do this we should have it go through the intake on the council board." (same day; ruled A, "Start the spec", on board row `ebq-spec-1`)

His 2026-11-28 review of the first hour also asked for "NPC quests from admin/books via MCP so the map can assign them to NPCs" and "making BARs in game".

**Who it is for:** the people Wendell shows the sect demo to first, then players of the Heaven sect on `world.masteringallyship.com`. His blocker of 2026-11-26 was working NPCs inside the sect and demos he can show.
**What they feel now, and what should change:** the Elders stand in the Gate Court as sprites and say nothing, and no quest leads anywhere. A player should walk up to one Elder, be offered one body practice in a sect voice, and leave with a note that is theirs.

## Purpose

One Elder on the Heaven sect map offers one approved book quest, and the note the player writes afterward saves as a BAR on bars-engine. This slice is the thinnest path that proves the three missing joins: map to bars-engine, NPC to quest, and quest to BAR.

## Design decisions

| Decision | Choice | Whose |
|---|---|---|
| First quest | Alter Ego Effect, "Embodiment Exercise" (quest `cmwfpca11004ewvc0ga1soamj`, active, growUp, SKILLFUL_ORGANIZING, Pyrakanth, Bold Heart; read 2026-11-28 through `book_quests`). Character creation from the book's first four quests is its own later strand. | position `ebq-quest` (flippable) |
| Which Elder | The Shaman Elder (`elder-shaman`, north-west hall), because the quest works through the body. | position `ebq-elder` (flippable) |
| Wording | The Elder speaks the quest in a sect voice; the book's own wording is one tap away. Waits on the nation translation rules only if he flips this. | position `ebq-wording` (flippable) |
| Sect quests only | NPCs give only sect quests at first; community quests start on the community board; only he or a steward approves a quest into the sect. | Wendell, 2026-11-28 |
| Elders never play | The Elder is never playable, even by guests; her lines are scripted, not model-written, and a sect figure is labelled as one. | Wendell (NPC lines deterministic, 2026-11-25); first-hour pass |
| Accept first | Nothing is assigned until the player presses Accept; walking away costs nothing. | first-hour pass (waymark-walk, "walk on passes any waymark") |
| Medium | 2D, stock WorkAdventure scripting plus a bars-engine panel; no engine fork. | callsheet intake; `wa-sprite-character-link` "Stock WA" |
| No Elder words for faces | Player-facing lines say Elder and sect, never "game master" or face names. | Wendell, 2026-11-26 (`sect-elders-meet`) |

## Conceptual model

| Dimension | Mapping |
|---|---|
| WHO | A player (guest or signed in) and the Shaman Elder, a scripted sect figure. |
| WHAT | The Embodiment Exercise quest, read from admin/books; the player's note, saved as a BAR. |
| WHERE | Heaven sect Gate Court on the WorkAdventure world; a panel over the map; bars-engine for the record. |
| Energy | None minted in v1. The BAR captured while doing a quest earns the card by existing rules; this spec adds no vibeulon rule. |
| Personal throughput | Grow Up (the quest's moveType) done in the body; the note is the Wake Up of it. |

## Current state (checked 2026-11-28)

| Piece | Status |
|---|---|
| Elders as sect sprites in the Gate Court | Merged (PR 1042). Halls are `elder-*` circle rooms in `public/wa/heaven-sect/levels/heaven-sect-court.json`; they are meeting zones, not clickable entities. |
| `book_quests` / `list_books` on the board MCP | Merged (#1043), read only, `src/lib/mcp/book-quests.ts`. Alter Ego Effect returns 67 active quests. |
| Map to bars-engine bridge | None. The dojo map script (`public/wa/calrunian-dojo/dojo.js`) only registers a menu command; the lantern-walk pages are static HTML. |
| Session cookie for a framed page | `bars_player_id` is set `httpOnly` with no `sameSite` set in `conclave.ts` and `conclave-auth.ts`. Browsers default to Lax, so a cross-site frame is likely signed out. Untested. |
| Map signup | `/api/awaken/signup` and OIDC create a player without nation or archetype; the first-hour review found BAR creation blocked without them. |
| NPC dialogue and NPC-to-quest link | None. |

## Functional requirements

### Bridge (hole 1 and 2)

- **FR-001** A signed-in WorkAdventure player's identity reaches bars-engine as the same `Player.id` (`sub`), never a second identity. The bridge uses the existing OIDC provider; no new identity table.
- **FR-002** The panel is a bars-engine page (route to be named in plan.md) that opens over the map from a WorkAdventure `openWebsite` call and closes back to the map with no navigation away.
- **FR-003** Before any build, run the cookie test: from `world.masteringallyship.com`, open the panel as a signed-in player and as a guest, and record whether `bars_player_id` arrives. The result goes in the pull request. If it does not arrive, the panel authenticates with a short-lived signed token passed by the map (WA exposes the player's identity to map scripts), not by loosening cookie rules site-wide.
- **FR-004** The panel's server calls read quests through one server-side function shared with the MCP `book_quests` tool (`src/lib/mcp/book-quests.ts`), not through the board's MCP endpoint or its token. The browser never holds `COUNCIL_MENU_TOKEN` or `WA_ADMIN_API_TOKEN`.
- **FR-005** A player the bridge cannot identify sees the offer read-only and is never shown an error page (see FR-014).

### The Elder on the map (hole 4)

- **FR-006** The Shaman Elder is a clickable map entity in the Gate Court (an `action` area or sprite object with a Space prompt), placed in or at the door of `elder-shaman`, drawn from the sect pixel style kit. The other five Elders stay as they are.
- **FR-007** A quest mark shows over the Elder while she has a quest the viewing player has not accepted, and is gone for a player who has accepted or finished it. The mark carries a text label as well as its icon, and respects reduced motion.
- **FR-008** Pressing Space beside her opens her offer: three or four short scripted lines in a sect voice, under twelve words each, naming one thing the player can see or do; the quest title; Accept, "Read the book's words", and "Not today". Lines never ask who the player is or what they feel, and never name a face or "game master".
- **FR-009** Her lines live in one data file beside the map (`public/wa/heaven-sect/elder-lines.json`), deterministic, one version for first visit and one for a return; no model call at request time. The first-visit set is draft two of `ebq-elder-lines-1` (B, 2026-12-01), shipped as a placeholder marked as such; the return version and any re-voicing wait for his look at the Definition-of-done look.
- **FR-010** No separate sign or label object (Wendell, `ebq-author-label-1`, C, 2026-12-01: "Voice carries it, no label"). One line inside her offer says her words were written ahead, so the offer itself is the mark of a sect figure; the Challenger's first-hour test (nobody calls her a person) rests on the voice and that line.
- **FR-011** She is not selectable as an avatar and has no player presence in any list.

### The quest (hole 3 and the quest link)

- **FR-012** One link record maps the Elder to the quest: `elder-shaman` to book `alter-ego-effect`, quest title "Embodiment Exercise", with the quest id resolved at read time and a fallback to the title if the id is archived. It is data in the repo, so changing the Elder or the quest (positions `ebq-elder`, `ebq-quest`) is one edit.
- **FR-013** Only a quest whose status is `active` (approved) is offered. If the quest is not active when read, the Elder offers nothing and the mark does not show; the player sees no error.
- **FR-014** Accept records the claim against the signed-in player using the existing quest-claim path (not a new table), so the quest shows on that player's side of the sect quest board. A guest may press Accept and walk on without an account; the offer stays open. Signing in is asked only at save (FR-017).
- **FR-015** "Read the book's words" shows the quest's own description from admin/books, unaltered, one tap from the offer.

### The note and the BAR

- **FR-016** After Accept, the Elder's offer ends and a "Write what changed" box waits at the Elder AND on the player's quest list; either one opens it (Wendell, `ebq-note-where-1`, A, 2026-12-01). The map entry point is a second action square beside her; the quest list is the panel's own claim list. The player does the exercise off screen; nothing on the map checks that they did.
- **FR-017** A guest who presses save on the note is sent to sign-in (Wendell, `ebq-guest-note-1`, B, 2026-11-28); the note is held in the browser through sign-in and saved when they return, and is never lost if they close the prompt. A signed-in player's save creates a BAR owned by the player, linked to the claimed quest, through the existing create-BAR server action, with the player's own text unchanged and no form fields beyond the note.
- **FR-018** The panel never asks for the note before the player has accepted, and "skip" is always available.
- **FR-019** Nation and archetype (Wendell's steer on `ebq-no-nation-1`, 2026-11-28: "A player who signs up with the map needs to have a way to complete their character creation. They should be able to keep the bar but they should have a constant prompt to finish their character creation"): a player who signed up through the map keeps the BAR even with no nation or archetype, so the BAR route is relaxed for notes tied to a quest. The panel never invents values. A persistent, non-blocking prompt to finish character creation shows on the map and the panel until they finish, linking to the existing creator; it can be walked past and never gates the quest or the save. The prompt lives in the panel only (Wendell, `ebq-character-prompt-1`, B, 2026-12-01): one line at the top of the panel linking to the existing creator, shown until the character is complete; the map carries no badge. Placement inside the panel and wording still wait for his look before the demo (Reserved items).

### Checks

- **FR-020** A vitest covers the server function that returns the offer (active quest returns the offer; draft, archived and unknown book return none), and one covers save-note (owned by the player, linked to the quest, text unchanged).
- **FR-021** A map check extends `public/wa/check_assets.py` (or a sibling) to fail when the Elder entity, her lines file or the link record is missing or references an unknown quest.

## Contracts (to firm up in plan.md, before any screen)

- `GET /api/wa/elder-quest?elder=elder-shaman` returns `{ elder, offer: null | { questId, title, sectLines[], bookWords }, accepted: bool }`.
- `POST /api/wa/elder-quest/accept` body `{ elder }` records the claim for the identified player.
- `POST /api/wa/elder-quest/note` body `{ elder, text }` creates the BAR.
- Auth is the bridge from FR-001 to FR-003; all three return 401 with `{offer}` still readable for GET when unidentified (FR-005).

## Ontology

- `design_intent`: a sect that answers what you do. The Elder hands over one practice and one way to keep what the player noticed.
- `intrinsic_pleasure`: walking in your own body as someone you admire, then seeing your own words kept.
- `ontology_objects`: sprout (a school in Sprout's world), Heaven sect Gate Court; Character (the Elder), Encounter (the offer), Rule (accept first).
- `mechanical_claims`: waymark-walk (walking on passes with nothing lost) and progression-practice-based-growth. No new mechanic enters canon.
- `aqal_attention`: I (the practice and the note) and We (the sect that offers it); the book is the It.
- `agency_and_consent`: nothing is assigned without Accept; a guest keeps the same floor as a signed-in player (the lit offer reads the same); no disclosure is required for progress.
- `evidence_and_unknowns`: proven: the quest is active and the MCP read works; Elders exist as sprites. Not proven: cookie in a frame, guest persistence, and whether BAR creation truly blocks without nation and archetype on today's code (review finding, not retested here).
- `provenance_effects`: the quest comes from admin/books approved by a steward; the BAR earns the card by existing rules; no money or paywall touched.
- `risks_and_tests`: see How we will know it failed.
- `implementation_translation`: WA map action area plus openWebsite, a bars-engine panel route, three small API routes, one data file for lines and one for the link.
- `decision_or_open_authority`: none open; his answers to `ebq-guest-note-1` and `ebq-no-nation-1` are in FR-017 and FR-019.

## Open questions

None open. Six answered from the record or the board: `ebq-guest-note-1` (B, FR-017), `ebq-no-nation-1` (steer, FR-019), and the four clarify rows of 2026-12-01 - `ebq-note-where-1` (A: the box waits at the Elder and on the quest list, FR-016), `ebq-character-prompt-1` (B: prompt in the panel only, FR-019), `ebq-author-label-1` (C: no label, the voice carries it, FR-010), `ebq-elder-lines-1` (B: draft two, shipped as placeholder, FR-009). The look that finalises her lines and the prompt's wording stays on the Definition-of-done list.

## Signed

- intake: shaman, diplomat (2026-11-29)
- spec: architect, regent (2026-11-29)
- clarify: sage (2026-12-01; the four rows `ebq-note-where-1`, `ebq-character-prompt-1`, `ebq-author-label-1`, `ebq-elder-lines-1`, each run through the reach test first)
- falsify: challenger (2026-12-01; the cheap test is FR-003's cookie check, the stopping result is FR-003's last bullet)
- plan: architect, regent (2026-12-01; plan.md and tasks.md in this folder)

## Reserved items

Prose and a person's name: the Elder's lines (FR-008, FR-009) are canonical prose and wait for Wendell's look before the demo ships them as final; the build ships draft two (`ebq-elder-lines-1`, B, 2026-12-01) as a placeholder marked as such, and the panel prompt's wording and placement (FR-019) join the look. No money, paywall or consent record is touched.

## How we will know it failed

- **The cheap test, run before building:** the cookie test in FR-003, and a call to `book_quests` for Alter Ego Effect that must still return "Embodiment Exercise" active.
- **A second test:** five unaided players walk to the Elder. At least four open her offer and either accept or walk on within ten minutes, and nobody calls her a person (first-hour pass, Challenger test 2).
- **The result that stops the work:** the panel cannot identify a signed-in player by either route in FR-003, or the offer's only outcome is Accept (a gate dressed as a choice). Either one goes back to the board as a stop card.

## Definition of done

- [ ] `scripts/local/check.sh --build` green, named in the pull request.
- [ ] FR-020 and FR-021 checks pass.
- [ ] A picture of the Elder with her mark and of the offer panel, in a look row (no GitHub link on the row).
- [ ] Cookie test result recorded (FR-003).
- [ ] Anything only Wendell can confirm is on the board: lines, label, and the look of the finish-your-character prompt.

## Out of scope

Character creation from the book's first four quests; translating quests to each nation's emotion and element (waits on the card game rules); the other five Elders; community quests and steward upgrade; Skilled Helper and Integral Life Practice quests (neither has approved quests yet); a spirit-battle or reward economy.
