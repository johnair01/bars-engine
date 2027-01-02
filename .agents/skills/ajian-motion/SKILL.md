---
name: ajian-motion
description: Make walks, runs, waves, nods, bows and idles for any Tripo-rigged body from a short recipe, with no GPU, no login and no paid allowance. Use when a body needs to move and holds nothing in its hands. For a tool in the hands (hoe, spear, jian, axe) use the Council kit toolpose.
---

# Ajian Motion, vendored

The engine in `engine/` is Ajian-Motion/ajian-motion at commit 2a2ae27e8c56b0994983fb50a3a4a358016c2ae7, copied unchanged except that the built viewer `index.html` (6.5 MB) and `.github/` are left out. `python3 build_viewer.py` builds the viewer again. Its licence is MIT (`engine/LICENSE`), and `engine/NOTICE.md` says the same licence covers clips made with it. The Ajian AC02 character has its own licence that forbids selling, changing or passing it on. It is not in this folder. Never download it, load it or publish it for this project.

## When to reach for it

| The body must | Use | Why |
|---|---|---|
| walk, run or sprint at a speed you name | Ajian gait | It fits the stride to the speed, so feet do not slide. |
| wave, nod, shake its head, bow, look, shift weight, squat, stand idle | Ajian scene recipe | One line per gesture: when it starts, how long, how much. |
| move smoothly through 3 to 21 poses you already have, feet planted | Ajian key poses | It fills the frames between them. |
| swing, thrust or carry a tool with its hands on it | Council kit `toolpose` | Ajian has no grip. toolpose locks hands to a shaft and checks them. |
| copy a move from a video | the mocap and extraction tickets | Ajian reads no video. |

Speeds are for Ajian's own figure. On our bodies a walk runs from about 0.8 to 1.4 m a second and a run from about 1.8 to 3.8, at 1.7 m tall. Below 1.8 m a second the engine walks.

## Make clips for a body

Needs Python 3.10 or later with NumPy, SciPy and Pillow, and Node 20 or later.

    cd .agents/skills/ajian-motion/bridge && npm install
    node unpack.mjs ../../../../public/foundry/characters/sect-woman-b.glb /tmp/b.plain.glb
    python3 bridge.py /tmp/b.plain.glb /tmp/b.ajian.json recipes.village.json
    python3 check.py /tmp/b.plain.glb /tmp/b.ajian.json /tmp/check-b

`bridge.py` tells Ajian's own retarget which Tripo bone is which and changes nothing in the engine. The engine scales the stride to the body's legs and plants the feet. A recipe with `"loop": true` is cut to whole strides, closed so its last frame equals its first, and made to walk on the spot; the pack records how fast the game should move the body (`speed`, in body heights a second). Five bodies took about five seconds each on two CPU cores.

`check.py` shares no code with the bridge. It reads the pack back, poses the skin and reports the lowest point of the skin, how far a planted foot slides, the biggest jump of any bone between frames and the gap in a loop. It draws each clip from the front, the side and behind. Look at the pictures before you show anyone; the numbers have passed poses that were wrong before (see toolpose/GUIDE.md).

## Write a recipe

    {"name": "Ajian_Wave", "kind": "scene", "keys": 21, "fps": 20, "scene": {"label": "Wave", "seconds": 4, "events": [
      {"kind": "wave", "side": "right", "at": 0.55, "duration": 2.9, "cycles": 2, "size": 0.64},
      {"kind": "nod", "at": 1.1, "duration": 0.86, "cycles": 1, "amount": 8}]}}
    {"name": "Ajian_Walk", "kind": "walk", "speed": 1.2, "seconds": 6, "loop": true, "fps": 30}
    {"name": "Sit", "kind": "example", "id": "sit"}

Gesture kinds and their limits are in `engine/movement/compose.py` (look, nod, shake, bow, shift, wave, arm, squat, walk, rotate). The eighteen saved clips are listed in `engine/docs/MOTIONS.md`. Sides are the body's own left and right.

## Play a pack

`page/page.js` holds `ajianClip(pack, name)`, which turns a clip into a three.js AnimationClip. Call `fixArms(figure)` from `/live/sect-courts/foundry/arm-skin.js` on the body as every other page does. Packs for the five sect bodies are in `packs/`, with one picture of all five.

## What was measured, 2026-12-24

Engine smoke test: PASS on Python 3.13 and Node 22. Five bodies (Sect Woman B and C, Sect man, Warrior, Female warrior), four clips each. Loops close to 0.0 degrees. A planted foot slides 2 to 9 cm a second in the walk and 3 to 22 in the run, at 1.7 m tall; Sect man is the worst. The Female warrior's skirt dips 3 cm under the floor in the walk. Nobody has ruled on how any of these look.

## Limits

- No tool in the hands, no cloth, no face.
- The engine's key-pose model learned from made-up paths, not recorded people (`engine/model/MODEL.md`). Its authors say transitions and hand contact still need work.
- Tripo twist bones are left alone; `fixArms` handles them in the page.
- Only Tripo rigs with the standard bone names work. `bridge.py` names any bone it cannot find.
