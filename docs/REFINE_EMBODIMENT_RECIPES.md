# Refine Embodiment recipes (candidate techniques)

Foundry Experiment Refine Embodiment 001, specimen Vesper (`vesper.glb`, SHA-256 `122c90f29e728bb7accaa8372b7ceb50f0ba79f88cd3271cb3d99ee54b6f1fe8`).
Status: candidate. Two techniques worked on one character. Neither is validated on a second character, so neither is claimed general.
Tool: `tools/foundry/refine_embodiment.py` (numpy only; edits only the `JOINTS_0` and `WEIGHTS_0` bytes; writes a new file; refuses to overwrite its input).
Specimen settings live in `tools/foundry/refine_embodiment_vesper.json`. The techniques name no bone and no vertex.

Invoke:

    python3 -I tools/foundry/refine_embodiment.py audit  in.glb
    python3 -I tools/foundry/refine_embodiment.py repair in.glb out.glb --orphan                # hair repair
    python3 -I tools/foundry/refine_embodiment.py repair in.glb out.glb --collar cfg.json       # collar repair
    python3 -I tools/foundry/refine_embodiment.py repair in.glb out.glb --orphan --collar cfg.json

Measure (Blender 5.2, `python3 council/tools/blender_here.py setup`, then `blender -b -P <script> -- ...`): `tools/foundry/diag/`
(`glb_audit.py`, `stretch_scan.py`, `collar_metric.py`, `render_views.py`, `foundry_runtime_check.js` + `runtime_report.py`).

## Recipe A: Orphan-joint spike

- **Defect class.** Thin spikes from a mass that should be rigid. Skin influence on a joint that no animation ever moves.
- **Detection.** `audit`: a joint whose node is not a descendant of the skin's root joint, with any vertex weight on it. Confirm with `stretch_scan.py`: edge-length ratio against rest, per clip; a spike shows as a ratio far above the other parts.
- **Root cause (Vesper).** Vertices 10 and 11 of `tripo_part_13` (a small head part, 117 vertices, the other 115 on `Head`) are weighted 1.0 to `neutral_bone`, a joint with no parent at the world origin and no animation channel. The rest of the part moves with the head; those two vertices stay at the origin. Edge-length ratio against rest: 528.8x in `climb`, 94.4x in `front_kick_01`, 25.2x in `afraid`, 11.2x in `agree`. The shared library clips trigger it as well: 15.0x in `Walk_Loop`, 11.3x in `Idle_Loop`.
- **Preconditions.** The skin has one root joint; every moving joint sits under it; the orphan joint carries no intended articulation (no animation channel targets it).
- **Operation.** Rebind each affected vertex's orphan slot to the dominant clean joint of the same mesh (`--reassign auto`) or a joint you name. Weight stays 1.0.
- **Parameters.** `--reassign`: `auto` picks by summed weight over the mesh's other vertices; name a joint when the part is not a rigid mass.
- **Validation.** `audit` reports no orphan influence; `stretch_scan.py` ratio for the part is 1.00 in every clip; `glb_audit.py` counts unchanged; the bytes changed are the 2 joint indices.
- **Limits.** Detects only unparented joints. A vertex bound to a real joint with a wrong weight, or a stray vertex far from its mesh, is not found.
- **Do not apply.** When the orphan joint is meant to move (a prop socket the engine drives), or when it carries animation channels.

## Recipe B: Midline-coherent collar

- **Defect class.** A layered neckline loses its structure when the arms move. Left and right halves of the garment edge follow different clavicles.
- **Detection.** `collar_metric.py`: select the neckline vertices at rest (height and half-width bounds), fit the best single rigid transform per frame, report the residual. Close-ups at the worst frames (`render_views.py ... collartight`).
- **Root cause (Vesper).** Vertices of `tripo_part_3` between height 0.74 and the collar rim, within 0.075 of the midline, carry 30 to 98 percent of their weight on `L_Clavicle` on the left of centre and on `R_Clavicle` on the right, so lifting one arm pulls one half of the V-neck away from the other. 135 vertices.
- **Preconditions.** The garment edge is one mesh; left and right shoulder joints and a torso anchor joint exist; the region is symmetric about x = 0.
- **Operation.** Inside the region, per vertex: (1) pull the left and right shoulder weights toward their mean by `coherence`; (2) move `1 - shoulder_scale` of the shoulder weight to the anchor joint; both scaled by a smoothstep of the distance inside the region boundary (`blend`), so the boundary stays continuous. Keep the 4 largest influences, renormalize.
- **Parameters (Vesper).** `z_min 0.74`, `x_max 0.075`, `blend 0.02`, `coherence 1.0`, `shoulder_scale 0.5`, anchor `Spine02`. Tried `coherence 1.0` with scale 0.0, 0.5, 1.0 and `coherence 0.0` with scale 0.5. Mean residual over all clips, mm: 2.91, 2.89, 3.43, 3.62 (baseline 4.96). Coherence does most of the work; scale 0.5 keeps some shoulder motion at no cost, so it is the smallest change that gets the gain.
- **Validation.** Residual, per clip, against the original (table in the research record); close-ups at the same cameras; rest pose renders identical (weights do not move the rest pose).
- **Limits.** Reduces, does not remove, the collapse; the sleeve edge and the lower lapel are untouched. No pose-specific corrective shape was needed or tried.
- **Do not apply.** An asymmetric neckline (off-centre closure), a collar that should follow the head (a raised hood), or a region that includes the sleeve root.

## Recipe B2: Anchored garment panel with a neck-following rim (round 2, after fre001-look-1 B)

- **Why.** Recipe B left the lapels torn in `climb` and `agree`: the front chest panel also carries `L_Upperarm` / `R_Upperarm` weight (16 to 59 percent at x 0.05 to 0.09), so raising an arm drags the lapel away from the V.
- **Operation.** A config with `passes`, applied in order (`refine_embodiment.py` `anchor_pass`, `transfer_pass`). (1) anchor: clavicle weight to `Spine02` over the neckline and upper chest (y over 0.70, |x| under 0.09, fade 0.05). (2) anchor: upper-arm weight to `Spine02` on the middle panel only (|x| under 0.055); the sleeve seam keeps its arm weight, or the armpit tears (seen in round 2 with |x| under 0.10). (3, 4) transfer: the collar rim (y over 0.765) blends toward the weights of the neck skin under it (`tripo_part_1`), 0.75 at the front and 0.5 at the back, leaving out the skin's clavicle weights.
- **Config.** `tools/foundry/refine_embodiment_vesper_v2.json`.
- **Validation.** Neckline residual (heights over 0.74), mean over clips: original 4.96 mm, Recipe B 2.89, panel passes alone 1.98. The rim passes raise it to 5.24 because the rim now turns with the neck; that metric measures rigidity, so the close-ups decide. Edge stretch in `tripo_part_3`: no new edge over 2.0x in afraid or agree; edges over 1.5x rise from 2 to 6 (afraid), 176 to 200 (climb), at the rim and the chest-shoulder join.
- **Tried and dropped.** Full rim transfer at strength 1 front and back: the shoulders lift with the head (a flat shelf in `afraid` 18). Front rim at strength 1: the rim's inner band shows across the neck in `climb` 28 to 30. Upper-arm shed to |x| 0.10: armpit tear in `climb` 30 side.
- **Left for a person's eye.** With the rim outside the neck, its pale inner edge shows beside the neck in `climb` 28 to 30 and `agree` 54; the original hid it by sinking into the neck. A thin back-rim shard by the ear in `agree` 64 is smaller than the original's but remains.

## Not checked

Skin-through-cloth intersections were not measured; `public/between/cult/mix.js` `pokes()` works on the cultivation parts figure (covered-body mask, rays), not on a single-material skinned GLB, and was not adapted. Intersections and silhouette were judged on close-ups only. Pose-specific corrective shapes were not tried because weights alone gave the gain.

## Remaining defects, outside this experiment

Sleeve-edge point at the right shoulder in `afraid` (about frame 20). Leg and robe edge stretch in `front_kick_01` and `climb`: edge ratios up to 7.8x in `tripo_part_8` and 6.0x in `tripo_part_5` (the left arm and hand part).

## Next experiment

Apply Recipe A and Recipe B to Sylva with a new specimen config, without touching the technique code. A change to the techniques needed for Sylva is the evidence that they are not yet general.
