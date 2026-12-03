# Artisan 001A — Instrument literacy
Status: draft. Isolated synthetic geometry, no production writes.
Source: Council records/foundry-artisan-001a-instrument-catalog; original generator SHA 5130ae0bca47a96f332e2bf6baec1989e6b81366f413383cc660d843f59e90a0.
## Requirements
Extract slab, disc, ramp, blocker and stair as pure functions returning existing map solids. Metres, x east, z south, y up. Preserve 6/35 riser, .28 tread, 1.8 interpreted landing. Reject invalid axes, nonfinite or reversed dimensions, duplicate generated IDs, unbounded flights and ramps steeper than 1:8. No arbitrary metadata overrides. No importing place-specific generator or filesystem side effects.
## Acceptance
Compare output against source semantics on representative fixtures; test all four ascent axes, multiple flights, endpoint, invalid inputs, deterministic replay and duplicate IDs. Independent map validation must check reachability and clearance, not trust model success. Existing highest-surface navigation is limited to single-layer fixtures; no upper-storey claims.
## Experiment
Compare direct map authoring with instrument-assisted authoring on identical offset terrace intent, model and budget. Preserve practice area, stair-free access, 2.7m lanes, whole risers. Perturb terrace position/elevation. Record calls, tokens, corrections, validation and later browser evidence. Exact fixture dimensions and v1.1 Bible pending.
## Authority
Candidate maps only; no merge, deployment, paid inference or aesthetic approval. Source Bible v1.0 and current map provenance retained.
