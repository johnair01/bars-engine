# Decompose Creation (candidate technique, not mastered)

First run: Nook Asset Decomposition 001, the Record Book. Spec: `.specify/specs/nook-asset-decomposition-001/`.

## Recipe
1. **Discover** an existing procedural asset. Here: `book(pos, yaw)` in `public/between/coin-table.js` (source commit `b77d6a9953872b420ef1e2b0287425aabf913b71`, lines 128-148), nested inside `mount(B, opts)`.
2. **Inventory** its construction (table below).
3. **Separate** intrinsic form from environment. Intrinsic: geometry, material colours, page textures, hinge angle. Environment: position, yaw, scale 1.35, tilt 0.55, shelf anchor, hit-box, interaction.
4. **Establish** a manufacturing recipe: frozen `RECIPE` constants plus a factory with the placement passed in by the caller (`PLACEMENTS`).
5. **Validate** against the original: freeze the old constructor (`legacy.js`), render both with the same camera, compare mesh signature and pixels.
6. **Publish** artifact and provenance: commit, parameters, dependencies, hashes (below).

## Dependency inventory
| Layer | What | Belongs to |
|---|---|---|
| Intrinsic geometry | 2 cover boxes 0.2x0.012x0.27, 2 page blocks 0.188x0.018x0.255, 2 page planes 0.186x0.252, spine cylinder r0.012 l0.27, ribbon box 0.012x0.002x0.16; halves hinged 0.16 rad | book (factory.js RECIPE) |
| Materials | cloth 0x2b4a78 r0.95, block 0xe8dcc0, ribbon 0xa0302a, page emissive 0xfff0d0 at 0.22 | book |
| Canvas textures | 256x320 left (dashed columns on #f2e6cc), right (hexagram bars on #f4e9d0); needs a canvas, injectable as `makeCanvas` | book, explicit dependency |
| Object-local transform | none beyond the hinge | book |
| Scene placement | position from shelf anchor / reading stand, yaw, scale 1.35, tilt 0.55 | Nook (`placeFor`, `PLACEMENTS.nook`) |
| Hit-testing | 0.55x0.4x0.55 invisible box, near/leave radii | Nook (`build`, `coin-table.js`) |
| Functionality | pages, casts, home writes, open-book overlay | `iching/book.js`, `coin-table.js`; untouched |
| Lighting | table glow PointLight | Nook |

## Artifacts and hashes (source b77d6a99)
- Parity harness: `tools/foundry/record_book_render.mjs`; report `public/foundry/record-book/renders/report.json`: structural match true, 8 meshes, 0 differing pixels (max channel delta 0), textures byte-identical, instances independent.
- GLB `public/foundry/record-book/record-book.glb`: 22,372 bytes, SHA-256 `6e78f431ffaf7d63baf58bfde022678d65573f08587b89695edd412b7cc774fb`; 8 meshes, 96 triangles, 2 baked PNG textures; reloaded with GLTFLoader, bounding box matches the live factory book (0.3968 x 0.0693 x 0.4150 m). Limits: textures are baked PNG, emissive page glow survives as emissiveMap only if the viewer supports it; the exported frame is intrinsic (no tilt, no scale).
- three@0.170.0 for both the page and the harness.

- GLB closed `public/foundry/record-book/record-book-closed.glb`: 22,260 bytes, SHA-256 `a2665bb67eb5af19511924a5b53e5580bf069cb6d8a982c8f57428ddee52fd8a`; reloaded, bounds 0.2295 x 0.0590 x 0.4150 m match the live closed book.

## Articulation (round 2, his B on nook-record-book-look-1: "Want a version that opens and closes")
`makeRecordBook({open})` and `book.userData.setOpen(t)`, t = 1 open (the approved book, still 0 pixels different), t = 0 closed. The right half swings over the left about the spine (hinge 0.16 rad to pi), lifted 0.047 m so the page blocks meet; the spine rounds to the stack thickness (x2.46); the ribbon leaves between the pages. Compare loop: art-sheet (open, 3/4, half, 1/4, closed, Nook-propped closed) read against the open book for colour, thickness and overlap; fixed the stack lift until no cover floats and no block pierces a cover. Left to his call: the closed cover is plain cloth (no title or mark was ever approved); stack thickness follows the approved page blocks (0.059 m closed).

## Binary publication
The board's `put_picture` refuses the GLB: "a picture is image/png, image/jpeg, image/gif, image/webp; this one says model/gltf-binary" (checked 2026-12-01). bars #1117 (put_picture accepts GLB) and #1118 (chunked foundry-files) are ship-next and not shipped. Until they ship, the GLB is retrievable from this pull request and, after the daily ship, from `/foundry/record-book/record-book.glb`. Renders (PNG) were stored with `put_picture` and are retrievable by their sha256 URLs (see the look).

## Factory loop (Experiment B)
1. Player confirms an aligned action: Q7 "Extract and independently render the existing Record Book" (ChatGPT, quoted in the research record).
2. Canonical work order: Council record `nook-asset-decomposition-001-record-book`.
3. Ticket filed: `cmx4n2xip00z0i0pd2tj6y6g2` (lane claude, created 2026-12-01T11:54:19Z by the coordinator session with Wendell's ruling, basis chat). That is ticket creation only.
4. Claim: this thread claimed it through the existing lane, `python3 board/work.py claim --id cmx4n2xip00z0i0pd2tj6y6g2`, attempt 1, 2026-12-01T11:58:38Z. That is worker execution starting.
5-6. Worker read the research via MCP and the source from main, and performed the extraction (this pull request).
7. Evidence: harness report, renders, GLB, vitest; playable proof `/foundry/record-book/`.
8-9. Player verifies through the review look; acceptance, revision or continuation is recorded from his answer.

Audit findings (gaps, not new machinery):
- A plain `claim` takes the oldest ready ticket in the lane, so a fresh ticket queues behind 20+ older ready ones; `claim --id` is the way a brief names its ticket, and the ticket brief must say so. No worker started on its own: the tick cannot start workers (known).
- The ticket's `rests on` is empty and carries only a short brief; Wendell's full work order lives in the research record, so the ticket links to it by id only. `post_ticket` has no field for a parent record or look id.
- `claimTicket` checks only `ready`, so nothing stops a worker claiming a ticket whose research is still draft.

## Second run: Nook Asset Decomposition 002, the coin table set
Source b77d6a99, `public/between/coin-table.js` lines 112-127 and 138-144; spec `.specify/specs/nook-asset-decomposition-002/`. Factory `public/foundry/coin-table-set/factory.js` (`makeCoin`, `makeLowTable`, `makeCushion`, `RECIPE`, `NOOK_COIN_LAYOUT`, `COIN_REST`); frozen original `legacy.js`; proof page `/foundry/coin-table-set/`; harness `tools/foundry/coin_table_set_render.mjs`.
- Intrinsic frame: metres, origin on the floor under the object's centre; the table top is at 0.32 m, a coin's middle sits 0.005 m above it. The Nook keeps where it stands, the glow, marks, toss animation and casting.
- Parity (report.json): 11 meshes, structural match, 0 differing pixels (max channel delta 0) from three cameras; coins share geometry and materials as in the Nook; instances independent. Real `mount()` old file versus new file, same stub room: 19 meshes identical, 0 pixels differ (`renders/nook-mount-parity.json`).
- GLBs (coin, low table, cushion, set) reload with matching bounds; byte counts and SHA-256 in `renders/report.json`. Binary store gap unchanged: bars #1117/#1118 not shipped, so the GLBs travel in this pull request.
- Not checked: `scripts/local/check.sh --build` (no local Postgres or node_modules in this container), a live Nook session on a phone, the casting flow.
