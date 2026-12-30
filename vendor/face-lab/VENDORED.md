# Vendored: Face Lab

- Source: https://github.com/toyxyz/Anime-Character-AI-Guide
- Commit: 22ed72c23f65a1c6ffe12110f6e3625a2ecdfd8e
- Copied: 2026-12-30, on Wendell's answer A to board row `character-studio-face-lab-vendor-1`.
- Licence: MIT for code, CC BY 4.0 for presets, data, meshes and renders. See `LICENSE` and `LICENSING.md`.

## Credit line

Anime Character AI Guide by toyxyz, https://github.com/toyxyz/Anime-Character-AI-Guide, CC BY 4.0.

A picture or mesh made with this engine carries that line where it is shown to players.

## What was copied

- `Face_Lab/Engine/`: all 45 files.
- `Face_Lab/Wrap/`: nine code and data files. Its pictures, tables and fitted meshes were left out.
- `Face_Lab/Styles/Ratio_01` to `Ratio_12` (`.json` and `.glb`): only `check_profiles.cjs` reads them.
- `Face_Lab/Portrait/Portrait.json`: `check_temple.cjs` reads it.

The three folders stay siblings because the checks reach each other by those paths.

## Changes to the source

None. Every copied file is byte for byte the source file.

## Run

Node 22, no packages.

    cd vendor/face-lab/Face_Lab/Engine
    node agent.cjs --schema
    node agent.cjs /abs/path/job.json /abs/path/new-directory
    for f in check_*.cjs; do node "$f" || exit 1; done
