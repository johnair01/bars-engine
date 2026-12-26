---
title: "Author ruling: polarities never block the main progress of the game"
kind: research
status: active
date: 2026-12-26
inherits:
  - npc-seed-forest-author-ruling-001
  - story-graph-in-store-ouroboros-interview-001
---

# Author ruling: polarities never block the main progress of the game

Wendell, Claude Code chat session_016kffpjUezcvW5Xak3qTerP, 2026-12-26, verbatim:

> I think there should be a way for the players to sneak past the gate keeper for a narrative consequence later so that none of the polarities block the main progression of the game.
>
> Polarities affect side quests and relationships with NPCs and what items and quests are available but done block neccesary progress

The agent reads "done block" as "don't block".

## What follows (the agent's reading)

1. A gate held by one side of a polarity has a way past it that no choice can close.
2. Taking that way is remembered, and it costs the player something later in the story.
3. A polarity may change side quests, how residents treat the player, and which items and quests are offered.
4. A story names the step the wider game needs in `main`. `check` in `src/lib/story-quest/runner.ts` refuses the story when
   a player who takes no side cannot reach that step, or when a player can finish without it.
