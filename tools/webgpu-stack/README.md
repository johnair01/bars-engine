# WebGPU starter stack (bars-engine)

Integration of the Directed "AI-Directed WebGPU Game Starter Stack" pack
(`https://directedgames.com/packs/webgpu-starter-stack.md`) into bars-engine, in the pack's stage order.
`stack.json` is the machine-readable record; the council MCP tools `webgpu_stack_*` read it and the maps below.

## Stages

| Stage | Pin | Licence | Status |
| --- | --- | --- | --- |
| FoundationGuard | `a3c8647` | MIT | Setup run locally with `--no-allow-list`: wrote `foundationguard.json`, `APPROVED.md`, `HANDOFF.md`, `REJECTED.md`, `ASSETS.md`, `STRUCTURE_LOG.md`, baselines and hook configs. `fg/` (about 3.3 MB) is not vendored: run `tools/webgpu-stack/setup-foundationguard.sh`. Setup exited 1 because the repo's existing test suites fail without installed dependencies. |
| Workbench | `375aa42` | Apache-2.0 + Commons Clause v1.0 (local tooling only) | `workbench/calrunia/` project with `map-editor.config.mjs`, `kit.json` and two derived maps, `maps/trade-deck` and `maps/living-ship`. Checked with Workbench's `schema.mjs` and `check.mjs`. |
| Directed Lighting | `3fb1aea` | MIT | Calrunia deck and living ship moved to three.js 0.187 `WebGPURenderer` (`await renderer.init()`) with `createDirectedLighting(renderer, scene, camera, { debug })`; hand-built EffectComposer passes and GLSL sky domes removed; deck water is a TSL `MeshBasicNodeMaterial`. `?dl-debug=1` exposes `__directedLighting`; `B` toggles the rig. Directed Ocean's own README asks teams to talk to Directed before a port; the rig is used unmodified from its pinned commit. |
| Directed Ocean | `d667daf` | MIT | `public/calrunia/ocean.html`: upstream ocean page loaded from pinned jsDelivr GitHub URLs, with a link back to `/calrunia/deck`. WebGPU with its own WebGL2 fallback. |
| Sculta | `bdf8553` | GPL-3.0-or-later | Separate CLI process only (`npx -y sculta-3d@0.4.7 eval --strict`), never embedded. Command planning in `pipeline.mjs`. |
| Hullyeah | `da43dee` | MIT OR Apache-2.0 | `npx -y hullyeah-3d@0.4.0 eval --strict --quantize` in `pipeline.mjs`. |
| glTF-Transform | `c5cfdeb` | MIT | Existing `tools/phone-budget/optimize.mjs` (@gltf-transform 4.5.1) is the last pipeline step; check the result in the Directed GLB Viewer (`https://directedgames.com/viewer/`). |

## What changed in the Calrunia pages

- `scripts/build-calrunia-deck.mjs` and `scripts/build-calrunia-arrive.mjs`: import maps pin `three@0.187.0`
  (`three` -> `three.module.js`, `three/webgpu` -> `three.webgpu.js`, `three/tsl`, `three/addons/`) and
  `directed-lighting` from
  `https://cdn.jsdelivr.net/gh/directed-games/directed-lighting@3fb1aea8cdfeb979918d65e3157dbc85b4dcdb40/src/index.js`.
  `three` maps to `three.module.js` because Directed Lighting's LightProbeGridWebGL addon imports WebGL-only classes
  (`WebGLCubeRenderTarget`, `WebGL3DRenderTarget`) from `three`; the WebGPU renderer and TSL still come from
  `three/webgpu` and `three/tsl`.
- `content/calrunia/deck/kit.js`, `deck-page.js`, `parts/sky.js`, `parts/water.js`: WebGPURenderer, no composer,
  Directed Lighting rig, TSL water; stars and lights stay. The kit imports the TSL names its water material uses
  from `three/tsl`.
- `content/calrunia/arrive/living-ship.js`: same port for the living ship; stars, world ring and lights stay.
- Rebuild the pages with `node scripts/build-calrunia-deck.mjs` and `node scripts/build-calrunia-arrive.mjs`
  (outputs in `public/calrunia/` are gitignored), or from Workbench with the project's two actions.
- `public/calrunia/ocean.html` adds the open-sea page.

## Preflight and cave GLB repair

Preflight ran Khronos `gltf-validator` on all 82 glTF files: 21 failed, all in `content/ontology-game/cave/`:

- 7 `daemons`: `GLB_CHUNK_LENGTH_UNALIGNED`.
- 12 `spirits`: `ACCESSOR_MIN_MISMATCH` / `ACCESSOR_ELEMENT_OUT_OF_MIN_BOUND` with `KHR_mesh_quantization`.
- 2 `player` bodies: `bufferView.byteStride` values below 4 (`VALUE_NOT_IN_RANGE`), mismatched morph target attribute counts, non-normalized skin weights, joints used with zero weight and skinned mesh nodes that were not roots.
  170 asset references were scanned; 144 naive lookups were unresolved, mostly loader base paths and gitignored
  build outputs. All CDN URLs returned 200.

`node tools/webgpu-stack/repair-cave-gltfs.mjs` pads GLB chunks to 4 bytes (daemons), recomputes accessor
min/max from the buffer data and pads chunks (spirits), and repairs the two player bodies: quantized VEC3
attributes with `byteStride` 3 are repacked to stride 4, the two morph targets whose accessor counts did not
match the base primitive (both weights 0) are removed, weights are normalized to sum 1, joints with zero weight
are zeroed, the skinned mesh nodes are moved to the scene root, unused accessors and bufferViews are dropped and
the BIN chunk is rebuilt with aligned bufferViews. `--write` edits in place; without it the script only reports.
Run with `--write` on the original files, it repairs all 21 files and reproduces the two committed player
binaries byte for byte. Khronos `gltf-validator` reports 0 errors and 0 warnings on all 21 files, and 0 errors,
0 warnings, 0 infos and 0 hints on the 2 player bodies. The 21 repaired binaries are committed with this branch.
`node tools/webgpu-stack/preflight.mjs [--json] [--network] [--write]` repeats the dependency-free checks.
Workbench schema and fit checks report 0 schema errors and 0 living-ship findings; the trade deck keeps 4 fit
notes (the crew bell overhangs the pier edge and the studio boats sit close together), which are layout notes, not errors.

## Derived Workbench maps

`workbench/calrunia/` holds the Workbench project for the two Calrunia scenes:

- `maps/trade-deck`: the pier (x=0, z from 11 to -12), the money boat at the berth (3.85, -2), the return boat
  (-3.85, 2), three studio boats, the crate and spirit on the boat, lectern, crew bell and tide post.
- `maps/living-ship`: the ribbed chamber, round door at z=4.5, the island at (0, -21), the den, the garden,
  the bud and three grown chambers on the rim.

Positions come from the scene constants (`PIER`, `BERTH`, `RET`, `IC`, `DEN`, `ZW`, `studio.js`, `ISLAND`);
procedural placements are marked approximate in the map notes. Run Workbench against `workbench/calrunia`
(`map-editor.config.mjs`) or validate with its modules:

```sh
node --input-type=module -e "import {checkFile} from '../Workbench/src/schema.mjs'; ..." # see PR notes
```

## Asset pipeline

```sh
node tools/webgpu-stack/pipeline.mjs plan --name lantern --script art/lantern.sculta --class prop
node tools/webgpu-stack/pipeline.mjs run  --name lantern --script art/lantern.sculta --class prop
```

`plan` prints the Sculta -> Hullyeah -> phone-budget commands and the Directed GLB Viewer check. `run` executes
them in order from the repo root, stops on the first failure, and writes a receipt with commands, exit codes and
output hashes to `out/webgpu-stack/receipts/<name>.json`.

## Council MCP tools

`src/lib/mcp/webgpu-stack-tools.ts`, wired into the MCP route and the `council:read` allow-list:

- `webgpu_stack_status`: stage pins, licences, status and unverified items.
- `webgpu_stack_preflight`: recorded preflight findings and repair status.
- `webgpu_stack_list_maps` / `webgpu_stack_read_map`: the derived Calrunia Workbench maps.
- `webgpu_stack_asset_plan`: the asset pipeline command plan for one Sculta script.

## Manual WebGPU check

The cloud browser could not keep a WebGPU device, so run this check by hand in a browser with WebGPU:

1. Rebuild the pages, serve `public/`, and open `/calrunia/deck/?dl-debug=1`, `/calrunia/arrive/?demo=1` and
   `/calrunia/ocean.html` with `navigator.gpu` available.
2. In DevTools, confirm `await navigator.gpu.requestAdapter()` returns an adapter, each page renders, and the
   console shows no errors.
3. On the deck and living ship, confirm `window.__directedLighting` is set and the `B` key toggles the lighting rig.

Result on 2026-12-15: run in headed Chromium 160 (`Google Chrome for Testing 160.0.8195.19`) under Xvfb with the
bundled SwiftShader Vulkan adapter (`vendor: google`, `architecture: swiftshader`), so this is a software adapter,
not a hardware GPU.

- Deck (`?dl-debug=1`): rendered on `WebGPURenderer` / `WebGPUBackend` (`isWebGPUBackend: true`), 16 frames, 11
  parts; one `webgpu` canvas context, 544 submits. `window.__directedLighting` was present and enabled; `B` toggled
  `enabled` true, false, true. One console error: `404` for `/favicon.ico`.
- Living ship (`?demo=1`): rendered on `WebGPURenderer` / `WebGPUBackend` (`isWebGPUBackend: true`), 17 frames,
  status `demo`; one `webgpu` canvas context, 576 submits. `window.__directedLighting` was present and enabled; `B`
  toggled `enabled` true, false, true. No console errors.
- Ocean: one `webgpu` canvas context, 5 submits; waves, island, barge and buoy rendered. No console errors. This
  page has no `window.__directedLighting`. Its hidden status node still reads "Preparing wave field…"
  (`statusVisible: false`).

The earlier Chromium check with `navigator.gpu` hidden ran the same three pages on their WebGL2 fallback (deck: 11
parts, 49 frames; living ship: 33 frames; ocean rendered) with no console errors.

## Not checked

- The WebGPU check ran on SwiftShader, a software adapter; no hardware GPU was available in this VM.
- Sculta, Hullyeah and `tools/phone-budget/optimize.mjs` were not run here.
- `tools/webgpu-stack/setup-foundationguard.sh` was not run end-to-end after it was written; the same steps
  were run by hand (`python3 ../Foundation_Guard/fg/setup.py --no-allow-list`).
