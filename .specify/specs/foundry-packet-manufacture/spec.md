# Spec: Foundry packet manufacture (AF002–AF004)

game: yes, environment geometry for a walkable place
intake: published from store records on 2026-12-01 because no copy existed on any branch; sources: `tracing-foundry-autonomous-transfer-001`, `architectural-foundations-wake-up-001` and `-findings`, `foundry-procedural-screenshot-authority-001`, `intimate-sect-foundry-breakthrough-2026-12-01`. Draft, not signed by Wendell.

## The ask (source records, not new rulings)

> "the loop we're chasing down is can the AI on its own with the instructions identify and make geometry. Right now we're doing a lot of their work for them which won't train them. And it will then only work for this environment" (Wendell, 2026-12-01, per tracing-foundry-autonomous-transfer-001)

> "concept art for procedurally generated geometry should be a screenshot" (Wendell, 2026-12-01, per foundry-procedural-screenshot-authority-001)

**What changes:** the Foundry gets a packet that lets a fresh agent turn an unfamiliar reference into playable geometry with no solution authored for that environment. The Adalaj stepwell (AF001-A, AF001-B, drafts bars-engine #1142 and #1143) is the first unfamiliar reference.

## Requirements

- **FR-001 (AF002.1, manifest)** A packet manifest per environment names: reference images with SHA, the registered camera set, the ordinary-language Foundry moves in use, the reusable tools offered, and the output paths. It holds no feature list, trace coordinate, dimension or assembly decomposition for the environment. A check fails any manifest that does.
- **FR-002 (AF002.2, views)** Every screenshot the packet shows is rendered pixels from the real constructor or map, from a registered camera, with recipe id and version, code or map hash, parameters, camera pose and FOV, viewport and render time. It is stored with `put_picture` and read back with `read_picture`. A URL, an illustrative SVG or a generated picture alone does not count.
- **FR-003 (AF003, playable)** The geometry loads in the playtest harness with a walkable floor and collision, and a Render Before Review frame set exists before any look posts.
- **FR-004 (AF004, transfer)** A blind transfer run: a fresh agent gets an unfamiliar reference, the general moves and the existing tools, and must identify features, pick operations, build, compare and revise unaided. Human interventions are logged; a run with any counts as assisted, not autonomous.
- **FR-005** Two arms on matched references: instruction-only baseline, and inherited tools plus instructions. The positive control is the Intimate Sect courtyard (map 1.3.0, PR #1148 stacked on #1140).
- **FR-006** Research from architectural-foundations-wake-up is not a prerequisite for AF002 and creates no manufacturing ticket.

## Falsifiable test (Challenger)

The transfer claim is false if, on a reference that no prior packet covered, the agent needs any human edit to the geometry, or its final render matches the reference no better than the AF001-A baseline (dark-mask IoU 0.47 to 0.57 is the AF001-B range to beat). Record the number, never a self-scored percentage.

## Not in scope

Building any environment beyond the stepwell, installing SceneSmith, LL3M or Holodeck, buying GPU time, any production change.
