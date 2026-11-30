# How a place becomes a Blender-built environment

Tripo makes the characters. Blender builds the places and objects from a construction grammar: a short list of builders, each turning numbers into a piece. This page lists the steps, says what an AI lane does at each one and what Wendell checks by eye.

It was run once on 2026-11-30, headless in the cloud, on the mountain gate and on one hall at its four building stages. The pictures are in the project files under `blender-grammar/run-1/`; the cards are in `tools/blender-cloud/cards/`.

## The steps

**1. Say the place in plain words.**
Wendell, or a brief, says what is there: "The mountain gate: a red three-bay gateway on a paved approach, a gate hall behind it you walk through."
- AI lane: nothing yet.
- He checks: nothing. This is his sentence.

**2. Turn the words into a place card.**
The card is a small file. It names each piece, where it stands in metres, which way it faces, and its knobs. The gate card is `tools/blender-cloud/cards/gate-1.json`, eight lines.
- AI lane (Sonnet is enough): writes the card from the sentence, using only builders that exist. If the place needs a piece no builder makes, it stops and names the missing builder.
- He checks: the card's `says` line still matches his sentence.

**3. Build it with the grammar.**
`tools/blender-cloud/sect_grammar.py` reads the card and calls one builder per piece. The builders are kit.js's own rules, ported number for number, so the Blender gate and the live three.js gate share their proportions. Nobody models by hand.
- AI lane: runs one command. `blender -b -P sect_grammar.py -- card.json outdir`. About 30 seconds on the cloud CPU.
- He checks: nothing at this step.

**4. Look at the picture.**
The run writes a PNG from the card's camera, plus a report: triangles, parts, overall size in metres.
- AI lane: reads the picture before anyone else sees it, and checks the size against the card (a 7 m gate should measure about 7 m).
- He checks, by eye: the silhouette, the proportion of roof to columns, the colours, whether it feels like the sect.

**5. Steer by turning a knob, never by redrawing.**
Every change is a number on the card. The knobs today:
- hall: `w` width, `d` depth, `ph` column height, `stage` (plinth, frame, half, full, open), `tiers` (1 or 2), `lit` (doors glow), `through` (you can walk through the middle bay), `openFront`
- paifang gateway: `w` width, `h` height, `stage` (raw timber or finished)
- every piece: `at` (where, in metres), `turn` (degrees)
His note "make the gate wider" becomes `w: 7` to `w: 9`, and the run happens again. A note no knob can carry ("the roof should curl less") means the grammar needs a new knob. That is a build job for a Sonnet lane, with the note as its test.
- He checks: the next picture answers his note.

**6. Ship the piece.**
The same run writes a `.glb` for the game and a `.blend` for hand fixes.
- AI lane: copies the `.glb` into `public/sect/heaven/models/` and places it with `layout.js`, in a bars-engine pull request with the `ship-next` label.
- He checks: the piece in the live world.

## What the first run showed

- The gate card built 276 parts, 12,092 triangles, 10.9 by 13.5 by 7.0 metres.
- The four-stage hall card built 372 parts, 13,184 triangles. Changing only `stage` gives the four eras of building.
- Materials are flat colours. kit.js paints stone courses, lattice doors and the teal-and-gold beam onto canvases; those textures are not ported yet. The gateway's plaque has no lettering yet.

## Not checked

- The Blender gate was not set beside a picture of the live three.js gate.
- The `.glb` was not loaded into the game.
- The mesh QA gate (floating parts, normals) was not run.
- Only two of kit.js's builders are ported: hall and paifang. Pine, banner, crag and the rest are not.

## Round 2 (2026-11-30, after his yes on `bge-steps-look-1`)

- Ported to `sect_grammar.py`, number for number: `pine`, `banner` and `crag` (kit.js pine and banner, crag.js `cragRock`: the ledged pillar cliff with warm facets and ledge pines and bushes). Card: `cards/kit-pieces.json`. The crag differs from the live one in two ways: it has no `heightAt` (the face stops at `bot` metres, and the piece stands with that foot on the ground) and a flat cap closes its top.
- Textures: `sect_textures.py` redraws kit.js's canvas textures (stone courses, paving, plaster, the teal-and-gold beam, tile channels, lattice doors lit and unlit, bark, banner, the plaque lettering) with the same seeds and call order, and writes `sect_tex/*.png`. Run it once; `sect_grammar.py` wears them. The glTF drops the tile bump map; Blender renders it.
- Gate in the live sect: `cards/gate-thunder.json` (the 9 by 6.5 m Thunder gate) became `public/sect/heaven/models/sect-gate-thunder.glb`. `BLENDER_PLACES` in `layout.js` names it; `heaven.html` stands it where world.js tagged the three.js gate and hides that one. `?blender=0` shows the three.js gate.
- QA (blender-asset-qa, game profile) on `gate-1`: pass, no errors. Fixed on the way: missing UVs, bump map colour space, zero-length roof edges, hidden bottom faces z-fighting what they rest on, a plaque plane 0.5 mm off its board. Accepted warnings: UV overlap (every face uses 0..1 like BoxGeometry, so these meshes are not for baking) and four hidden back-to-back contacts.
- Not checked: the crag and pine card fails the z-fight check between the dark and light needle pads (kit.js lifts the light pad 0.018 h; same rule, accepted); the crag was not set beside the live crag.

## Round 4 (2026-11-30, after his A on `bge-places-look-1`): Elders' houses, lieutenants' house, dojo

- Eight cards in `cards/round-4/` (six Elders' houses, one lieutenant's house used for all thirty, the dojo). Each is a closed shell: stage `full`, no walk-through bay, painted door. Interiors are not built; the live rooms stay three.js.
- Gates were written first (`gates/round-4.json`, commit 1f801540) and are checked by `python3 check_gates.py gates/round-4.json OUT cards/round-4`. `bash run_round4.sh OUT` builds all eight, runs the mesh QA and then the gates. `sect_grammar.py --phone` adds a 390 x 844 render at a 1.6 m eye and measures the silhouette from alpha.
- Result: all gates pass (footprint and height in metres, 66,038 triangles in all, mesh QA clean, phone frame, heights ordered like the rooms). `amendment_1` in the gates file records the one change made after the first run (viewer distance for R6).
- Not wired into the live sect: the three.js rooms are enterable and a closed shell on top would shut them. The GLBs sit in `public/sect/heaven/models/sect-<card>.glb`.
- Not covered: the five 14 x 10 Elder houses differ only by height; per-face dress needs new grammar knobs.
