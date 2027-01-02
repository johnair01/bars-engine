# Deprecated: the cultivation figure

Deprecated 2026-12-25 (Wendell: "We don't use this model it should be depricated."). Do not use `public/between/cult/`
(or its copies and loaders) for new pages, tests, previews, looks or briefs. New work uses the sect characters in
`public/foundry/characters/`.

It had already been retired once: `character-studio-006e/character-parts.json` in the live store records
"that figure is retired (cultivator model failed, 12-04)". The repository rules never picked that up.

Wendell, 2026-12-13: "Swap them all now." The runtime pages below that built the cultivation figure now get a Foundry
standard body through `public/foundry/standard-figure.js`, and `?figure=cult` brings the old figure back for comparison
([`SUPERSEDED_CHARACTER_FIGURES.md`](SUPERSEDED_CHARACTER_FIGURES.md) lists which pages moved and the moves the standard
bodies can't do yet). The list stays as the record of what still carries the figure's code.

Nothing is deleted. These files still name or load the figure, so they are left alone until a pull request replaces each
one. Wendell decides the order. Specs under `.specify/specs/` that ask for a cultivation character are out of date on
that point.

- `art/between/tea-drink/build.py`
- `content/calrunia/arrive/living-ship.js`
- `content/ontology-game/cave/bake_cult/bake.html`
- `content/ontology-game/cave/cave-test.mjs`
- `content/ontology-game/cave/cave.js`
- `content/ontology-game/cave/cult-figure.js`
- `public/ally-gate/figure.html`
- `public/between/arcade/scene.js`
- `public/between/clearing/clearing.js`
- `public/between/farm.html`
- `public/between/farm/farm.js`
- `public/between/garden.js`
- `public/between/land/cult-seat.js`
- `public/between/land/land.js`
- `public/coaching/walk/walk.js`
- `public/foundry/bare-mountain/page.js`
- `public/foundry/first-hearth/page.js`
- `public/foundry/proving-grounds.js`
- `public/lantern/table/table.js`
- `public/sect/cult/cultwalk.js`
- `public/sect/heaven.html`
- `scripts/build-calrunia-arrive.mjs`
- `scripts/build-ontology-game.mjs`
- `scripts/regalia/bake_fold_sculpt.py`
- `scripts/regalia/dump_shells.html`
- `scripts/regalia/make_fold_normals.py`
- `src/lib/cultivation/__tests__/belly-rules.test.ts`
- `src/lib/founder-gate/__tests__/content.test.ts`
- `src/lib/founder-gate/content.ts`
