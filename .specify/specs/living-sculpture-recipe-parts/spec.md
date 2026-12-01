# Spec: Living Sculpture villager parts, steered by the outfit recipes (slice 1)

## Ruling this stands on

Wendell chose B on look `lsc001-look-1` (2026-12-01): "Keep the recipes, replace the look". The cultivation kit keeps
its composition logic (outfit recipes, layer order, clips, pokes). The Living Sculpture look replaces its body, head,
hair and garment surfaces. Store records: ledger `2026-12-01-lsc001-ruling`, findings
`research-living-sculpture-compatibility-001-results`.

## Goal

Prove on one villager that a Living Sculpture body wearing an A2 training wrap can be driven by the outfit recipe fields
and still walk, raise its arms, take horse stance and kneel. This is a slice, not a library.

- game frame: village NPCs that share one world with Vesper and Sylva; immersive means an avatar moving in a space.
- roles: Architect (seams and contract), Regent (definition of done), art judgement on the look.
- job: recipe-steered Living Sculpture parts. scout: Tripo connector (garment mesh and rig), UAL clips through
  `public/sect/cult/clips.js` (motion), `ubc-body` passed over (step 2 keeps Vesper's own rig, so the UBC skeleton is not
  needed). existing: nothing in the record drew this before (preflight rung 5).

## Seam 1: what a recipe field steers

**Decision: a region deform on a Tripo-made garment set, with a variant piece only where the topology must change.**

- The garment comes from Tripo as one rigged mesh made from Round 3A figure A (`pictures/seam3-vesper-in-3a-set.jpg`).
  That mesh, worn as made, is recipe A2. A2 is the identity: no deform and no repaint.
- Each vertex takes a role (robe, sleeve, skirt, trim, sash, tail, trousers, wrap, band, shoe, bracer, skin) from its
  region: its height against the skeleton's landmarks, its distance from each arm bone axis, and its offset from the
  centre line. The painted texel adds only two facts: light or dark cloth, warm or cool.
- Texture colour never chooses geometry. Vesper's own Tripo segments and per-vertex colour were both tried first; colour
  roles tore the skirt and striped the palette (`pictures/seam1-segments-not-colour.jpg`).
- Another recipe moves each role by its difference from A2: hem height, robe ease and flare, sash height and tail
  length, trousers looseness, wrap ease. The palette moves each role by the ratio of the recipe colour to the A2 colour,
  so the painted light and shadow stay. In the fragment shader a cool dark texel in a robe or wrap region takes the
  trim or trousers colour, so the lapel band and the trouser puff follow the recipe.
- Proven dials (`pictures/seam1-recipe-dials.jpg`): hem 0.45 and 0.36, sash height 0.11 with tails 0.55, trousers loose
  0.07 with flare 0.04, a full palette swap. Each one walks.
- Limit of one shell: Tripo makes the skirt and trousers as one shell. A wide stance webs the crotch, a large hem
  lengthen (0.33) tears, and a flare opens notches at the hem (`pictures/limit-one-shell-skirt.jpg`).
- Variant piece (his A on lsr-slice1-look-1, 2026-12-01): two pieces. A second Tripo garment, painted from the 3A
  picture with the skirt removed (Tripo model 01a231ed-c413-7847-bda0-7c2af94e46d7, rigged 01a231ef-360d-76e1-b182-0378a64e06a6),
  gives full trousers to the waist (`DR_SPLIT`). The first garment keeps the robe, sash, tails and the skirt, cut at its
  old stitch to the trousers (`splitPieces`). The skirt hangs from the hip bone, blending to each thigh by depth, and
  carries no arm weight. Layer order trousers < skirt: at rest the trousers above the local hem are pressed inside the
  skirt and drawn 15% toward each thigh axis (`pressUnder`); after each pose or clip, a skirt vertex a thigh has come
  through is laid back over the trousers (`drapeOver`).
  Result (`pictures/seam1-two-pieces-*.jpg`): standing shows no trousers through the skirt; horse stance no longer
  webs; hem 0.33, hem 0.45 and flare 0.04 hold.
- Limit of two pieces (`pictures/limit-two-pieces-stride-kneel.jpg`): a thigh raised far forward (the kneel clip, the
  long walk stride) comes out in front of the skirt's front panel, with a ragged edge where the drape gives up. The next
  step is bone chains in the skirt panels (the #868 skirt chains), so each panel follows the thigh under it. That is his call.

## Seam 2: how the body takes the UAL clips

**Decision: an adapter on Vesper's Tripo rig. No re-skin to the UBC skeleton.**

- Vesper's Tripo rig has every bone `clips.js` needs. `VESPER_BONES` in `tools/living-sculpture/lsparts.js` maps the
  names, and an adapter object gives `clips.js` the bones, rest pose, frame and root it expects. `clips.js` runs
  unchanged (`pictures/seam2-ual-clips.jpg`: two walk phases, arms raised, kneel, horse stance).
- The kneel is the UAL `Fixing_Kneeling` clip. The plain bone-aim kneel sinks the body and is dropped.
- A few hair and face vertices were weighted to Tripo's `neutral_bone`, which hangs off the root and spiked in a crouch.
  The loader moves that weight to the head bone.
- `kneel.js` and `M.pokes` stay bound to the UBC body (they read a body under the cloth). The harness has a shell pokes
  check instead: an inner layer pushing out through an outer layer along the bone axis. Its counts are logged per pose.
  Most are `trousers>2`, the trouser puff measured wider than the skirt. That is a measuring artefact of a one-shell
  garment, so the counts are not a quality score.

## Seam 3: which villager is the slice

**Decision: Vesper's body (approved, `refine-embodiment-001/specimen/vesper.glb`, SHA-256 122c90f2…) wearing the A2 set
carried from the Round 3A figure.** Target: Round 3A (`drive-assets-2026-11-30/x/references/03a.png`), figure A.

- `dressFrom` carries each garment vertex from the source rest pose to Vesper's rest pose by its own skin weights
  (p' = Σ w · V_k · A_k⁻¹ · p, bones matched by name). It keeps the source's hands, drops the source head, and hides
  Vesper's own robe, trousers, boots and sleeves.
- The art loop matched 3A and Vesper: simplify to 0.28 of the faces with flat shading for Vesper's carved facets, skin
  re-tinted to Vesper's skin, the slate cloth lifted to 3A's charcoal, the bust paint flattened and pressed back to
  Vesper's chest line, Vesper's blue stand collar painted as neck so the neckline reads open as in 3A.
- Sylva is absent: no approved picture or model of her is reachable from a cloud thread.

## What is his call (stated on look 2, not fixed)

1. Raised-thigh poses (kneel, long stride): put the skirt panels on bone chains, or accept the slit read.
2. Body read: answered C on look 2 and built for look 3. `bodyTo` (seam 1, before binding) presses the bust back,
   draws the chest front toward an elliptic section 0.115 m deep and 0.19 m half-wide from 1.06 to 1.37 m (layers keep
   12% of their own offset), lets the waist out 20% across from 0.96 to 1.30 m, and thickens the forearm 15% and the
   sleeve over the upper arm 16% about the bone axis. The bust paint inside the chest window is pulled to the robe's
   mean value (clamp 0.4 to 2.5; green pendant texels kept). Measured first: Vesper's hands match the source's in length
   and width, so the hands are left as they are.
3. Light set: the harness uses one warm light rig; 3A is a grey studio. Values were matched by ratio, not absolute.

## Done when

One look row shows the slice beside Vesper and Round 3A: static front, side, back and three-quarter; the motion set
(two walk phases, arms raised, kneel, horse stance) with pokes per pose; the recipe dials; close-ups of torso, head and
legs. The art loop ran until only the calls above remained. No self-scored percentage.

## Not in scope

Rehabilitating the old cultivation library, more villagers, in-engine wiring of the village, committing the GLBs (they
wait for the model store).
