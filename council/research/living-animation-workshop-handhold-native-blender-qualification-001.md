---
title: Handhold native Blender import and grip transfer qualification 001
ticket: cmxmf8ugb00ev1lobtxcnceng
campaign: living-animation-workshop-campaign-001
quest: living-animation-workshop-capability-quest-001
move: Show Up × Qualifying
date: 2026-12-13
inherits:
  - living-animation-workshop-handhold-native-recipe-wake-001
  - living-animation-workshop-handhold-source-fidelity-001-author-fail
  - living-animation-workshop-compose-grasp-005-author-qualification-correction
  - living-animation-workshop-handhold-stick-artifact-001-custody-v2
---

# Handhold native Blender qualification 001

## Verdict

- Direct native import: **ran**, and it reproduces the defect he rejected. The cause is in the export, not the import:
  the original GLB's two `Stick` nodes carry no translation and no rotation (THREE.GLTFExporter r170), so the stick
  sits at the hand's origin, along the hand and through the palm.
- Supplied recipe on Sect Woman B: **ran unchanged** with an explicit bone table. The stick now crosses the palm.
  As written it is too thick for her (the recipe keeps the prop's own scale, and her file is 1.0 unit tall).
- Grip quality: **untested by him**. Nothing here is a pass until he looks.

## Expected before running

Direct import arrives posed with the stick in hand (the ZIP's README). The recipe poses 15 finger bones on a mapped
armature and carries the stick with the hand.

## Environment (actual)

- Claude cloud container, Linux 6.18 x86_64, 2 CPU, no GPU.
- Blender 5.3.1 as the `bpy` pip module in a private venv (`pip install bpy`), Python 3.13.18. Cycles CPU renders.
- The pip build has no meshopt decoder (`libbf_intern_meshopt_bridge.so` missing), so the served Sect Woman B was
  decoded first with glTF-Transform 4.5.1 and meshoptimizer 1.3.0 (`scripts/decode.mjs`: read, dequantize, drop
  EXT_meshopt_compression and KHR_mesh_quantization, write). 80 nodes and 1 skin before and after.
- Bytes came from the Council store by `foundry_file_read` and `read_live_file`; the shell cannot reach
  bars-engine.vercel.app (egress proxy 403).

## Inputs (sha256, all verified on arrival)

| File | sha256 | bytes |
|---|---|---|
| sample-hand-holding-stick-blender.zip (foundry-file-cb04a456…) | cccd0ae54c0fa3546dd1977ffb220fa30bad14a525bd5142cb94db425947a0f0 | 1818211 |
| sample-hand-holding-stick.glb (foundry-file-0a8fd3fe…, also inside the ZIP) | eb0a6432c4d31f9d4c481152ae2398b4a5220214542b7864e65b283e72c19778 | 1792008 |
| apply_sample_hand_holding_stick.py (inside the ZIP) | 92c5bcae4b511d136212a813b5e5d7d09e67c97b29311daf6947a7f958bfcf38 | 25354 |
| sect-woman-b.glb, served (manifest sha) | e1874435f9cca6d564584ffc24ff8b775cb3d2df16dbd98a4893adb906a179c1 | 781560 |
| sect-woman-b, decoded for Blender | 9ebaafc14bd204f9c9178612526212fb560d297dc50880fde601ae8aac1b6d3b | 975144 |

## What ran

1. **Direct import** (`scripts/p1_import.py`): `import_scene.gltf` FINISHED. Objects: armature `Hand` (16 bones),
   `SampleHand` (24,266 verts), `Stick` > `Stick.001` > `Mesh_1` (32 mm × 340 mm), and the importer's own bone-shape
   `Icosphere` (hidden in renders). One action, `Grip`, frames 0–24. Blender opens at frame 1 with the hand nearly
   open; the closed grip is frame 24. Renders: six angles at frame 1, two angles at frames 0, 12 and 24.
2. **Recipe** (`scripts/p2_apply.py`): Sect Woman B imported, then the original GLB's `Stick` subtree kept as the
   prop (hand, mesh and action of the original removed). The supplied script was executed from its own bytes with its
   last line `apply()` held back; before calling `apply()` the pose's names were replaced by this table and nothing
   else: Wrist→R_Hand; ThumbN→R_ThumbN; IndexN→R_IndexN; MiddleN→R_MidN; RingN→R_RingN; PinkyN→R_PinkyN
   (N = 1, 2, 3). The script's own name matcher then finds exact names and changes nothing. Armature active, stick
   selected, frame 1, as the README says. Script output: "Handhold: applied 'Stick' to SectWomanB_Armature (15 finger
   bones, prop Stick)." Its fit: scale 0.525, 16-point residual mean 4.8 mm, max 11.2 mm (file units). `arm` is null
   in the export, so the hand keeps its rest orientation and only fingers and prop move.
3. **Round trip** (`scripts/p6_roundtrip.py`): exported GLB (6910b40a…, 1,062,444 bytes), reimported: max bone
   rotation error 0.0°, max bone and stick position error 0.001% of the wrist-to-knuckle length, stick rotation error
   0.0°.

## Measurements (scripts/p4_metrics.py; hand-length = wrist to middle knuckle)

| Case | stick vs finger direction | palm centre to stick surface | finger bones inside stick | stick diameter / palm width |
|---|---|---|---|---|
| A original GLB, frame 24 | 6.4° (along the hand) | −0.153 (palm inside the stick) | 0 of 15, fingertips 0.47–0.64 away | 0.50 |
| D same hand, stick moved to the recipe's `objectAtRest` | 62.5° (across the palm) | +0.24 | 0 of 15, fingertips 0.06–0.12 away | 0.50 |
| B Sect Woman B, recipe as written | 65.4° | +0.066 | 8 of 15 | 0.96 |
| C B with only the stick scaled to 32 mm at 1.7 m | 65.4° | +0.178 | 1 of 15 (thumb tip) | 0.57 |

D and C are diagnostics, not results: D isolates the export defect; C uses compose-grasp-005's convention of a fixed
32 mm stick on a 1.7 m figure (the game's `stand()` height).

## Files

`public/handhold-native-blender-001/`: `handhold-native-blender-001-sheet.jpg` (A, D, B, C side by side, six
palm-frame views); `renders/` (40 JPEGs); `sect-woman-b-handhold-stick-native.blend` (editable, 9816232…) and
`.glb` (6910b40a…); `diagnostic-original-hand-stick-at-objectAtRest.blend` (8e86c3a2…); `evidence/` (reports,
metrics, logs); `scripts/` (every step; paths are this container's).

## What this establishes and what it does not

- Established: native Blender import and the supplied recipe both run in a Claude cloud container with no paid spend;
  the export, not the importer, misplaces the stick; the recipe carries the stick across the palm; the output is
  editable and survives a GLB round trip.
- Not established: that any grip looks right to him; finger penetration on the skinned surface (metrics use bone
  centerlines, not skin); the cause of the 8-of-15 penetration beyond the prop's scale.
- Unchanged: compose-grasp-005, the Sect Woman B files, the original ZIP and GLB.
- Not resolved by this run: the ticket contract named `public/handhold-native-blender-001/`, which reaches the site
  only after the daily ship. The record and the look link to the branch until then.
