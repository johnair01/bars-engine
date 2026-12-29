# handcraft on our hands

Kevin Ngo's [handcraft](https://github.com/kevintngo/handcraft) (MIT, `vendor/LICENSE`): 64 authored hand motions at 60 fps, left and right, as rotations of the 15 finger joints. Wendell, 2026-12-23: "Need to mine this for bars or vendor it for solving our hand problems".

## What is here

| Path | What |
| --- | --- |
| `vendor/` | handcraft's retargeter (`retarget/*.js`, pure three.js), `catalog.json`, `bindings.json`, the MIT license. The 8.7 MB `library/hands.glb` is not copied; `build-banks.mjs` reads it from a checkout. |
| `banks/<figure>.json` | 32 takes (16 takes, both hands) fitted to one figure's swapped MPFB hands: sect-man-a, sect-woman-b, sect-woman-c (default `swapHands`), the six Commons villagers (vsix-*) and village-joiner (`swapHands(p, {joints: true})`). 30 fps int16 quaternions, about 500 KB each. |
| `handcraft.js` | the runtime: `loadBank`, `sample`, `holdPose` (a take frozen at a named event), `setFingers`, `playTake` (a gesture on a hand), `poseOf` and `transition` (from a take into a grip.js baked pose). |
| `../../scripts/handcraft/` | `export-hands.mjs` (writes a figure's two hands and bones as GLB from the live lab page), `build-banks.mjs` (fits and smooths). |

Takes: Rest, Fidget, Point, Wave, Beckon, Halt, Approve, Rail, Handle, Loop, Line, Cup, Pinch, Card, Case, Stylus.

## What was measured (2026-12-23, three sect people, right hand)

- Every bone resolved with one explicit map (our `R_Mid1` is handcraft's `middle_01_r`); the scaled hand bones (world scale 1.68) pass its checks.
- Close-ups of five figures, both sides on three of them, viewed from palm, back, thumb and little-finger sides: no fused fingers, no spiked tips, no flipped thumb. The nearest skin vertices of neighbouring fingers stay 3.6 mm apart or more.
- The `{joints: true}` hands (both Joiner bodies) show blunt, squared fingertips even in grip.js's own NEUTRAL pose. That is the hand mesh, not handcraft. Ticket for it: see the pull request.
- handcraft's fitter pushes fingers apart frame by frame and popped a thumb 36 degrees in one 1/30 s step on our hands. `build-banks.mjs` smooths that correction over 7 frames; the fastest move left is the catch in Line at 19 degrees, which is in the source take.
- Takes alone do not make contact with our props. Against the baked grips, whose touching pads sit within 1 mm of the prop, the takes leave pads from 13 mm inside to 67 mm off (cup, Cup@Balance and Cup@Receive), up to 46 mm off (sword, Handle@Close) and up to 35 mm off (brush, Stylus@Tripod), and sink skin 4 to 13 mm into the prop. So grip.js's baked table stays the authority for contact.

## How to use it with grip.js

```js
import { loadBank, playTake, holdPose, poseOf, transition, setFingers } from '/handcraft/handcraft.js';
const bank = await loadBank(p.key);                     // after swapHands, bones at rest
// empty hand: an authored gesture instead of the one static NEUTRAL
const g = playTake(p, 'R', bank, 'Wave');               // g.update(dt) each frame, after the body clip
// reach for a baked grip from an open hand
const to = poseOf(p, 'R', bank, () => GR.setHand(G, baked.angles));
const t = transition(p, 'R', bank, holdPose(bank, 'Cup', 'R', 'Spread'), to, 0.5);
// attach the prop when t.t / 0.5 passes 0.9: the end pose is exactly the baked grip, and part way a prop already in the palm overlaps the fingers by up to 13 mm
```

Rebuild a bank: `node scripts/handcraft/build-banks.mjs <handcraft checkout> <dir of <key>-j<0|1>.glb>`. Tests: `npx vitest run src/lib/handcraft`.

Sect Woman B's bank also carries Token (34 takes), for the Go stone in [`../go`](../go/README.md). `build-banks.mjs` takes a figure key as a third argument; rebuilding hers left the 32 older takes byte for byte the same.
