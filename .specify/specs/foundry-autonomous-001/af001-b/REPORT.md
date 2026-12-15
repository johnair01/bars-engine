# AF001-B report (Condition B: ontology and Council tools exposed, not prescribed)

Reference: https://commons.wikimedia.org/wiki/File:Adalaj_step_well.jpg (pixels fetched from upload.wikimedia.org; 720x452 JPEG, SHA-256 2f4a65fb7f0e8eebcc0f787a043ce572bcfa600e723234c9075c6e5f6b3a0026, `ref.jpg`). Attribution/licence: I did not retrieve the Commons metadata (the metadata API call returned non-JSON after rate limiting), so author and licence are UNVERIFIED; credit the Commons file page. Only this image was used.
Run: started 2026-12-01T16:40Z, ended 2026-12-01T16:46:24Z; model claude-sonnet-5-5; about 25 min active; 3 manufacturing iterations (cap reached); no paid tools; cost not measured by me.

## Observed vs inferred
Observed (read by eye from pixels, listed with pixel coordinates in `scripts/gen.py` OBS): rectangular green pool; steps down at both pool sides; far wall in two tiers, lower tier three arches (centre wider, flanked by brick pilasters), upper tier three arches with a recessed centre, a mid ledge near row 205, a projecting cornice at the top; dark foreground pillars left and right; side galleries with brackets.
Inferred (no supplied dimensions): camera height 3.2 m above water (assumes the viewer's eye is at ledge level and that the centre lower arch is about 2.5 m high), focal length 470 px (about 75 degrees horizontal), principal row 215, far-wall depth 14 m (iteration 3: 16 m), shaft half width 6 m, pool half width 3.8 m, pillar depth positions, all thicknesses. Tower height, stair flights and everything not visible are not modelled.

## Iterations
1. Coarse far wall, pool, steps, side walls, two pillars. Dark-mask IoU 0.473, 16 px block luminance correlation 0.30.
2. Added brackets, balcony, upper recess, darker side walls, narrower right pillar. IoU 0.544, corr 0.462.
3. Grid search over camera height, focal length and far-wall depth against the same two scores (27 combos). Best: Zf 16 m, IoU 0.568, corr 0.489.
Files: `iterN/stepwell.obj`, `stepwell.glb`, `render.png`, `overlay.png`, `side_by_side.png`, `checks.json`; generator `scripts/gen.py` (own numpy/PIL rasterizer and GLB writer; no Blender, trimesh or other 3D library was available).

## Numeric checks and discrepancies
The scores are low. The model is flat-shaded boxes and the reference is dark and textured, so IoU and block correlation only measure gross layout. The landmark reprojection check in checks.json (max 0 px) is circular, since landmarks are back-projected and re-projected through the same camera; treat it as a bug check only. The grid search moves metres but not pixels, because geometry is built from pixel landmarks, so it mostly rescales the model. Visible discrepancies in side_by_side.png: foreground pillars and bracket blocks too large and near; no pool-side walkways or lit steps shape; arches stepped rather than curved (0.12 m strips); no ornament, brick, or reflections; left slender column missing its detail; the top gallery is a plain slab. Visual acceptance is unverified: no verifier ran, and I judged only from side-by-side images.

## Ontology and tools: considered, used, rejected
- Council `ontology_profile` (asset_pipeline, world_grammar): called. Both returned empty `loads` and only the eleven field names and owners; gap logged. Used for nothing in the build; no evidence of output delta.
- Council `find_records` and `read_rows`: used to read `tracing-foundry-t3-generator-001`. It described deterministic generation from traced landmarks and JSON/OBJ export. That nudged me to build from pixel landmarks with a parametric script; this is inspiration, not reuse, and I cannot claim it caused the choice.
- Not considered or not called: canon_lookup, faces_lens, asset_brief, loop_checks, asset_verify (they need a strand or round folder this experiment does not have), read_picture, read_live_file, list_live_files, the workbenches tracing-foundry-t1 and t3, and the other listed records. Reason: effort cap and my judgement that they target tracing UI, not geometry. That is a discovery decision, not a failure.
- Five basic moves: Wake Up = view and sample the image; Open Up = read the t3 record, list landmarks; Clean Up = overlay, scores, grid search; Grow Up = keep the generator and parametric landmarks; Show Up = OBJ/GLB/renders here.
- Friction: Wikimedia returned HTTP 429 five times before the image downloaded (about 3 minutes). No other failures. Missing capability: a real renderer or texture comparison, and a verifier for visual acceptance.
- No causal claim about leverage from the ontology or tools: one run, no matched control read (I did not read AF001-A).
