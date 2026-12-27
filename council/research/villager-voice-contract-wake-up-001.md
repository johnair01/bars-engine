---
title: "Wake Up: a two-layer voice contract for the villagers"
kind: research
status: candidate
date: 2026-12-27
inherits:
  - npc-five-move-voice-contract-002
  - character-expression-manufacturing-contract-001
  - five-move-npc-interaction-001-owner-qualification
  - npc-seed-forest-author-ruling-001
  - encounter-quality-wake-up-001
  - research-2026-11-17-voice-forge-brief
---
Ticket cmy6idjnx0yz39o99r7f5rj10. Wendell, 2026-12-27: "Nope the new lines aren't very good. Each character needs a voice contract general quality of prose but also made up of their own character vibes based on their voice. Let's do wake up research on this"

## Finding
A reader can tell the six villagers apart in the new lines. The lines are still not good. Our contract only checks for signs of a voice (allowed words, sentence length, a habit word), so a line can carry every sign and say nothing worth hearing.

## Compared: 43 lines he passed (Adventure 007) and the new lines
- **Told apart.** Names and giveaway nouns hidden, 36 lines of each, two model readers. Passed lines placed right: 31 and 30 of 36. New lines: 30 and 30 of 36. So "they all sound the same" is not the fault, and a blind speaker test cannot find the fault.
- **Signature words overused.** One small word set per villager (darling, bench or roof, lamp or bell, counting words and so on). Passed: 12 of 43 lines carry one. New: 82 of 111. The Tea Keeper says darling or sweetheart in 2 of 6 passed lines and 19 of 19 new ones. The contract's `habit` field asks for such words, so the writing filled up with them. The session chose the word sets. The two groups also have different subjects, which accounts for some of the gap.
- **Shorter and more even.** All six are shorter per line and vary less in sentence length. Road Walker: 22.7 words a line down to 15.6. Tea Keeper spread 5.8 down to 3.1.
- **The checker was not the main cause.** The drafts were already shorter and more even before the 48 lines were rewritten to pass copy-scan. The rewrite narrowed the Road Walker and Seed Carrier further and left the other four about the same.
- **The checker would refuse passed lines too.** copy-scan refuses 16 of the 43, for shapes such as "Tables that don't wobble" and the Joiner's fragments. npc-voice-bar-foundry-001 reported the same clash on 2026-12-09.
- **Punchline endings.** One reader marked a short joke at the end of 15 of 36 new lines and 10 of 36 passed ones. One reader, small sample.

## Read side by side (the session's reading, not a measurement)
- Passed lines hold an opinion about somebody or something: "People harvest before tending. Then they blame the seed." New lines mostly report a crop: "Canes came up straight. First time ever. Take one."
- Passed jokes come from how that person thinks. The Gate Keeper finds people irregular and does not know it is funny. The new jokes are mostly one joke, a dry remark at the speaker's own expense, handed to all six: "It was me." "Hated it." "I watered the guests."
- Passed lines are speech to a person who just did something. Many new lines could be said to an empty room.

## Already on the board, and not used
- npc-five-move-voice-contract-002: voices need "distinct syntax, register, humor, candor, social habits and concrete exposition".
- character-expression-manufacturing-contract-001: diction holds vocabulary, syntax, register, idioms, humor, conversational habits, address terms, domain knowledge, cultural provenance and situational register, plus counterexamples. Each villager's record fills this with one phrase and one sample. No counterexamples exist.
- content/voice/bank.jsonl, the bank of kept and struck lines proposed on 2026-11-17, is empty.

## Outside
- Jon Ingold (inkle), AdventureX 2018, from Robert Yang's notes: dialogue written to carry game information "isn't doing any dramatic work"; a character can accept, reject or deflect. https://www.blog.radiator.debacle.us/2018/11/notes-on-sparking-dialogue-great.html Grade: working writer, second hand.
- Glenn Gers, film and TV writer: "People don't talk to each other without some intention." https://nofilmschool.com/things-great-screenwriters-know-about-dialogue Grade: craft advice.
- Tuomo Eskola, Halkologic Games: write practice scenes where characters talk to each other; check voice, choice of words and status. https://gamedeveloper.com/design/how-we-create-lively-game-characters-with-well-written-dialogue Grade: craft advice.
- Nintendo Treehouse: translators note how each person speaks, editors add jokes and keep the character consistent, lines change after playtests. https://kotaku.com/inside-the-treehouse-the-people-who-help-make-nintendo-1301809672 Grade: reported interview.
- Wang et al., EMNLP Findings 2025: five example texts beat none when a model imitates a writer (GPT-4o, top-5 attribution: blogs 39.39 against 17.22; email 59.65 against 28.62), and more examples add little. Models struggle most with informal writing. It did not test examples against descriptions. https://arxiv.org/abs/2509.14543 Grade: study.
- Zhang et al.: asking a model for several candidates with their likelihoods raised creative-writing variety 1.6 to 2.1 times. https://arxiv.org/abs/2510.01171 Grade: study, abstract read only.
- Xiao et al., 2026: models given different personas still bunch together, and training on personas made it worse. Personas there were trait lists. https://arxiv.org/abs/2604.24698 Grade: study, about survey answers and self-introductions, not game dialogue.

## Proposed by the session, not ruled
**Layer one, shared by all six.** Each line does something to the person hearing it. It answers what was asked or visibly dodges it. It names a thing the player can find. It carries an opinion or a want as well as a fact. A joke has to belong to the speaker.

**Layer two, one per villager.** What they notice first. What they think of other people. How they are funny, and whether they know it. How they dodge. How being pleased, stuck or refused changes their speech. How their sentences move. Words that are seasoning, used sparingly. Lines he kept, and lines he turned down.

First sketch of the vibes, taken from the passed lines:
- Gate Keeper: treats people as a procedure that keeps going wrong. Has no idea this is funny.
- Road Walker: awards you grand titles for small things. Teases himself and you equally.
- Tea Keeper: reads your face, then tells you about the neighbours. Everything is a seating problem.
- Joiner: lets the work speak. The smaller the words, the bigger the hope.
- Seed Carrier: corrects herself mid-thought. Takes the seed's side against people.
- Lamp Keeper: runs a village that will not be organised, and is already giving you a job.

**How to use it.** Show the writer the kept and turned-down lines first. Draft several versions of a line and keep the least expected one that is still true. Drop the rule that asks for a habit word and cap signature words instead.

## Not checked
Wendell has not said which lines miss, so the causes above are inferred. No source measured what makes a line good. Two interviews on Hades refused to load. Both blind readers are models. The passed lines are introductions and trading talk and the new ones are farm news, so part of every difference comes from the subject.
