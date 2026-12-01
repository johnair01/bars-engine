# Plan: Living Sculpture recipe parts (slice 1)

## Architecture

- `tools/living-sculpture/lsparts.js` holds the three seams as functions:
  - `loadVesper` and `VESPER_BONES`: the adapter that lets `public/sect/cult/clips.js` drive Vesper's Tripo rig.
  - `loadSource` and `dressFrom`: carry the Tripo A2 garment onto Vesper's skeleton by bone name; simplify and flat shade.
  - `addDressParts`, `dressRole`: role per vertex by region; seam copies share one role.
  - `applyDressRecipe`, `deformDress`, `paintDress`: deform by the recipe's difference from A2, repaint by role ratio.
  - `crotchFix`, shell `pokes`: the crotch weight split and the layer check.
- `tools/living-sculpture/ls.js` is the page that loads a subject, poses it, plays a clip and shoots a view.
- Recipe fields are the A2 object in `lsparts.js` (robe, sash, trousers, legwraps, shoes), the same field names as the
  cultivation kit's `make/parts.json` outfit recipes.

## Order

1. Seam 2 first (motion), because a garment that cannot walk is not worth dressing.
2. Seam 3 (carry the A2 set onto Vesper), then the art loop against 3A and Vesper.
3. Seam 1 (recipe dials), each dial checked standing and walking.
4. Sheets and one look row.

## Next slices (after his answer)

- If he pays for the layered skirt: segment the Tripo A2 mesh (`tripo_segment_model`) or make a second garment with
  the skirt alone; give the skirt its own weights so horse stance and long hems hold.
- Port `lsparts.js` from the harness into a runtime module only when a village page needs a dressed villager.
