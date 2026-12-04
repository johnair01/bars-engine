# T2.2 Foundry playtest harness

Status: prototype, isolated. Wendell has not retested it on his phone, so mobile acceptance is **not** declared.
Ticket: T2.2 (council work queue, lane claude). Phone URL after the daily ship: `https://bars-engine.vercel.app/foundry/harness/t2/index.html`.

## What it is

One entry point, `startHarness({ env, mount, ui, character })` in `public/foundry/harness/harness.js`. A future experiment supplies
only the environment geometry (the `ENV` contract in that file's header: `groundAt`, `blocked`, `camBoxes`, `build`, `spawn`,
optional `landmarks`). The harness brings:

| Part | Source |
| --- | --- |
| Character loading, standing, shared Idle/Walk/Jog clips | `public/foundry/core.js`, imported, not edited |
| Gravity, Jump (coyote, buffer), spring-arm follow camera | `public/sect/heaven/move.js`, imported, not edited |
| Touch stick, Jump, long-press guard, pointer cancellation | `public/foundry/harness/controls.js` (new) |
| Camera: follow and orbit, drag yaw and pitch, pinch and wheel zoom, wall collision | `harness.js` over move.js `cameraRig` + OrbitControls |
| Fixed 1/60 s walker steps (a slow phone still covers the ground) | `harness.js` |

`public/foundry/harness/t2/` is the T2.2 experiment: `env.js` turns the T2.1 assembly into an `ENV`, `assembly.json` is a byte copy of the live
`https://bars-engine.vercel.app/live/tracing-foundry-t2/assembly.json`, `page.js` and `index.html` are the page. Nothing in T1, T2.1,
Bare Mountain, Heaven or production routes is touched.

## Phone failures built in (from bars #1128)

1. Jump acts on `pointerdown`; a click never arrives while another finger is down.
2. The stick survives a blur, `pointercancel`, `lostpointercapture` and a second touch (the new touch takes it over).
3. iOS long press: `user-select`, `-webkit-touch-callout` and `touch-action` off; `contextmenu`, `selectstart`, `dragstart`, `gesturestart` and `touchstart` swallowed on controls.
4. Stick and Jump work at once; each owns its pointer id.

## Character provenance

Requested: current Vesper or Sylva if published and rig-compatible. **Gap:** neither is published as a Foundry character. The Foundry
manifest (`public/foundry/characters/manifest.json`) holds three characters, and the Vesper GLBs wait on the model store (bars #1129).
Used instead, labelled on the page and in `provenance`: **Tripo warrior (rigged, front kick)**, `warrior_character_3d_model_v2.glb`,
sha256 `b23e2333acf359a7159d0f3b7eb96e9132ef0af709600a8f5246a349ef17259b`, Wendell's second upload 2026-11-30, adapter `ual-tripo`.
Clips: Idle, Walk and Jog are the shared Universal Animation Library clips (`/sect/cult/ual.glb`) baked onto this rig by `bakeShared`.
`?char=<manifest key>` swaps in any manifest character (`tripo-female`, `mpfb-c`) with no code change; when Vesper or Sylva lands in the
manifest with an adapter, the same query loads it.

## Checks (`tools/foundry/harness_check.mjs`, real touch events on an emulated 390x844 phone)

- Character draws: the frame is rendered with and without the figure and compared inside its projected box; the pose of twelve limb bones changes idle to walk to run, and the clip weights follow the movement.
- Five traversals of court, stairs, landing, gate opening and back: two by a held touch stick (walk and run), three by the page's own `step` from different starts. Each must reach the far side, climb to 1.2 m, return to ground, never fall, and not be held back.
- Jump alone, Jump with the stick held (three times), stick after a blur, after `touchCancel`, and after a second finger takes it over.
- Long press: computed styles, prevented `contextmenu` and `selectstart`, no text selected after 0.9 s presses.
- Camera: one-finger drag changes yaw and pitch, pinch changes zoom within 1.2 to 14 m, orbit holds its bearing while walking, follow turns behind, and the camera never sits inside a wall (arm shortens against the gate leg).

`tools/foundry/harness_shots.mjs` takes the phone pictures.

## Gaps and proposals for shared code (not applied)

- `move.js` `cameraRig` discards a zoom toward the figure: while dragging it keeps `rig.dist` unless the camera is farther than the arm (`r > rig.arm + 0.05`), so the view can never come closer than the starting distance. The harness works around it with its own wheel and pinch zoom. Proposal: accept `r` when `r < rig.arm` and the arm is not wall-shortened. Heaven, Bare Mountain and the dojo would all change, so it is a separate pull request.
- The touch controls here and the ones inline in `bare-mountain/page.js` (#1128) are the same fixes written twice. Once #1128 ships, Bare Mountain can import `controls.js`; that is a separate change.
- Walk 1.6 m/s and run 4.0 m/s are this harness's defaults (an `ENV.speeds` override exists); they are not Heaven's `MOVE` values.

## Not checked

A real iPhone (Wendell's retest), Safari's long-press behaviour beyond the guards above, frame rate on a phone (software GL here ran about 10 fps), and the hosted URL (it exists after the daily ship merges).

## Jump animation (2026-12-01.2)

The first harness played no jump clip: Jump moved the body (move.js) while the figure kept its idle or walk pose. The harness now bakes the
library's `Jump_Start`, `Jump_Loop` and `Jump_Land` onto the rig and drives them from the physics: Start while rising (begun past its crouch, 2.0x speed, because
the body already left the ground), Loop while falling or after walking off an edge, Land on touchdown (2.4x, held 0.32 s), locomotion
cross-fading back. A 4.5% height dip on landing adds weight. All tuning is the `JUMP` constant in `harness.js`. `harness_check.mjs` section 2b steps a standing and a running jump
deterministically and checks the phase order, that every clip took the pose, that the air pose differs from idle, that the feet stay above ground and that locomotion returns;
`tools/foundry/harness_jump_strip.mjs` makes the frame strip. Not applied: a crouch before takeoff, which would delay the physics and add input lag on a phone.
