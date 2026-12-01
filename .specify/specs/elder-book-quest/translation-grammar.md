# Translation grammar: a book quest becomes a Calrunian quest

game: yes
status: agent-draft (Wendell's look `ebq-panel-look-2` finalises it)

## The ask

Wendell, 2026-12-01, steer on `ebq-panel-look-1`: book quests should "meaningfully become calrunian quests". The player should feel delighted, triumphant and fulfilled, keep a BAR and an achievement, and learn more about the game world. His problem now: "the translation from book to game world is clunky. The language is bad and it doesn't feel like an artifact of the game", and he has no "reproducible grammar of translation that keeps the quality". The beliefs at stake: "I'm not capable, I'm not ready, I'm not good enough."

## The five slots (R1)

Every Calrunian quest is one card with the same five slots, in this order.

| Slot | What it holds | Limit |
|---|---|---|
| sign | The quest's Calrunian name: a thing or place in the world | four words or fewer |
| call | The Elder's offer, before Accept | two or three lines, eleven words or fewer each |
| act | The one thing to do now, shown after Accept | sixteen words or fewer |
| return | What the player brings back, shown on the return visit | one or two lines |
| keep | The BAR title, the achievement name, and the line shown when kept | achievement one to three words |

## The rules

- **R2 Body verbs.** A book verb of thought becomes a verb of body, voice or page: reflect, identify, explore and journal become walk, say aloud, name, write one sentence, list five.
- **R3 Day one.** The card carries the first act only, sized to ten minutes or less. A seven-day quest shows day one; the rest waits in the book's words.
- **R4 One referent.** The act names something the player can see or do: a number, a time, a place in the court, a body part or an object.
- **R5 Answer the three beliefs by structure, never by saying them.** Not ready: the call says nothing needs preparing. Not capable: the act uses what the player already has. Not good enough: the return says any report counts, matching positions `bhq-tried-is-report` and `bhq-smaller-move-counts`. A card never says "you are capable".
- **R6 Triumph on the report.** The keep slot fires on the player's report, never on its quality. It names the achievement, says what they did in the past tense, and the BAR is made from their own words, titled by the card.
- **R7 No book voice, no face names.** The lint bans reflect, journal, document, identify, explore, insight, mindset and their kin; the six face names and "game master" (Wendell, 2026-11-26); the vague openers he struck on 2026-11-30; "not X, but Y"; a trailing "and".
- **R8 The book stays one tap away.** "Read the book's words" always shows the original, unaltered. The card never claims to be the book.
- **R9 Agent drafts stay marked.** Cards carry `status: agent-draft` until Wendell rules on them; the player never sees that word.

## Where it lives

- `src/lib/book-quests/translations.json` holds the cards; `translate.ts` holds the shape and `lintCard`, which `translate.test.ts` runs over every card. A card that breaks a rule fails the build.
- The Elder panel reads the card through `link.json` (`cardId`). Eight cards exist: Embodiment Exercise (Alter Ego Effect, wired to the Shaman Elder) and seven of the eight Appendix B quests (`mtgoa-appendix-b.json`, from #1072). The eighth, The Player's Full Game, is a thirty-day campaign and needs its own grammar for multi-week arcs.
- To translate a new quest: copy a card, fill the five slots from the quest's own first act, run `npx vitest run src/lib/book-quests`.

## Not decided

The achievement is stored in the player's quest claim (`inputs.achievement`) and shown on the keep screen. It is not yet a row on any achievement table, and no player page lists achievements.
