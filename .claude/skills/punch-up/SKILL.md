---
name: punch-up
description: Punch up a resident's dialogue in a story quest, so they sound like themselves and answer what the player did. Use when Wendell says a character's lines are flat, wants dialogue punched up, or when a story quest gives a resident new lines.
---
# Punch up a resident

Wendell, 2026-12-27: "Don't love the gatekeepers dialogue with the player. We need a way to punch up dialogue and a contract
for how NPCs interface with players in dynamic ways."

1. **Hear them first.** `node scripts/punch-up.mjs <live|grove|trail> <gate|road|tea|joiner|seed|lamp>` prints how they talk,
   the lines he passed in Adventure 007, and every line this story gives them with what the player did to hear it. Write
   nothing before reading it.
2. **Name what the draft lacks**, one line at a time: a fact the player can use, a thing you can point at, a joke that comes
   from how this person thinks. A line that explains a feeling is the usual fault. Say the fact and let the player feel it.
3. **Work on the player.** Wendell, 2026-12-28: "The NPCs are making emotional alchemy moves on the player. They all have
   favored satisfied states and their conversation style is them trying to elicit that satisfied state out of the player."
   Each voice's `pull` holds the state, what they notice, what they think of people, how they are funny and how they dodge.
   Give every new line a move from `src/lib/quest-grammar/move-table.json` first, then write it. `pull.ts` refuses a line with
   no move, two turns that do not end in the favored state, a line that tells the player what they feel, and a signature word
   used more often than in his passed lines. They never name the feeling they are after. Only the player says it landed.
   Draft several versions of a line and keep the least expected one that is still true of this village.
4. **Rewrite in their speech.** The Gate Keeper answers the question to the letter. The Road Walker wanders off and comes back
   with the direction. Keep every fact the next step needs. `.claude/skills/no-ai-slop/village-voice.md` still holds.
5. **Answer the player.** In a story of schema `playable-quest-0.4`, `voices.ts` refuses a meeting that greets everybody the
   same way, answers the same whatever was asked first, or parts the same way from somebody who agreed and somebody who left.
   Write a new line for a real difference. Swapping one word does not count, though no check can catch it.
6. **Run the machine checks**: the tool again (no faults), `npx vitest run src/lib/story-quest`, then
   `node scripts/build-story-quest.mjs <folder> <story>` with `node scripts/check-orientation-quest.mjs --dir <folder>`, which
   also refuses an answer no player can ever get.
7. **Let a fresh reader hear them blind.** Run the tool with `--blind`, take the KEY line off, and give the rest to a reader who
   has seen none of it. Ask who says each line, and which lines are flat or confusing. Fix the lines they trip on. On
   2026-12-27 a reader placed the old Gate Keeper lines as well as the new ones, because he talks about gates. So the score
   does not show that a line is good. The list of flat lines is the useful part.
8. **Show Wendell the old lines beside the new ones** on a card, in full. His ear is the judge, and it comes last.

## Asking for help, polarity and work

Every voice also holds a `life` (`src/lib/story-quest/life.ts` checks it): how they ask, what they say to a yes, a no and
to nobody coming, how they sound on each side of their polarity, and what a good or poor day at the farm makes them say
and do. `npx tsx scripts/village-days.ts --days 24 --seed 3` plays the six farms and prints who said what to whom.
Read a run aloud before you call the lines done: a line that works once can be wrong for the person hearing it, and `...`
marks a day when somebody had nothing new to say.

Every line has to point at something that can be done or seen in this game. The Seed Carrier once said "That bed is called
Late Riser. I named it." Nobody can name a bed here, and Wendell called it nonsense (2026-12-27). No machine check
catches this, so ask it of each line: what is the thing they mean, and where would a player find it?

Run the voice gate on the page before you publish it: `python3 scripts/copy-scan.py <built folder>/*.js`. Publishing refuses any
line it flags. A villager's speech may use the shapes in their own `pull.speech`, each proved by a line he passed (his answer on
card `villager-speech-checker-q-1`). Buttons, cards and hints get no such leave. A story's `quest.json` is not read by it, so scan that file by hand too.
