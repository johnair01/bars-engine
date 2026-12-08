# Phone budget

Wendell, 2026-12-08: "We want this to be a fast and clippy game and once a model is accepted we need to make sure it
doesn't jack up the cost of running the page."

Four tools keep an accepted model from making a page slow on a phone.

| Tool | What it does |
|---|---|
| `budgets.json` | The limits per asset class (character, hero_prop, prop, hand_tool, plant, building) and per page. |
| `optimize.mjs` | Runs after a model is accepted. Writes phone LOD files, textures cut to the class size, meshopt or Draco compressed, and a report with before and after numbers. |
| `compare.mjs` | Renders the source and each LOD side by side, whole and close up. A person looks at it before a LOD ships. |
| `gate.mjs` | Loads a page as an iPhone 13 would and refuses it when triangles, draw calls, texture memory or download pass the page budget. |
| `meter/index.html` | Live at `/live/phone-meter/`. Opened in Safari on his iPhone, it runs any live page for 30 seconds and reports the real frame rate. |

## Setup

    cd tools/phone-budget && npm install      # gltf-transform, meshoptimizer, draco, sharp, three
    # Playwright comes from the container (NODE_PATH); Blender only for blender/bake_lod.py

## After a model is accepted

    node optimize.mjs <accepted.glb> <class> out/<name> [--compress draco]
    node compare.mjs out/<name>-sheet.jpg [--yaw -90] <accepted.glb> out/<name>.lod0.glb ...
    # look at the sheet; then publish the LOD files beside the master and point the page at them
    node gate.mjs https://bars-engine.vercel.app/live/<page>/index.html --swap <master.glb>=out/<name>.lod0.glb

`--compress draco` when the page only sets a `DRACOLoader`; meshopt (the default) needs
`loader.setMeshoptDecoder(MeshoptDecoder)` from `three/addons/libs/meshopt_decoder.module.js`.

## What the first run taught (2026-12-08)

- meshopt simplify on a Tripo mesh stops at the UV seams: the Lanternroot Mirror stops at 47k of 200k triangles. That
  stop is safe; the texture held. Forcing it across the seams (`--permissive`) smeared the texture into stripes.
- A quick Blender rebake (`blender/bake_lod.py`) reached 20k but left black cracks and a soft crest. It is a start for
  the rebake ticket, not a shipping path yet.
- Cutting the 5k warrior to 3k tore holes in the trousers and smeared the face. A LOD that saves less than half is now
  skipped.
- On the village page the Mirror is drawn twice a frame (shadow and colour), so its 200k triangles cost 400k a frame.
- The village's real phone cost is 2,900 draw calls a frame, not triangles. Merging static meshes and instancing is
  the next and largest saving.
- The cloud renders in software, so its frame rate only compares runs. Only the meter on a phone says "30 fps".

## Not built yet

KTX2 GPU textures (needs the KTX-Software binary in the container), impostor cards for far LODs, skinned rebakes, and
the gate wired into `put_live_files` so an over-budget GLB is refused at publish. Each is a ticket.
