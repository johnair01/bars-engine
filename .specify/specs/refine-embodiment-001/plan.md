# Plan
- Repair by editing `JOINTS_0` and `WEIGHTS_0` bytes in place (`tools/foundry/refine_embodiment.py`). Chosen over a Blender round trip so geometry, texture and animation bytes stay identical to the specimen.
- Measure with Blender 5.2 (headless): edge-stretch scan, collar rigid-fit residual, fixed cameras. Runtime check with the existing `public/foundry/core.js` (loadGLB, measure, stand, bakeShared with adapter `ual-tripo`).
- Reuse: `council/tools/blender_here.py` (Blender install), Foundry core.js (loading, shared Idle and Walk), the specimen manifest and Experiment 003 harness conventions.
- Gap: `docs/3d-math.md` and `docs/3d-math.md` does not exist on this branch (recorded, not recreated). `public/between/cult/mix.js` pokes() is built for the cultivation parts figure, not a single-material skinned GLB, so it was not reused; numeric intersection checks are a gap.
