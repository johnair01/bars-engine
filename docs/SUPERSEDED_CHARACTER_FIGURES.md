# Superseded: the cultivation figure

Superseded 2026-12-13. Wendell, on the Between walk test page: "This model in the beteeen walk should be one of our new
standard models. This is a sign this page needs to be composted and remade (if need be) in the new standards," and, told
the project rules still named the cultivation figure, "We need to change those rules then."

The standard bodies are the rigged bodies in `public/foundry/characters/manifest.json` that carry
`"adapter": "ual-tripo"`, loaded with `loadPortable` in `public/foundry/core.js`, which plays every shared-library clip
through the clip bank. sect-woman-b comes first: Wendell's Living Village Adventure 002 playtest (2026-12-07) passed it
with "character belongs in Calrunia; walking/running correct". The remade Between walk test page is
https://bars-engine.vercel.app/live/clip-bank-001/walk.html.

Nothing is deleted. Asked whether to move the pages one at a time, Wendell said (2026-12-13): "Swap them all now." Every page
that built the cultivation figure now gets a standard body through `public/foundry/standard-figure.js`, which answers the
old figure's calls (`F.root`, `F.fr`, the old bone names, `aim`, `resetPose`). The cultivation figure stays in
`public/between/cult/` and comes back on any page with `?figure=cult`, for comparison.

- `walker.js` makeWalker: a standard body by default (who `f` is sect-woman-b, `m` is sect-man-a; `?body=<key>` picks
  another). This moves `clearing/clearing.js`, `arcade/scene.js` (its two visitors get door-broad-man and
  door-young-woman), `coaching/walk/walk.js`, `calrunia/arrive/index.html`, `land/land.js`'s road and the farm.
- `player-body.js` makeCultBody (the hollow check-in and the nook in `garden.js`): the breath's arm lift and the held ember
  run on the standard body's arms.
- `kneel.js`: a drawn seiza for the standard body (`land/land.js`'s letter, the nook's hearth give).
- `land/cult-seat.js` (the Friends' Fire, `lantern/table/table.js`): the library's Sitting_Idle_Loop, fitted to the seat.
- `sect/cult/cultwalk.js` (`sect/heaven.html`): Idle, Walk, Jog, Sprint and the jumps by speed; the belly glow reads it.
- `ally-gate/figure.html`: the gate walk's still is a standard body.
- `foundry/clip-bank.js`: "Everyone" is the ten standard bodies; the two cultivation figures are listed last, labeled.
- `foundry/proving-grounds.js`, `bare-mountain/page.js`, `first-hearth/page.js` already loaded standard bodies; their
  walker now starts as sect-woman-b.

What the standard bodies can't do yet (each was the cultivation figure's own):

- Outfits, looks, builds, skin, hair and the mirror's pick: a standard body wears its own clothes. The arcade's street
  clothes are gone with them.
- Heaven's robe cloth and trouser hiding (`motion.js`): the standard body has no cloth to move.
- The seiza is drawn by aiming bones, not a library clip, and the robe is no longer laid over the knees.
- The Friends' Fire: Oriel's strum has no clip or drawn arm yet.
- The farm's hoe stances are drawn on the standard body by the same aims; not yet looked at by eye.

The clip bank (`public/sect/cult/clipbank.js`) serves both kinds of figure, so a page keeps its clips when it moves.
The Average Dusk figure stays deprecated as before ([`DEPRECATED_DUSK_FIGURE.md`](DEPRECATED_DUSK_FIGURE.md)).
