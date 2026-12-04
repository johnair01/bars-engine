# Translation grammar: a book quest becomes a Calrunian quest

game: yes
status: agent-draft (Wendell's look `ebq-panel-look-2` finalises it)

## The ask

Wendell, 2026-12-01, steer on `ebq-panel-look-1`: book quests should "meaningfully become calrunian quests". The player should feel delighted, triumphant and fulfilled, keep a BAR and an achievement, and learn more about the game world. His problem now: "the translation from book to game world is clunky. The language is bad and it doesn't feel like an artifact of the game", and he has no "reproducible grammar of translation that keeps the quality". The beliefs at stake: "I'm not capable, I'm not ready, I'm not good enough."

## The card: a sign and the five moves (R1)

Wendell, 2026-12-01, steer on `ebq-panel-look-2`: the card "references the book the quest is coming from. It shouldn't. The NPC offering the quest is offering it to a player who has decided they should learn it." And "each quest needs to have the 5 basic moves as part of its grammar."

Every Calrunian quest is one card: a sign, the five moves in the order below, a return and a keep.

| Part | What it holds | Limit |
|---|---|---|
| sign | The quest's Calrunian name: a thing or place in the world | four words or fewer |
| Wake Up | What the quest is. Opens "You chose to learn ...", naming the player's own decision | two lines, eleven words or fewer each |
| Open Up | How the quest gets the player what they want | one or two lines |
| Clean Up | The blocks to taking it on, cleared by structure | two lines |
| Grow Up | Practicing the skill, then the Elders' advice (second line starts "Elders say:") | two lines |
| Show Up | Doing the quest: one move, sixteen words or fewer | one line |
| return | What the player brings back | one or two lines |
| keep | The BAR title, the achievement name, and the line shown when kept | achievement one to three words |

The panel shows Wake Up and Open Up with the offer, and the button reads "Teach me". After the player accepts, it shows Clean Up, Grow Up and Show Up, then the report box.

## The rules

- **R2 Body verbs.** A book verb of thought becomes a verb of body, voice or page: reflect, identify, explore and journal become walk, say aloud, name, write one sentence, list five.
- **R3 Day one.** Show Up carries the first move only, sized to ten minutes or less. A seven-day quest shows day one.
- **R4 One referent.** Show Up names something the player can see or do: a number, a time, a place in the court, a body part or an object.
- **R5 Clean Up answers the three beliefs by structure, never by saying them.** Not ready: it says nothing needs preparing. Not capable: the move uses what the player already has. Not good enough: the return says any report counts, matching positions `bhq-tried-is-report` and `bhq-smaller-move-counts`. A card never says "you are capable".
- **R6 Triumph on the report.** The keep fires on the player's report, never on its quality. It names the achievement, says what they did in the past tense, and the BAR is made from their own words, titled by the card.
- **R7 No clunky words, no face names.** The lint bans reflect, journal, document, identify, explore, insight, mindset and their kin; the six face names and "game master" (Wendell, 2026-11-26); the vague openers he struck on 2026-11-30; "not X, but Y"; a trailing "and".
- **R8 No book in the player's view.** The card never names, quotes or points to the book. The Elder offers it to a player who has already decided to learn it, so Wake Up opens with their choice. The card keeps `source` as internal data only; the API never sends the book's title or words, and the panel has no "read the book's words" button. This replaces FR-015 of the spec.
- **R9 Agent drafts stay marked.** Cards carry `status: agent-draft` until Wendell rules on them; the player never sees that word.

## Where it lives

- `src/lib/book-quests/translations.json` holds the cards; `translate.ts` holds the shape and `lintCard`, which `translate.test.ts` runs over every card. A card that breaks a rule fails the build.
- The two court givers read the cards. `public/wa/heaven-sect/heaven-sect-court.js` holds a copy of the seven Appendix B cards between `cards:begin` and `cards:end`; `node scripts/book-quests/giver-cards.mjs` rewrites it from `translations.json`, and `giver-cards.test.ts` fails when it drifts. The Village Teacher offers the I and It quests in order (The Forest Walk, then four more) and the Forest Spirit the We quests (The Diplomat's Bridge and The Sage's Principle, after Move It). Each card shows Wake Up and Open Up with "be taught", then Clean Up, Grow Up and Show Up once pressed. A giver offers its next quest once the one before is taken.
- Eight cards exist: Embodiment Exercise (Alter Ego Effect, for the Shaman Elder) and seven of the eight Appendix B quests (`mtgoa-appendix-b.json`). The Elder panel on main (#1161) does not read a card yet; it still shows the book's words. The eighth quest, The Player's Full Game, is a thirty-day campaign and needs its own grammar for multi-week arcs. Move It (Gather Resources, week 2) is a campaign week with no card yet.
- To translate a new quest: copy a card, fill the sign and five moves from the quest's own first act, run `npx vitest run src/lib/book-quests`.

## Not decided

The achievement is stored in the player's quest claim (`inputs.achievement`) and shown on the keep screen. It is not yet a row on any achievement table, and no player page lists achievements.
