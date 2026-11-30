# Character Foundry Experiment 003: embodied validation

Harness: `/foundry/proving-grounds.html` (static, no database). Code: `public/foundry/` (`core.js` loading, measuring, shared animation adapter; `grounds.js` generated environment; `proving-grounds.js` controls). Triangle Dojo hook: `/dojo/triangle-workshop/loop-lab?character=<key>` (keys in `public/foundry/characters/manifest.json`); without the parameter nothing changes.

## Audit (Priority 0), reused and not reused
- Reused: `public/sect/cult/ual.glb` (the shared animation library), `public/sect/heaven/move.js` (`touchStick`, `forgetKeysOnBlur`), Triangle Dojo `lab.js` (its figure slot), the Heaven sect HUD style and palette.
- Not reusable as is: `public/sect/cult/clips.js` retarget is bound to the UBC cultivation figure's bone names, so `core.js` has a generic world-turn adapter. The WAVE Room (`walk-room.js`) runs three r128 with a vendored GLTFLoader that cannot read meshopt files, so it needs a loader upgrade before it can take the Tripo model. Not attempted.

## Inputs
Uploads are copied byte for byte (sha256 in the manifest). Update 2026-11-30 12:44: Wendell sent a second warrior file, `warrior_character_3d_model_v2.glb`: 5,120 triangles, 78 joints, embedded `front_kick_02` (1.38 s). It replaces the static mesh in the harness. The earlier female file has 4,982 triangles, 78 joints and no animation.

## Baseline (before any repair): see the Council record and `baseline.json`
Run `window.__foundry.runBaseline()` in the page for deformation and foot numbers.
