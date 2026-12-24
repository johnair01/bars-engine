---
name: ajian-motion
description: Generate, adapt and preview procedural humanoid motion with Ajian Motion 6.3. Use for gesture recipes, gait controls, timed pose reconstruction, the 18 selected motions including wrist-led chopping, JSON or BVH export, and optional local VRM transfer. 适用于阿笺动作生成、关键姿势重建、步态、动作模板和骨骼导出。モーションの生成、プレビュー、ポーズ補間、書き出しに使用します。
---

# Ajian Motion

Find the toolkit root by walking up from this skill to the directory containing motion.py and examples/index.json. If this skill was installed separately, use the user's checkout. Check the project README and run `python motion.py --list` from there. Use the environment with NumPy and SciPy, plus Node for pose reconstruction. The supplied test character is Ajian AC02. Use the kit's Start.html for preview. If this workspace contains only engine sources, use index.html and let the user choose their Ajian-AC02.ajian file.

Keep the original menu numbers. For a request by number, resolve number to id in examples/index.json. Number 35 is the seven-cut wrist-led take. Use the whole JSON for object playback. Export BVH only when body motion on its own is wanted.

## Make the requested movement

Use the bundled viewer for previews unless the user requests a custom interface. Open the full kit's `Start.html` or the source checkout's `index.html`, then use **Open motion** for the generated JSON. **Skeleton only** works without character assets or consent. Leave the character agreement to the user. The viewer remembers their choice locally.

1. Read [Controls](references/controls.md) for the relevant example, accepted ranges and export paths. Match intent to a controller. Preserve the requested side, timing, distance, object, destination and ending. Describe any approximation.
2. Choose a motion example for a direct request. For an original gesture, write a new scene under local/ using the event schema in Controls. Coordinate weight, torso, gaze direction and hands with overlapping timing. Give the off-hand a purpose or leave it relaxed. Avoid mandatory extra steps or exaggerated arm swings.
3. Use the actual command line. For stationary work start with 21 key poses. Honor a requested 7 or 13. A moving gait and a complete trajectory have separate routes. An explicit timed card already supplies its own keys. Keep original examples unchanged and use fresh output names.
4. Export the neutral JSON first for the viewer, then BVH if requested. Inspect duration, finite rotations and contacts relevant to the request. If a browser is available, inspect the motion at normal speed and check the transition of interest. State which checks actually ran. Give the user the output location and a quick way to see it in Start.html via Open motion (index.html for a source-only checkout).
5. Explain whether the result came from a new event recipe, a gait controller, reconstruction of an example, or a stored trajectory. If a task needs a new controller, flag the missing constraint. Do not pass off a similar template as the requested action.

## Character boundary

Use Ajian AC02 for previews. Never create a substitute character. If the file is missing, keep the motion output and say which file is needed. Read licenses/AJIAN-CHARACTER.md before directing someone to the character. Let the recipient personally accept the terms in the player and use their local file if prompted. Never accept for them or redistribute, alter, embed or upload their character assets. For commercial use choose a character the user can license independently. Keep exports and private files out of source control. This workflow grants no publishing permission.
