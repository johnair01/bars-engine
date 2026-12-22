# Vendored from htdt/godogen

Source: https://github.com/htdt/godogen at commit 07eaa1d11e82dc15bfdee1fcda994ec09cb6d965 (2026-12-22). License: MIT, Alex Ermolov (LICENSE.md here).
Files are copied unchanged. To update, re-copy `skills/engine-guide` and `skills/asset-gen` from a newer commit and change the SHA above.

Read these first; they decide how bars-engine uses the copy:
- Use `engine-guide/threejs.md` and `html.md` (color space, physical lights, rigged clones, stepped capture). Skip the godot, bevy and babylon guides.
- `asset-gen/motion.md` is worth reading for root motion, crossfades, contact IK and impact timing. Its generator tools need an NVIDIA GPU and the godogen_assets repo, which this project does not run.
- `asset-gen/api.md` and `scripts/asset_gen.py` call paid APIs (OpenAI, xAI, Gemini, Tripo). Do not run them without Wendell's say. Concept art goes to the ChatGPT lane, not to a script here (memory: concept-art-lane).
- `scripts/loop_audio.py`, `find_loop_frame.py` and `grid_slice.py` are free and local (ffmpeg, numpy, pillow).
