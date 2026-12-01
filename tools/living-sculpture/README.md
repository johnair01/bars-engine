# Living Sculpture recipe parts: render harness

This harness dresses Vesper (the approved Living Sculpture body) in the Tripo-made A2 training wrap, moves the garment
by an outfit recipe, plays UAL clips on it, and shoots the sheets for a look. Spec:
`.specify/specs/living-sculpture-recipe-parts/spec.md`.

It is a test bench, not game code. Nothing in `src/` or a live page imports it.

## Files

- `ls.html`, `ls.js`: the page. `LSC.load(subject)`, `LSC.pose(name)`, `LSC.clip(name, t)`, `LSC.shot(view, opts)`,
  `LSC.pokes()`.
- `lsparts.js`: the seams. `dressFrom` carries each source garment vertex onto Vesper's skeleton by bone name.
  `addDressParts` gives each vertex a role by region. `applyDressRecipe` deforms by the recipe's difference from A2 and
  repaints by role. `VESPER_BONES` maps Vesper's Tripo bones onto the names `public/sect/cult/clips.js` reads.
- `mods.js`: the compatibility diagnostic's palette and shader helpers (lsc001), still imported by `ls.js`.
- `shoot.cjs`: Playwright runner. `cmp.py`: crops each picture to the figure and sets them side by side at one height.
  `sheet.py`: plain grid sheets.
- `recipes.json`: the recipe dials shown on the look (A2 is the identity; each entry overrides A2 fields).
- `jobs/final.json`: the full set of pictures for the look.

## Subjects

`B0` Vesper as approved. `DR` Vesper in the A2 set with recipe A2. `DR0` the raw carried garment. `DRDBG` the roles as
flat colours. `DR2` to `DR5` come from `recipes.json`. Set `DR_DEBUG` to paint roles over any recipe.

## Rebuild (cloud or local)

```
mkdir -p /tmp/lsc/www /tmp/lsc/deps
cd /tmp/lsc/deps && npm init -y && npm i three@0.169.0 three-mesh-bvh@0.8.3 meshoptimizer@0.22.0
cp -r <bars>/public/between/cult /tmp/lsc/www/cult
cp <bars>/public/between/look-data.js /tmp/lsc/www/
mkdir -p /tmp/lsc/www/sect && cp -r <bars>/public/sect/cult /tmp/lsc/www/sect/cult
ln -s /tmp/lsc/deps/node_modules /tmp/lsc/www/nm
cp <bars>/tools/living-sculpture/{ls.html,ls.js,lsparts.js,mods.js} /tmp/lsc/www/
cp vesper.glb /tmp/lsc/www/          # SHA-256 122c90f29e728bb7accaa8372b7ceb50f0ba79f88cd3271cb3d99ee54b6f1fe8
cp a2src-rigged.glb /tmp/lsc/www/a2src.glb   # SHA-256 73115da6dd6c76c759e50656b955ad63c2c110021b905711a1fd806d49a8f3ff
cp a2trou2-rigged.glb /tmp/lsc/www/a2trou2.glb  # SHA-256 67a033043323fb96cfb7dbd6a20c5efb70fd0b9714c522e5655849e1d112bd0f
cp shoot.cjs cmp.py sheet.py dbg.cjs recipes.json run5.sh sheets5.sh /tmp/lsc/ && cp -r jobs /tmp/lsc/
```

The trousers piece is Tripo model `01a231ef-360d-76e1-b182-0378a64e06a6` (rigged), saved at
`living-sculpture-recipe-parts-001/tripo/a2trou2-rigged.glb`.

The two GLBs are not committed. Vesper lives in the project files at `refine-embodiment-001/specimen/vesper.glb`. The A2
set is Tripo model `01a231c6-7f19-7ba2-8b88-c78134b810bd` (rigged), saved at
`living-sculpture-recipe-parts-001/tripo/a2src-rigged.glb`. Both move to the model store once it ships.

## Two pieces (look 2)

Set `DR_SPLIT: "a2trou2.glb"` to wear the separate trousers under the cut skirt. `./run5.sh out/r5` shoots every file in
`jobs/r5/` in its own page; `./sheets5.sh out/r5` builds the five look sheets. Debug: `DR_TROURED` (trousers red),
`DR_HIDETROU`, `DR_DRAPE: false`, `DR_REACH`, `DR_DEEP`, `DR_SHRINK`, `DR_SKW` (skirt weights), and
`node dbg.cjs "<expression>"` with `LSC.probe(view, nx, ny)` or `LSC.dbg()`.

## Run

```
cd <bars>/tools/living-sculpture
LSCVARS="{\"DR_RECIPES\":$(cat recipes.json)}" PAGE=ls.html NODE_PATH=$(npm root -g) node shoot.cjs out/final jobs/final.json
python3 cmp.py sheet.jpg "A2=out/final/st-front.png" "Vesper=out/final/b0-front.png"
```

Shoot each recipe subject in a fresh page (one job file each) when the sheet must be exact. In one long page a recipe
applied after a posed clip can pick up state from the clip and open a spike at the hem. About 20 seconds a subject on
SwiftShader.

## Body read (look 3)

`bodyTo` in `lsparts.js` replaces `chestTo` as the shape passed to `dressFrom`: chest section, waist let-out, forearm
and sleeve thickness, all matched to Vesper. Tune with `DR_BODY` (`zc`, `hx`, `fy0`, `fy1`, `keepK`, `waist`, `wy0`,
`wy1`, `wy2`, `fore`, `upper`); `DR_BODY: false` returns to `chestTo` alone. `DR_CHESTWIN` moves the bust paint window
and `DR_CHESTPAINT` sets how hard it pulls. `./run5.sh out/r7` reshoots everything; the look-3 sheets are in
`living-sculpture-recipe-parts-001/round6/`.

## Hem leash and hem smoothing (look 8)

His A on `lsr-slice1-look-7-research-1` ran research tests 1 and 2 (record `2026-12-01-game-cloth-reads-right`).
`clothRelax` now finds the hem as the fold at the bottom of the closed skirt shell (40 columns round the hips), smooths
each hem particle's move from rest along the loop (Taubin, `smooth: 5`, the two rows above follow over `smoothIters: 12`),
and keeps bend springs between opposite neighbours (`bend: 0.5`). The leash (`leash`, metres, off by default) is there
for the test; alone it did not lower the hem jump. The skirt draws with a 3 cm depth bias (`DR_SKIRTBIAS`, 0 turns it
off). `LSC.LS.hemStats(F)` gives the hem numbers; `shoot.cjs` logs them per shot. `./runh.sh out/x name='{json}' ...`
shoots `jobs/h/t.json` for each config in a fresh page. `jobs/f/` is the look-8 set (old: `DR_SKIRTBIAS: 0`,
`DR_CLOTH: {smooth: 0, bend: 0}`).
Tried and dropped: collision against the posed trouser mesh (along the leg axis and at triangle centres), opening the
side slits round a raised thigh, larger thigh capsules (liftK 1 to 1.5), gravity 0.002 to 0.003.
