# Orientation quest as a playable asset

Ticket `cmy33mmyz0s0k9o99nuqds2dq`. Builds on `cmxggujdx015n2oeh0fd2g50o` (Chapter 1 happens in the village).

## The ask

Wendell, 2026-12-25: "This is solid and we want to mirror this work into the commons as well. Let's package this up as the
orientation quest for new players so be can bring that narrative graph into any environment as a playable asset"

Wendell, 2026-12-09: "Chapter 1 and the village are meant to be combined. Anything you can do in chapter 1 should be able to
be done intent village or the forest or the homestead"

## The parts (`live/orientation-quest-001/`)

| File | Holds | Knows about a world? |
|---|---|---|
| `quest.json` | seven stops, the lines, the choices, what each choice changes | no |
| `runner.js` | the rules: where a player is, what a choice does, saving, checking the graph | no |
| `play.js` | the sheet, the marker, the carried sacks, the bell, the bed, the spirit | any three.js world |
| `<world>.binding.json` | who stands at each stop, where it is, what this world calls it | one world |
| `host-<world>.js` | hands that world's player, camera and people to `play.js` | one world |

A new world needs a binding file with a place for all seven stops and a host file of about 20 lines.
`check(quest, binding)` refuses to start when a stop has no place. A chat or a 2D page can run `quest.json` with `runner.js` alone.

## Decisions

- **No second quest system.** The Commons runs `env-quest-0.1` (talk to a person, press a move). Its four quests stay as they
  are. This format adds what that one cannot hold: carrying, remembering a choice, more than one ending line, resuming.
- **Choices show.** Sacks ride on the player's back and slow the walk. The spirit takes the color of the feeling that was picked.
- **Feelings are asked twice**, at the training ground and at the heart stone. The answers are shown back to the player. No
  vibeulon is awarded: only a player's own reported shift makes one, and the owner awards it.
- **The oath list is empty.** The seven lines are Wendell's (board row `ch1-oath-words-2`). Until they exist the player says
  a promise out loud and rings the bell. Adding seven strings to `content.oath` switches the stop to picking a line.
- **The wording is an agent draft**, carried over from `live/ch1-route`.

## Left out of the first version

The two students at the heart stone (no figures yet), the Patreon button at the end, a carrying pose for the arms, and the
walk through the Commons homestead door (`cmy25d8980qyt9o99z0obeeat`): the Commons plot stands behind that door's arch.

## How we will know it failed

A new player finishes and cannot say what they carried or what they wanted, or a world needs a change to `quest.json` to host it.
