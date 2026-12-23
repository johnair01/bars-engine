# The village voice: how every game surface talks

Wendell, 2026-12-08, on the Patreon village walk rewrite (round 1, look voice-unslop-village-look-1): "these new lines
are 100% better", then "the fact is this was such an improvement we need to make all the game surfaces conform to this
rule". This file is that rule. It holds for every line a player reads: NPC dialogue, quest cards, HUD cues, toasts,
buttons, page intros, on the live board-store pages and in the repo alike.

The source is `patreon-village-walk/index.html` as published 2026-12-08 01:4x UTC (sha 4e3378a5). The 52 pairs that
made it are in `/mnt/project-files/voice-unslop/round1/rewrites.py`. Every rewritten line is an agent draft, never his
words, and the page says so.

## The seven moves

1. **A guide is a person with a job and a body.** The guide says who they are and what their hands do.
   - Before: "Welcome to the village. The Patreon here is a campaign, so what you plant helps it grow."
   - After: "You made it to the gate. I'm Mara. Everything planted in this village feeds Wendell's Patreon, so your
     first job is an easy one."
   - After: "Then carry this BAR to Tobe, the one with dirt on both knees, over by the plots."

2. **The game's rule comes out of a character's mouth.** A mechanic is something a guide can or cannot do.
   - Before: "Nothing to plant yet. Capture a BAR with Mara first."
   - After: "I can't plant an empty hand. Tell Mara at the gate what you keep putting off."
   - Before: "I give quests against a BAR. You have none yet."
   - After: "Every quest I carry is cut to fit somebody's BAR. Bring me yours from Mara."

3. **Every line names a thing the player can point at.** The player's own BAR, an object in their room, a guide by
   name, a place on the map. Never "it", "the thing", "what you brought" or a feeling with nothing it is about.
   - Before: "Send one message that moves the thing forward."
   - After: "Send one message today that moves your BAR forward. An email counts. A text counts."

4. **A quest is a small act in the player's real day, with a number in it.** Three breaths, ten steps, five minutes,
   one friend, two lines. The player can do it before the next card.
   - Before: "Walk ten steps and notice one thing you had not seen."
   - After: "Take ten steps around the room you're in. Find one object in it you stopped seeing months ago."
   - Before: "Name the one thing you are avoiding, then do the first five minutes."
   - After: "Set a timer for five minutes. Spend them on whichever piece of your BAR you've been dodging."

5. **One idea per sentence.** Join two acts with "then", "so", "when" or a full stop, never a bare "and"
   (his 2026-09-01 ruling on trailing ands; `scripts/copy-scan.py` fails them).
   - Before: "Your move now: plant at Tobe's plots, take a quest from Ivo, and come back when the Patreon bar is full."
   - After: "Here's what I'd do next. Plant your BAR with Tobe. Take a quest from Ivo. When the Patreon bar fills up,
     come find me at the gate."

6. **Warmth is allowed, and so is a small joke.** Contractions, a guide's own aside, a kindness the player earned.
   - After: "Tell one person what you did about your BAR today. Bragging is allowed here."
   - After: "Then sit down for a minute. You've earned the chair."

7. **No system voice.** No one-word status fragments ("Captured.", "Done."), no em-dashes, no passive verbs that hide
   who acted.
   - Before: "Nothing was planted. No mana spent."
   - After: "Nothing went in the ground, so you still have all your mana."

## The gate

- `python3 scripts/copy-scan.py --live <game>` for a board-store page, `python3 scripts/copy-scan.py <file>` for a repo
  file. Zero hits before a publish or a push. The lint is a floor: a line can pass it and still break moves 1, 2, 4 or 6.
- Read each guide's lines aloud as that guide. A line any guide could say breaks move 1.
- Publish a rewrite to a side page first (`<game>-voice`), post a look with before/after, then swap it in on his answer.
- The unslop fingerprint (`voice_score.py`) does not separate game dialogue (test B, 2026-12-07). His pick is the judge.
