# Spec: Village inhabitants 001 — resident identity and quest graph

game: yes
intake: village-world-direction-2026-12-02 (records), village-inhabitants-inheritance-001 (records)

## The ask

> "Think village inhabitants should be next. This is the village all players will be playing in single player and we
> can then start creating a graph of quests and personalities and such from there" (Wendell, 2026-12-02, council
> ticket cmx68pvic01ibi0pdhdw00hvt).

**Who it is for:** a player alone in the shared village, meeting the people who live there.
**What should change:** the village's people stop being posed decor (003's eighteen stand-ins) and become residents
with a day, a desire, ties to each other, and asks that come out of those ties.

## What this slice holds (built and checked)

- `proof/residents.json`: the authored village, shared by every player and never written by play. Three residents,
  each a provisional id with a role (no approved names or personalities), a cultivation figure recipe
  (`public/between/cult/` parts: who, outfit, build, skin, height, hair), a day of three activity anchors, a desire, a
  reservation and a greeting. Three authored edges between them. Three quests, each born from an edge or a
  circumstance, each with the six unpacking answers (q1–q6), an optional move (openUp, showUp, cleanUp), its steps and
  a stated completion. Buildings are stacks of blocks so a block can be added or composted alone; the joiner's roof is
  a bare frame with five beam slots a player fills.
- `proof/state.js`: one player's standing (met, quests, carrying, beams, deeds). No rank or score: a player's tie to a
  resident is the list of deeds they did together.
- `proof/check.mjs`: `node .specify/specs/village-inhabitants-001/proof/check.mjs` proves the authored graph is whole,
  offers wait for meeting, time of day and requirements, two players' states stay apart, play never writes the authored
  village, and a beam composts on its own. Passes.
- `proof/index.html` and `proof/page.js`: the playable proof, live at
  https://bars-engine.vercel.app/live/village-inhabitants-001/index.html. A block-built court (tea house, court table,
  the joiner's bench under a bare roof frame, a well, seed beds). The three residents are cultivation figures
  (`makeCultBody`) who walk to their anchor when the clock changes and breathe or hold an ember there. The player taps a
  resident to walk over and talk; the panel shows role, what they are doing, what they want, their ties, the deeds
  done together and their offers with the unpacking answers and the completion. The beam step lays a block with the
  player's line on the roof. "Who knows whom" draws the authored ties solid and the player's dashed. Player A and
  player B keep separate saves on one device.
- Note on bodies: only the average build loads in the game (`broad` and `slight` need body files `public/between/cult/ubc/`
  does not ship), so the three differ by sex, skin, height, hair and outfit.

## Decisions taken from the record (positions; each stands unless he flips it)

| Decision | Choice | Whose |
|---|---|---|
| Who the residents are | New provisional ids with roles, not the six named guides (Ignis, Kaelen, Sola, Aurelius, Vorm, Witness). The guides are face-keyed spoke-room guides; the inheritance record warns against one-face caricatures and says they are not proof of living in the village. A resident can later link to a guide. | inheritance-001, `src/lib/npc/named-guides.ts` |
| Bodies | Cultivation figures through `player-body.js` / `walker.js`, never average-dusk or 003's Tripo/sect figures. | CLAUDE.md, 2026-11-16 |
| Village 003 | Untouched. The proof is an isolated page. | ticket brief |

## Next brief (what is left)

1. Wait for his answer on look row `village-inhabitants-look-1`.
2. Give the residents a walking route around buildings (they walk straight lines today) and a sit at the court table.
3. Put the residents into the shared village only after the portal and farm strand settles the world graph; 003 stays
   untouched until then.
4. Not yet read: the Character Bible v1.1 anchor pixels (10a, 10b, 10d) in the Drive source; read them before any new
   character art. The broad and slight builds need their body files shipped before residents can differ in build.

## Round 002 (2026-12-04): three more residents, a chain of asks

His answer to `village-inhabitants-look-1` was "Grow the graph here". `residents.json` now holds six residents (a lamp
keeper, a gate keeper and a road walker join the first three), seven authored ties and six asks. The asks chain: the lamp
keeper's waits on the far-bed ask, the gate keeper's waits on the lamp keeper's, the road walker's waits on the gate
keeper's, and his lands back at the tea keeper. A step can now carry something (`carry`), and a second build step hangs a
lamp on the gate post (`hangLamp`, `lamp-slots`). `check.mjs` plays the whole chain. Live (a copy of `proof/`):
https://bars-engine.vercel.app/live/village-inhabitants-002/index.html. Not checked: a sealed six-face design pass, a real phone.
