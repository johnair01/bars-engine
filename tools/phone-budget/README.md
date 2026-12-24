# Phone budget

Wendell, 2026-12-08: "We want this to be a fast and clippy game and once a model is accepted we need to make sure it
doesn't jack up the cost of running the page."

Four tools keep an accepted model from making a page slow on a phone.

| Tool | What it does |
|---|---|
| `budgets.json` | The limits per asset class (character, hero_prop, prop, hand_tool, plant, building) and per page. |
| `optimize.mjs` | Runs after a model is accepted. Writes phone LOD files, textures cut to the class size, meshopt or Draco compressed, and a report with before and after numbers. |
| `compare.mjs` | Renders the source and each LOD side by side, whole and close up. A person looks at it before a LOD ships. |
| `textures.mjs` | Cuts a model's textures to a phone size (`node textures.mjs in.glb out.glb 512`); mesh untouched. |
| `gate.mjs` | Loads a page as an iPhone would and refuses it when triangles, draw calls, texture memory or download pass the page budget. |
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

## What the village pass taught (2026-12-10, halved budgets)

Measured with `gate.mjs` on the launch village (`living-village-adventure-010` before, `-011` after):

| | before | after | budget |
|---|---|---|---|
| draw calls | 137 | 72 | 75 |
| texture memory | 131 MB | 26 MB | 48 MB |
| triangles | 299k | 191k | 150k |
| download (raw, three.js included) | 18.3 MB | 5.2 MB | 4 MB |

- Five Tripo bodies at 2048 px were 112 of the 131 MB. At 512 px (`textures.mjs`) they look the same at phone size.
- Merging flat-shaded and smooth meshes in one batch needs the flat ones un-indexed with face normals; that halved the draws.
- The sun shadow map re-draws the nearby village and the Mirror a second time; on a touch screen 011 drops it for one instanced blob under each body.
- `--permissive` to 25k on the Mirror smears the texture badly at the 7 m spawn view. The Mirror stays 50k.
- The gate's download figure is bytes over the network (compressed, headers included), the thing a phone pays; the decoded size is printed beside it and `--decoded` gates on that. three.js is 1.3 MB decoded and about 0.3 MB on the wire.
- The dressed homestead (`village-homestead-002/home.html`) drew 4.9M triangles (7.05M with the shadow pass) in 837-1001 draw calls: 1,000 trees and 5,500 mid props as instanced meshes plus 24.7k grass tufts across 85 x 95 m, none culled per instance. Zero-scale soil layers cost nothing (frustum-culled at the origin).
- `phone.js` (live, loaded by home.html; sources /mnt/project-files/phone-budget/homestead-phone/) expands the instances, merges them with the village batcher into 20 m cells in three meshopt detail sets chosen by distance (40%, 10%, 2.5%; far small props dropped), chunks the grass into 24 m cells hidden beyond 24 m, and thins the soil ground cover to 30%. A touch screen gets no sun shadow map. Result: 7.05M to 1.52M triangles, 1001 to 206 draw calls, 3.6 MB on the wire; the phone-size frame looks the same. `?phone=0` draws the scene as built.
- bridge.js picks the scene with `/home\.html/` on the path, so a test copy of the page must have `home.html` in its name (`phone-home.html` works, `home-copy.html` loads the village).
- A skinned body built with `frustumCulled = false` is drawn even behind the camera; a padded bounding sphere and `frustumCulled = true` saved 28k triangles on the launch village.

## Homestead and launch village, second round (2026-12-10 evening)

Same runtime pass (`phone.js`, shared by `village-homestead-002` and `mountain-passage-homestead-001`), now with:
- the farm kit's three soil layers drawn as two views (full detail within 12 m, a 30% copy to 36 m, nothing outside the view), because an InstancedMesh cannot be frustum culled per instance;
- flagstone paths: a 44-triangle stone loses its underside, and far from the camera its edge, in 10 m pieces so the batcher's cells can be culled (cell is chosen by mesh origin, so each piece needs its own origin);
- LOD for lattice ground only. Meshopt on flagstones wrecks them (checked by screenshot), so `isGrid` limits it to PlaneGeometry grounds;
- the compost station (250k triangles in a few non-indexed meshes) swaps to a 12% copy past 24 m; grass chunks thin out with distance; `?dense=0` returns to the first-round settings.
Results (gate, software GL, iPhone 13): Mountain Passage homestead 336k to 123k tris, 68 draws, passes. Homestead 002 1.52M to 0.92M tris, 224 draws, still over (static house meshes about 250k, prop LOD sets about 350k, grass); the rest needs fewer or lighter props at build time. Launch village: five `clips.json` files (2.2 MB on the wire) cut to 35-37 clips each (fighting, swimming, crouch, sprint dropped), download 4.3 to 3.6 MB; tris 145-149k and draws 71-77 sit on the limit.
