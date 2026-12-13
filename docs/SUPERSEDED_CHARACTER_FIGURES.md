# Superseded: the cultivation figure

Superseded 2026-12-13. Wendell, on the Between walk test page: "This model in the beteeen walk should be one of our new
standard models. This is a sign this page needs to be composted and remade (if need be) in the new standards," and, told
the project rules still named the cultivation figure, "We need to change those rules then."

The standard bodies are the rigged bodies in `public/foundry/characters/manifest.json` that carry
`"adapter": "ual-tripo"`, loaded with `loadPortable` in `public/foundry/core.js`, which plays every shared-library clip
through the clip bank. sect-woman-b comes first: Wendell's Living Village Adventure 002 playtest (2026-12-07) passed it
with "character belongs in Calrunia; walking/running correct". The remade Between walk test page is
https://bars-engine.vercel.app/live/clip-bank-001/walk.html.

Nothing is deleted. These places still load the cultivation figure (`public/between/cult/`, `player-body.js`,
`walker.js`) at runtime, so they are left alone until a pull request moves each one to a standard body. Wendell decides
the order.

- The Between: `public/between/garden.js`, `land/land.js`, `land/cult-seat.js`, `farm/farm.js`, `clearing/clearing.js`,
  `arcade/scene.js`
- Calrunia and the sect: `public/calrunia/arrive/index.html`, `public/sect/heaven.html`, `public/sect/cult/cultwalk.js`
- Foundry pages: `public/foundry/proving-grounds.js`, `bare-mountain/page.js`, `first-hearth/page.js`, and the clip
  bank page `clip-bank.js` (its Woman and Man choices)
- Others: `public/coaching/walk/walk.js`, `public/ally-gate/figure.html`, `public/lantern/table/table.js`

The clip bank (`public/sect/cult/clipbank.js`) serves both kinds of figure, so a page keeps its clips when it moves.
The Average Dusk figure stays deprecated as before ([`DEPRECATED_DUSK_FIGURE.md`](DEPRECATED_DUSK_FIGURE.md)).
