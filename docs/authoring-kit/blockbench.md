# Authoring Kit stage 1: Blockbench bridge

Blockbench (v5.2.4, GPL-3.0, last upstream push 2026-12-12, not archived) is an editor for low-poly models and
pixel-art textures that exports `.bbmodel` sources and `.glb` files. Models, textures and exports stay the creator's.
The Directed spec targets Three.js ^0.129.0; bars-engine carries three 0.160.0, whose `GLTFLoader` and
`AnimationMixer` load glTF 2.0. No package was added.

## What Stage 1 adds

- `src/lib/blockbench/inspect.ts`: `parseBbmodel`, `inspectGlb` and `checkBlockbenchExport`, pure TypeScript with no
  Three.js, Node buffer or browser dependency. It reads the `.bbmodel` meta, cubes, outliner groups (pivots),
  textures and animation names, and the GLB header, JSON chunk, mesh primitives (`TEXCOORD_0`), nodes (transforms and
  names) and animation clip names.
- `src/lib/mcp/blockbench-tools.ts`: two Council MCP tools, `blockbench_check` (read only) and
  `blockbench_register`.
- `src/lib/mcp/council-tools-base.ts` adds `BLOCKBENCH_TOOLS` to the tool list beside the Asset Foundry tools, and
  `src/lib/mcp/council-route-api.ts` dispatches both names to `callBlockbenchTool` with the caller's author stamp (`authorStamp(who, byOf(args))`), so each
  registered revision records the real author. `src/lib/mcp-oauth/index.ts` puts `blockbench_check` on the read-only
  allowlist.
- `src/lib/live/store.ts`: accepts `.bbmodel` as a live text type (`application/json`), so a Blockbench source can be
  published with `put_live_files` and read back with `read_live_file`.
- `tools/blockbench/bars-foundry.js`: a Blockbench plugin. File → Export → Register with BARS Foundry exports the
  open model as `.bbmodel` and binary `.glb`, publishes both, and calls `blockbench_register`.
- `scripts/blockbench/demo.ts`: checks existing bars-engine GLB exports and any `.bbmodel`/`.glb` pair.
- `src/lib/blockbench/__tests__/inspect.test.ts` and `src/lib/mcp/__tests__/blockbench-tools.test.ts`.

## Checks

`checkBlockbenchExport` returns `{ ok, clean, findings, bbmodel, glb }`. `ok` is false only when an error finding is
present; `blockbench_register` refuses to write when `ok` is false. Warnings still register and are copied into the
Foundry qualification.

| code | severity | meaning |
|---|---|---|
| `bbmodel-unreadable` | error | not JSON, not an object, or no `meta` block |
| `glb-unreadable` | error | bad magic, version other than 2, wrong declared length, bad chunk, no JSON chunk |
| `clip-missing` | error | a `.bbmodel` animation name is absent from the `.glb` clips |
| `mesh-missing` | error | the `.bbmodel` has cubes but the `.glb` has no meshes |
| `rig-only-export` | warning | the `.glb` has no meshes and the source has no cubes (a rig-only file needs a body mesh) |
| `uv-missing` | warning | mesh primitives have no `TEXCOORD_0` UVs |
| `clip-extra` | warning | the `.glb` has clips the `.bbmodel` does not list |
| `pivot-node-missing` | warning | a Blockbench group name has no node of the same name in the `.glb` |
| `pivot-transform-missing` | warning | source groups have off-origin pivots but no GLB node carries a transform |

`blockbench_register` writes three Foundry assets from one call:

1. the `.glb`, with the given `kind` (default `glb`) and id `<id>`, provenance `{ tool: 'blockbench', tool_version,
   source, generator, format }`, compat for three 0.160.0 and the clip list, and qualification carrying the checks;
2. the `.bbmodel` source as `kind: 'data'`, id `<id>-source`, path and provenance naming the GLB ref;
3. when the GLB has clips, `kind: 'animation'`, id `<id>-clips`, spec `{ source: <glb ref>, clips: [...] }` pinned to
   the GLB revision.

Publish files first with `put_live_files` (`text` for `.bbmodel`, `base64` for `.glb`), then call the tool:

```json
{
  "jsonrpc": "2.0", "id": 1, "method": "tools/call",
  "params": {
    "name": "blockbench_register",
    "arguments": {
      "id": "bb-example", "label": "Example prop", "kind": "object",
      "bbmodel_path": "/live/my-game/bb-example.bbmodel",
      "glb_path": "/live/my-game/bb-example.glb",
      "tool_version": "5.2.4"
    }
  }
}
```

`blockbench_check` takes `bbmodel_path`, `glb_path`, or both, and writes nothing.

## Invocation

Run from the bars-engine checkout:

```
npx tsx scripts/blockbench/demo.ts
npx tsx scripts/blockbench/demo.ts --bbmodel path/to/model.bbmodel --glb path/to/model.glb
npx vitest run src/lib/blockbench/__tests__/inspect.test.ts src/lib/mcp/__tests__/blockbench-tools.test.ts
```

The built-in demo reads two existing game exports: `public/between/m/cult/tea-drink-f.glb` (a rig-only file with ten
`Clip_*` clips) and `public/between/m/dusk/average-dusk.glb` (`Idle`, `Walk`). It prints mesh, UV, node/pivot and clip
counts with each finding. `--json` prints the full report; `--strict` exits 1 on any finding.

In Blockbench: open the plugin loader (File → Plugins → Load Plugin from File) and choose
`tools/blockbench/bars-foundry.js`. Use File → Export → Register with BARS Foundry and fill in the Council MCP
endpoint, a Council token, the live game slug, asset id, label and foundry kind. The token is kept only in the
browser's localStorage when Remember is checked. Set Settings → Export → Model Export Scale to `0.0625` when 16
Blockbench units should land as 1 metre. Commit the `.bbmodel` source next to the `.glb` in `assets-src/` or publish
it to the live store through the plugin.

## Inherited work and limits

- The Asset Foundry registry (`src/lib/live/asset-foundry.ts`), its `list_assets`, `resolve_asset`, `register_asset`
  and `instantiate_environment` tools, and the GLB readers in `src/lib/board/foundry-models.ts` were already present;
  this stage reuses the registry and does not change its kinds or schema.
- Existing GLB findings from the 2026-12-15 validation (39 files with primitives missing `TEXCOORD_0`; the two
  rig-only tea-drink files) are reported by the check, not repaired here.
- The two tools are listed in `src/lib/mcp/council-tools-base.ts` and dispatched in `src/lib/mcp/council-route-api.ts` beside the Asset Foundry tools and use no
  `foundry_file_` prefix. Each `registerAsset` call receives the caller's author stamp as its `by` value; the optional
  `by` argument is signed and rides inside that stamp as a label.
- No `.bbmodel` source is committed beside existing GLBs yet; the plugin and `blockbench_register` carry both files
  for each new export.
- The Blockbench plugin itself was not run inside the Blockbench desktop or web editor in this session; the MCP tools
  and inspection code it calls are covered by the vitest suites and the demo.
- The `public/vendor/three-0.160.0` GLTFLoader is not changed; pixel-art material filtering remains with the page
  that loads the model.
