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

## What round 2 added (2026-11-30, after "Yes, build places this way")

- Builders now ported number for number: `pine`, `banner` and `crag` join `hall` and `paifang`. The pine's trunk path is a uniform Catmull-Rom curve where kit.js uses three's centripetal one, so a pine's lean can differ by a few centimetres. Card knobs: pine `h`, `lean`, `seed`; banner `h`, `w`; crag `rim`, `drop`. Cards: `cards/kit-1.json`, `cards/crag-1.json`.
- Textures: `sect_textures.py` redraws kit.js's canvases (stone courses, plinth, paving, earth, plaster, the teal-and-gold beam, tile channels, lattice doors, bark, banner) with the same seeds and sizes into `textures/*.png`. `sect_grammar.py` wears them as image textures with kit.js's repeats, and the GLB carries them. Run `python3 tools/blender-cloud/sect_textures.py` once when kit.js's painting rules change.
- The plaque still has no lettering (kit.js paints it with a CJK font the cloud does not have).
- The QA gate (`.claude/skills/blender-asset-qa`, profile `game`) ran on the gate: 276 meshes, no flipped normals, no non-manifold or degenerate parts, every part has a UV map. It reports 20 coplanar pairs (column and drum bottoms resting on the plinth, never seen) and 80 floating parts (the rafter ends, which kit.js places 0.1 m under the eave tile). Both are kit.js's own placement and were left as it has them.
- The gate's `.glb` is `public/sect/heaven/models/gate-blender.glb`. `heaven.html` loads it into the great court at local (-14, 0, 14) so it can be compared in the world; delete the marked block in `heaven.html` to drop it.

## What the first run showed

- The gate card built 276 parts, 12,092 triangles, 10.9 by 13.5 by 7.0 metres.
- The four-stage hall card built 372 parts, 13,184 triangles. Changing only `stage` gives the four eras of building.
- Materials are flat colours. kit.js paints stone courses, lattice doors and the teal-and-gold beam onto canvases; those textures are not ported yet. The gateway's plaque has no lettering yet.

## Not checked

- Crag was built from its own rules but not set beside the live crag, which is cut to the terrain and needs the heightfield.
- Pine needle pads and branches follow kit.js's random sequence; they were checked by eye against the three.js pine, not by number.
- The `.glb` in the live sect was not walked through with the avatar (no collision was added for it).
